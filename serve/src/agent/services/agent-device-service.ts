import { execFile, spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  optionalNumber,
  optionalString,
  requireString,
  type RunnerRequest,
} from '../lib/request.ts';

type AgentDeviceClient = ReturnType<
  typeof import('agent-device').createAgentDeviceClient
>;

export type AgentDeviceClientFactory = typeof import('agent-device').createAgentDeviceClient;

type MobilePlatform = 'ios' | 'android' | 'harmonyos';
type KeyboardAction = 'status' | 'dismiss' | 'enter' | 'return';

const DEVECO_EMULATOR_ID_PREFIX = 'deveco-emulator:';
const COMMAND_TIMEOUT_MS = 15_000;
const ANDROID_BOOT_TIMEOUT_MS = 240_000;
const ANDROID_BOOT_POLL_MS = 2_000;
const HARMONY_BOOT_TIMEOUT_MS = 180_000;
const HARMONY_BOOT_POLL_MS = 1_000;

type MobileSelection = {
  platform: MobilePlatform;
  target: 'mobile';
  udid?: string;
  serial?: string;
};

type CommandResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

type CommandRunner = (
  executable: string,
  args: string[],
  timeoutMs: number,
) => Promise<CommandResult>;

type ProcessStarter = (executable: string, args: string[]) => Promise<void>;

type HarmonyEmulatorInstance = {
  name: string;
  productModel: string;
  running: boolean;
  imageRoot: string;
  imageSubPath: string;
  osVersion: string;
};

export interface AgentDeviceOperations {
  listDevices(platform: unknown): Promise<unknown>;
  configure(request: RunnerRequest): Promise<{ configured: boolean }>;
  listApps(): Promise<unknown>;
  installApp(appPath: unknown): Promise<unknown>;
  openApp(timeoutMs: unknown): Promise<unknown>;
  openUrl(url: unknown, timeoutMs: unknown): Promise<unknown>;
  snapshot(forceFull: unknown): Promise<unknown>;
  screenshot(path: unknown): Promise<unknown>;
  click(target: RunnerRequest): Promise<unknown>;
  fill(target: RunnerRequest): Promise<unknown>;
  press(target: RunnerRequest): Promise<unknown>;
  scroll(target: RunnerRequest): Promise<unknown>;
  back(): Promise<unknown>;
  appState(): Promise<unknown>;
  keyboard(action: unknown): Promise<unknown>;
  wait(text: unknown, timeoutMs: unknown): Promise<unknown>;
  close(): Promise<{ closed: boolean }>;
}

export async function loadAgentDeviceClientFactory(): Promise<AgentDeviceClientFactory> {
  const configured = process.env.DEEPTEST_LITE_AGENT_DEVICE_PACKAGE?.trim();
  if (configured) {
    const entry = resolveModuleEntry(configured, [
      'dist/src/index.js',
      'dist/src/index.mjs',
      'index.js',
      'index.mjs',
    ]);
    if (!entry) {
      throw new Error(`agent-device 包路径无效：${configured}`);
    }
    const module = (await import(pathToFileURL(entry).href)) as {
      createAgentDeviceClient?: AgentDeviceClientFactory;
    };
    if (typeof module.createAgentDeviceClient === 'function') {
      return module.createAgentDeviceClient;
    }
    throw new Error(`agent-device 包未导出 createAgentDeviceClient：${configured}`);
  }
  const module = (await import('agent-device')) as {
    createAgentDeviceClient?: AgentDeviceClientFactory;
  };
  if (typeof module.createAgentDeviceClient === 'function') {
    return module.createAgentDeviceClient;
  }
  throw new Error('未找到 agent-device Node API');
}

function resolveModuleEntry(
  configured: string,
  relativeCandidates: string[],
): string | null {
  const resolvedPath = resolve(configured);
  if (!existsSync(resolvedPath)) return null;
  if (statSync(resolvedPath).isFile()) return resolvedPath;
  return (
    relativeCandidates
      .map((relative) => join(resolvedPath, relative))
      .find((candidate) => existsSync(candidate)) ?? null
  );
}

export function normalizeMobilePlatform(value: unknown): MobilePlatform {
  const platform = requireString(value, 'platform').toLowerCase();
  if (platform === 'harmony') return 'harmonyos';
  if (platform === 'ipados') return 'ios';
  if (platform === 'ios' || platform === 'android' || platform === 'harmonyos') {
    return platform;
  }
  throw new Error(`不支持的移动平台：${String(value)}`);
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function booleanValue(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  return typeof value === 'string' && value.trim().toLowerCase() === 'true';
}

export function parseIosAvailableSimulatorIds(
  stdout: string,
): Set<string> | null {
  try {
    const parsed = JSON.parse(stdout) as {
      devices?: Record<string, unknown>;
    };
    const ids = new Set<string>();
    for (const entries of Object.values(parsed.devices ?? {})) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const device = entry as Record<string, unknown>;
        const udid = stringValue(device.udid);
        if (udid && device.isAvailable === true) ids.add(udid);
      }
    }
    return ids;
  } catch {
    return null;
  }
}

export function keepAvailableIosDevices(
  devices: unknown,
  availableIds: Set<string> | null,
): unknown {
  if (!availableIds || !Array.isArray(devices)) return devices;
  return devices.filter((device) => {
    if (!device || typeof device !== 'object') return false;
    const record = device as Record<string, unknown>;
    if (record.kind !== 'simulator') return true;
    return typeof record.id === 'string' && availableIds.has(record.id);
  });
}

export function parseDevEcoEmulatorInstances(
  stdout: string,
): HarmonyEmulatorInstance[] {
  try {
    const parsed = JSON.parse(stdout) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value) => {
      if (!value || typeof value !== 'object') return [];
      const record = value as Record<string, unknown>;
      const name = stringValue(record.name);
      if (!name) return [];
      const os =
        record.os && typeof record.os === 'object'
          ? (record.os as Record<string, unknown>)
          : {};
      return [
        {
          name,
          productModel: stringValue(record.productModel),
          running: booleanValue(record.isRunning),
          imageRoot: stringValue(record.imageRoot),
          imageSubPath: stringValue(record.imageSubPath),
          osVersion: stringValue(os.osVersion ?? record['os.osVersion']),
        },
      ];
    });
  } catch {
    return [];
  }
}

export function mergeHarmonyEmulatorDevices(
  devices: unknown,
  instances: HarmonyEmulatorInstance[],
  hasImage: (instance: HarmonyEmulatorInstance) => boolean,
): unknown[] {
  const merged = Array.isArray(devices) ? [...devices] : [];
  const knownIds = new Set(
    merged
      .map((device) =>
        device && typeof device === 'object'
          ? stringValue((device as Record<string, unknown>).id)
          : '',
      )
      .filter(Boolean),
  );
  const knownNames = new Set(
    merged
      .map((device) =>
        device && typeof device === 'object'
          ? stringValue((device as Record<string, unknown>).name).toLowerCase()
          : '',
      )
      .filter(Boolean),
  );
  for (const instance of instances) {
    if (instance.running) continue;
    if (!hasImage(instance)) continue;
    if (knownNames.has(instance.name.toLowerCase())) continue;
    const id = `${DEVECO_EMULATOR_ID_PREFIX}${instance.name}`;
    if (knownIds.has(id)) continue;
    knownIds.add(id);
    merged.push({
      platform: 'harmonyos',
      id,
      name: instance.name,
      kind: 'emulator',
      target: 'mobile',
      booted: false,
      osVersion: instance.osVersion,
    });
  }
  return merged;
}

function harmonyEmulatorImageExists(
  instance: HarmonyEmulatorInstance,
): boolean {
  if (!instance.imageRoot || !instance.imageSubPath) return false;
  return existsSync(resolve(instance.imageRoot, instance.imageSubPath));
}

function resolveDevEcoEmulator(): string {
  const configured = process.env.DEVECO_EMULATOR?.trim();
  if (configured) return configured;
  const installed = [
    '/Applications/DevEco-Studio.app/Contents/tools/emulator/Emulator',
  ].find((path) => existsSync(path));
  return installed ?? 'Emulator';
}

function resolveHdc(): string {
  const candidates = [
    process.env.HDC_SDK_PATH?.trim()
      ? join(process.env.HDC_SDK_PATH.trim(), 'hdc')
      : '',
    process.env.DEVECO_SDK_HOME?.trim()
      ? join(
          process.env.DEVECO_SDK_HOME.trim(),
          'default',
          'openharmony',
          'toolchains',
          'hdc',
        )
      : '',
    process.env.HARMONYOS_COMMAND_LINE_TOOLS?.trim()
      ? join(
          process.env.HARMONYOS_COMMAND_LINE_TOOLS.trim(),
          'sdk',
          'default',
          'openharmony',
          'toolchains',
          'hdc',
        )
      : '',
    '/Applications/DevEco-Studio.app/Contents/sdk/default/openharmony/toolchains/hdc',
  ].filter(Boolean);
  return candidates.find((path) => existsSync(path)) ?? 'hdc';
}

function resolveAdb(): string {
  const configured = process.env.ADB?.trim();
  if (configured) return configured;
  const sdkRoots = [
    process.env.ANDROID_HOME?.trim(),
    process.env.ANDROID_SDK_ROOT?.trim(),
  ].filter((value): value is string => Boolean(value));
  const installed = sdkRoots
    .map((root) => join(root, 'platform-tools', 'adb'))
    .find((path) => existsSync(path));
  return installed ?? 'adb';
}

function resolveAndroidEmulator(): string {
  const configured = process.env.ANDROID_EMULATOR?.trim();
  if (configured) return configured;
  const sdkRoots = [
    process.env.ANDROID_HOME?.trim(),
    process.env.ANDROID_SDK_ROOT?.trim(),
  ].filter((value): value is string => Boolean(value));
  const installed = sdkRoots
    .map((root) => join(root, 'emulator', 'emulator'))
    .find((path) => existsSync(path));
  return installed ?? 'emulator';
}

export function parseAdbDeviceSerials(stdout: string): string[] {
  return stdout.split(/\r?\n/).flatMap((line) => {
    const fields = line.trim().split(/\s+/);
    if (!fields[0] || fields[1] !== 'device') return [];
    return [fields[0]];
  });
}

async function runCommand(
  executable: string,
  args: string[],
  timeoutMs: number,
): Promise<CommandResult> {
  return await new Promise((resolveResult) => {
    execFile(
      executable,
      args,
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error ? (error as { code?: unknown }).code : 0;
        resolveResult({
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          exitCode: typeof code === 'number' ? code : error ? 1 : 0,
        });
      },
    );
  });
}

async function startDetached(
  executable: string,
  args: string[],
): Promise<void> {
  await new Promise<void>((resolveStart, rejectStart) => {
    const child = spawn(executable, args, {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', rejectStart);
    child.once('spawn', () => {
      child.unref();
      resolveStart();
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

function mobileSelection({
  platform: platformValue,
  deviceId,
}: {
  platform: unknown;
  deviceId: unknown;
}): MobileSelection {
  const platform = normalizeMobilePlatform(platformValue);
  if (platform === 'ios') {
    return {
      platform,
      target: 'mobile',
      udid: requireString(deviceId, 'deviceId'),
    };
  }
  return {
    platform,
    target: 'mobile',
    serial: requireString(deviceId, 'deviceId'),
  };
}

function mobileTarget(target: RunnerRequest): { ref: string } | { selector: string } {
  const ref = optionalString(target.ref);
  if (ref) return { ref };
  const selector = optionalString(target.selector);
  if (selector) return { selector };
  throw new Error('移动端动作缺少 ref 或 selector');
}

function scrollDirection(
  value: unknown
): 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom' {
  const direction = stringValue(value).toLowerCase();
  if (
    direction === 'up' ||
    direction === 'down' ||
    direction === 'left' ||
    direction === 'right' ||
    direction === 'top' ||
    direction === 'bottom'
  ) {
    return direction;
  }
  return 'down';
}

function keyboardAction(value: unknown): KeyboardAction {
  const action = requireString(value, 'action');
  if (
    action === 'status' ||
    action === 'dismiss' ||
    action === 'enter' ||
    action === 'return'
  ) {
    return action;
  }
  throw new Error(`不支持的键盘动作：${action}`);
}

export class AgentDeviceService implements AgentDeviceOperations {
  private readonly factoryLoader: () => Promise<AgentDeviceClientFactory>;
  private readonly commandRunner: CommandRunner;
  private readonly processStarter: ProcessStarter;
  private client: AgentDeviceClient | null;
  private selection: MobileSelection | null;
  private appId: string | null;

  constructor(
    factoryLoader: () => Promise<AgentDeviceClientFactory> =
      loadAgentDeviceClientFactory,
    commandRunner: CommandRunner = runCommand,
    processStarter: ProcessStarter = startDetached,
  ) {
    this.factoryLoader = factoryLoader;
    this.commandRunner = commandRunner;
    this.processStarter = processStarter;
    this.client = null;
    this.selection = null;
    this.appId = null;
  }

  async listDevices(platform: unknown): Promise<unknown> {
    const normalizedPlatform = normalizeMobilePlatform(platform);
    const factory = await this.factoryLoader();
    const client = factory({
      session: `deeptest-lite-devices-${process.pid}`,
    });
    try {
      const devices = await client.devices.list({
        platform: normalizedPlatform,
        target: 'mobile',
      });
      if (normalizedPlatform === 'ios') {
        return keepAvailableIosDevices(
          devices,
          await this.availableIosSimulatorIds(),
        );
      }
      if (normalizedPlatform === 'harmonyos') {
        return mergeHarmonyEmulatorDevices(
          devices,
          await this.harmonyEmulatorInstances(),
          harmonyEmulatorImageExists,
        );
      }
      return devices;
    } finally {
      await client.sessions.close().catch(() => undefined);
    }
  }

  async configure(request: RunnerRequest): Promise<{ configured: boolean }> {
    if (this.client) throw new Error('移动设备会话已经配置');
    const platform = normalizeMobilePlatform(request.platform);
    const session = requireString(request.session, 'session');
    const appId = requireString(request.appId, 'appId');
    let deviceId = requireString(request.deviceId, 'deviceId');
    if (
      platform === 'harmonyos' &&
      deviceId.startsWith(DEVECO_EMULATOR_ID_PREFIX)
    ) {
      deviceId = await this.startHarmonyEmulator(
        deviceId.slice(DEVECO_EMULATOR_ID_PREFIX.length),
      );
    }
    const factory = await this.factoryLoader();
    await this.releaseStaleUdoksSessions(factory, session);
    const client = factory({
      session,
    });
    try {
      if (platform === 'android') {
        deviceId = await this.ensureAndroidDeviceBooted(client, deviceId);
      }
    } catch (error) {
      await client.sessions.close().catch(() => undefined);
      throw error;
    }
    this.client = client;
    this.selection = mobileSelection({
      platform,
      deviceId,
    });
    this.appId = appId;
    return { configured: true };
  }

  async releaseStaleUdoksSessions(
    factory: AgentDeviceClientFactory,
    session: string,
  ): Promise<void> {
    if (!session.startsWith('udocs-')) return;
    const maintenanceSession = `udocs-session-maintenance-${process.pid}`;
    const inspector = factory({
      session: maintenanceSession,
    });
    try {
      const sessions = await inspector.sessions.list();
      const addresses = new Set(
        sessions.flatMap((candidate) => [candidate.address, candidate.name]),
      );
      const stale = [...addresses].filter(
        (address): address is string =>
          typeof address === 'string' &&
          address.startsWith('udocs-') &&
          address !== maintenanceSession,
      );
      for (const address of stale) {
        const client = factory({ session: address });
        await client.sessions.close().catch(() => undefined);
      }
    } finally {
      await inspector.sessions.close().catch(() => undefined);
    }
  }

  async availableIosSimulatorIds(): Promise<Set<string> | null> {
    const result = await this.commandRunner(
      'xcrun',
      ['simctl', 'list', 'devices', '-j'],
      COMMAND_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) return null;
    return parseIosAvailableSimulatorIds(result.stdout);
  }

  async ensureAndroidDeviceBooted(
    client: AgentDeviceClient,
    deviceId: string,
  ): Promise<string> {
    const devices = await client.devices.list({
      platform: 'android',
      target: 'mobile',
    });
    const selected = Array.isArray(devices)
      ? devices.find((device) => {
          if (!device || typeof device !== 'object') return false;
          const record = device as Record<string, unknown>;
          const identifiers =
            record.identifiers && typeof record.identifiers === 'object'
              ? (record.identifiers as Record<string, unknown>)
              : {};
          return [record.id, identifiers.deviceId, identifiers.serial].some(
            (value) => stringValue(value) === deviceId,
          );
        })
      : undefined;
    if (!selected || typeof selected !== 'object') {
      throw new Error(`未找到 Android 设备 ${deviceId}，请重新检测设备后重试`);
    }
    const record = selected as Record<string, unknown>;
    if (record.booted === true) return deviceId;
    const kind = stringValue(record.kind);
    if (kind !== 'emulator') {
      throw new Error(`Android 设备 ${deviceId} 未连接，请检查设备后重试`);
    }
    const avdName = stringValue(record.id);
    if (!avdName) throw new Error('Android 模拟器名称不能为空');
    return await this.startAndroidEmulator(avdName);
  }

  async startAndroidEmulator(avdName: string): Promise<string> {
    const adb = resolveAdb();
    const before = new Set(await this.androidDeviceSerials(adb));
    await this.processStarter(resolveAndroidEmulator(), ['-avd', avdName]);
    const deadline = Date.now() + ANDROID_BOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const serials = (await this.androidDeviceSerials(adb)).filter(
        (serial) => !before.has(serial),
      );
      for (const serial of serials) {
        const name = await this.androidAvdName(adb, serial);
        if (name !== avdName) continue;
        const bootCompleted = await this.commandRunner(
          adb,
          ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'],
          COMMAND_TIMEOUT_MS,
        );
        if (bootCompleted.exitCode === 0 && bootCompleted.stdout.trim() === '1') {
          return serial;
        }
      }
      await delay(ANDROID_BOOT_POLL_MS);
    }
    throw new Error(
      `Android 模拟器 ${avdName} 启动超时，请确认该 AVD 可在 Android Studio 中正常启动`,
    );
  }

  async androidDeviceSerials(adb: string): Promise<string[]> {
    const result = await this.commandRunner(
      adb,
      ['devices'],
      COMMAND_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) return [];
    return parseAdbDeviceSerials(result.stdout);
  }

  async androidAvdName(adb: string, serial: string): Promise<string | null> {
    const result = await this.commandRunner(
      adb,
      ['-s', serial, 'emu', 'avd', 'name'],
      COMMAND_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) return null;
    return (
      result.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line && line !== 'OK') ?? null
    );
  }

  async harmonyEmulatorInstances(): Promise<HarmonyEmulatorInstance[]> {
    const result = await this.commandRunner(
      resolveDevEcoEmulator(),
      ['-list', '-details'],
      COMMAND_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) return [];
    return parseDevEcoEmulatorInstances(result.stdout);
  }

  async startHarmonyEmulator(name: string): Promise<string> {
    const instanceName = name.trim();
    if (!instanceName) {
      throw new Error('鸿蒙模拟器名称不能为空');
    }
    const hdc = resolveHdc();
    const before = new Set(await this.harmonyTargets(hdc));
    await this.processStarter(resolveDevEcoEmulator(), ['-start', instanceName]);
    const deadline = Date.now() + HARMONY_BOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const targets = await this.harmonyTargets(hdc);
      const target =
        targets.find((item) => !before.has(item)) ??
        (targets.length === 1 ? targets[0] : undefined);
      if (target) return target;
      await delay(HARMONY_BOOT_POLL_MS);
    }
    throw new Error(
      `鸿蒙模拟器 ${instanceName} 启动超时，请确认 DevEco Studio 可正常启动该实例`,
    );
  }

  async harmonyTargets(hdc: string): Promise<string[]> {
    const result = await this.commandRunner(
      hdc,
      ['list', 'targets'],
      COMMAND_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) return [];
    return result.stdout
      .split('\n')
      .map((line) => line.trim().split(/\s+/)[0] ?? '')
      .filter((line) => line.length > 0 && line !== '[Empty]');
  }

  async listApps(): Promise<unknown> {
    return await this.requireClient().apps.list(this.requireSelection());
  }

  async installApp(appPath: unknown): Promise<unknown> {
    const result = await this.requireClient().apps.install({
      ...this.requireSelection(),
      appPath: requireString(appPath, 'appPath'),
    });
    await this.surfaceIosDeviceHub();
    return result;
  }

  async openApp(timeoutMs: unknown): Promise<unknown> {
    const selection = this.requireSelection();
    const result = await this.requireClient().apps.open({
      ...selection,
      ...(selection.platform === 'ios' ? {deviceHub: true} : {}),
      app: this.requireAppId(),
      relaunch: true,
      foreground: true,
      timeoutMs: optionalNumber(timeoutMs),
    });
    await this.surfaceIosDeviceHub();
    return result;
  }

  async openUrl(url: unknown, timeoutMs: unknown): Promise<unknown> {
    const selection = this.requireSelection();
    const result = await this.requireClient().apps.open({
      ...selection,
      ...(selection.platform === 'ios' ? {deviceHub: true} : {}),
      url: requireString(url, 'url'),
      foreground: true,
      timeoutMs: optionalNumber(timeoutMs),
    });
    await this.surfaceIosDeviceHub();
    return result;
  }

  private async surfaceIosDeviceHub(): Promise<void> {
    if (this.selection?.platform !== 'ios') return;
    for (const app of ['Device Hub', 'Simulator']) {
      const result = await this.commandRunner(
        'open',
        ['-a', app],
        COMMAND_TIMEOUT_MS,
      );
      if (result.exitCode === 0) return;
    }
  }

  async snapshot(forceFull: unknown): Promise<unknown> {
    return await this.requireClient().capture.snapshot({
      ...this.requireSelection(),
      interactiveOnly: false,
      raw: true,
      forceFull: Boolean(forceFull),
    });
  }

  async screenshot(path: unknown): Promise<unknown> {
    return await this.requireClient().capture.screenshot({
      ...this.requireSelection(),
      path: requireString(path, 'path'),
    });
  }

  async click(target: RunnerRequest): Promise<unknown> {
    return await this.requireClient().interactions.click({
      ...this.requireSelection(),
      ...mobileTarget(target),
      settle: true,
      verify: true,
    });
  }

  async fill(target: RunnerRequest): Promise<unknown> {
    return await this.requireClient().interactions.fill({
      ...this.requireSelection(),
      ...mobileTarget(target),
      text: requireString(target.value ?? target.text, 'value'),
      settle: true,
      verify: true,
    });
  }

  async press(target: RunnerRequest): Promise<unknown> {
    return await this.requireClient().interactions.press({
      ...this.requireSelection(),
      ...mobileTarget(target),
      settle: true,
      verify: true,
    });
  }

  async scroll(target: RunnerRequest): Promise<unknown> {
    return await this.requireClient().interactions.scroll({
      ...this.requireSelection(),
      direction: scrollDirection(target.value ?? target.direction),
      amount: optionalNumber(target.amount) ?? 1,
      settle: true,
    });
  }

  async back(): Promise<unknown> {
    return await this.requireClient().command.back({
      ...this.requireSelection(),
      mode: 'in-app',
      settle: true,
    });
  }

  async appState(): Promise<unknown> {
    return await this.requireClient().command.appState(this.requireSelection());
  }

  async keyboard(action: unknown): Promise<unknown> {
    return await this.requireClient().command.keyboard({
      ...this.requireSelection(),
      action: keyboardAction(action),
    });
  }

  async wait(text: unknown, timeoutMs: unknown): Promise<unknown> {
    return await this.requireClient().command.wait({
      ...this.requireSelection(),
      text: requireString(text, 'text'),
      timeoutMs: optionalNumber(timeoutMs),
    });
  }

  async close(): Promise<{ closed: boolean }> {
    if (!this.client) return { closed: true };
    const client = this.client;
    this.client = null;
    this.selection = null;
    this.appId = null;
    await client.sessions.close();
    return { closed: true };
  }

  requireClient(): AgentDeviceClient {
    if (!this.client) throw new Error('移动设备会话尚未配置');
    return this.client;
  }

  requireSelection(): MobileSelection {
    if (!this.selection) throw new Error('移动设备会话尚未配置');
    return this.selection;
  }

  requireAppId(): string {
    if (!this.appId) throw new Error('移动设备会话尚未配置');
    return this.appId;
  }
}

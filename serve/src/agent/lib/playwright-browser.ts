import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import type { Browser, BrowserType, Page } from 'playwright-core';

const execFileAsync = promisify(execFile);
const controlledChromeTabStripHeight = 44;

export type WindowBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type ScreenFrame = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ControlledBrowserSession = {
  browser: Browser;
  page: Page;
  chrome: ChildProcess;
  profilePath: string;
  cdpUrl: string;
};

export type ControlledBrowserLaunchOptions = {
  browserExecutable: unknown;
  incognito?: boolean;
  headless?: boolean;
  playwright?: BrowserType;
};

export const viewportScreenshotOptions = Object.freeze({
  type: 'jpeg',
  quality: 40,
  scale: 'css',
  fullPage: false,
  animations: 'disabled',
});

export function chromeForTestingConfigPath(profilePath: string): string {
  return join(profilePath, 'chrome-for-testing-config.json');
}

export function controlledProfilePreferences(): Record<string, unknown> {
  return {
    credentials_enable_service: false,
    credentials_enable_autosignin: false,
    profile: { password_manager_enabled: false },
    autofill: { profile_enabled: false, credit_card_enabled: false },
    translate: { enabled: false },
    translate_enabled: false,
  };
}

export function rightAlignedWindowBounds(
  bounds: WindowBounds,
  frame: ScreenFrame,
): WindowBounds {
  const height = Math.max(320, frame.height - controlledChromeTabStripHeight);
  return {
    ...bounds,
    left: frame.x + frame.width - bounds.width,
    top: frame.y + frame.height - height,
    height,
  };
}

export function chromeLaunchArguments(
  profilePath: string,
  port: number,
  options: {
    incognito?: boolean;
    headless?: boolean;
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
  } = {},
): string[] {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  return [
    `--user-data-dir=${profilePath}`,
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    ...linuxChromeLaunchArguments(platform, env),
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-infobars',
    '--disable-save-password-bubble',
    '--hide-crash-restore-bubble',
    '--disable-component-extensions-with-background-pages',
    '--disable-translate',
    `--chrome-for-testing-config=${chromeForTestingConfigPath(profilePath)}`,
    ...(options.incognito === false ? [] : ['--incognito']),
    ...(options.headless ? ['--headless=new'] : []),
    '--disable-features=PasswordManagerOnboarding,AutofillServerCommunication,AutofillEnableAccountWalletStorage,Translate',
    'about:blank',
  ];
}

function linuxChromeLaunchArguments(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
): string[] {
  if (platform !== 'linux') return [];
  return [
    '--no-sandbox',
    ...(env.WAYLAND_DISPLAY?.trim()
      ? ['--ozone-platform=wayland']
      : []),
  ];
}

export async function createTemporaryChromeProfile(): Promise<string> {
  const profilePath = await mkdtemp(join(tmpdir(), 'deeptest-lite-chrome-'));
  await writeControlledBrowserProfile(profilePath);
  return profilePath;
}

export async function writeControlledBrowserProfile(
  profilePath: string,
): Promise<void> {
  await mkdir(join(profilePath, 'Default'), { recursive: true });
  await writeFile(
    join(profilePath, 'Default', 'Preferences'),
    JSON.stringify(controlledProfilePreferences(), null, 2),
  );
  await writeFile(
    chromeForTestingConfigPath(profilePath),
    JSON.stringify({ enableUserEducationUI: false }),
  );
}

export async function loadPlaywright(): Promise<BrowserType> {
  const configured = process.env.DEEPTEST_LITE_PLAYWRIGHT_PACKAGE?.trim();
  if (configured) {
    const target = resolvePlaywrightEntry(configured);
    if (!target) {
      throw new Error(`Playwright 包路径无效：${configured}`);
    }
    const module = (await import(pathToFileURL(target).href)) as {
      chromium?: BrowserType;
    };
    if (module.chromium) return module.chromium;
    throw new Error(`Playwright 包未导出 chromium：${configured}`);
  }
  for (const name of ['playwright-core', 'playwright']) {
    try {
      const module = (await import(name)) as { chromium?: BrowserType };
      if (module.chromium) return module.chromium;
    } catch {
      continue;
    }
  }
  throw new Error('未找到 Playwright 运行时');
}

export async function launchControlledBrowser({
  browserExecutable,
  incognito,
  headless,
  playwright,
}: ControlledBrowserLaunchOptions): Promise<ControlledBrowserSession> {
  if (
    typeof browserExecutable !== 'string' ||
    !browserExecutable.trim() ||
    !existsSync(browserExecutable)
  ) {
    throw new Error(`受控浏览器不存在：${browserExecutable ?? ''}`);
  }
  const chromium = playwright ?? (await loadPlaywright());
  const profilePath = await createTemporaryChromeProfile();
  const port = await availablePort();
  const cdpUrl = `http://127.0.0.1:${port}`;
  const chrome = spawn(
    browserExecutable,
    chromeLaunchArguments(profilePath, port, { incognito, headless }),
    { stdio: 'ignore' },
  );

  try {
    if (!(await waitForCdp(cdpUrl, chrome))) {
      throw new Error('受控 Chrome 未能启动 CDP 服务');
    }
    const browser = await chromium.connectOverCDP(cdpUrl);
    let page;
    try {
      page = await prepareExplorationPage(browser);
      await alignWindowToPrimaryDisplay(browser, page).catch(() => undefined);
    } catch (error) {
      await browser.close().catch(() => undefined);
      throw error;
    }
    return { browser, page, chrome, profilePath, cdpUrl };
  } catch (error) {
    chrome.kill('SIGTERM');
    await waitForProcessExit(chrome, 3_000).catch(() => undefined);
    await rm(profilePath, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export async function closeControlledBrowser(
  session: ControlledBrowserSession | null,
): Promise<void> {
  if (!session) return;
  try {
    const cdp = await session.browser.newBrowserCDPSession();
    await cdp.send('Browser.close');
  } catch {
    // The process may already be gone.
  }
  await session.browser.close().catch(() => undefined);
  if (session.chrome.exitCode == null) {
    session.chrome.kill('SIGTERM');
    await waitForProcessExit(session.chrome, 3_000).catch(() => undefined);
  }
  await rm(session.profilePath, { recursive: true, force: true }).catch(
    () => undefined,
  );
}

export async function forceCloseControlledBrowser(
  session: ControlledBrowserSession | null,
): Promise<void> {
  if (!session) return;
  if (session.chrome.exitCode == null) {
    session.chrome.kill('SIGKILL');
  }
  await Promise.race([
    session.browser.close().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 1_000)),
  ]);
  await rm(session.profilePath, { recursive: true, force: true }).catch(
    () => undefined,
  );
}

async function prepareExplorationPage(browser: Browser): Promise<Page> {
  const context = browser.contexts()[0];
  if (!context) throw new Error('受控 Chrome 没有可用上下文');
  const page = await context.newPage();
  for (const existing of context.pages()) {
    if (existing !== page) {
      await existing.close().catch(() => undefined);
    }
  }
  await page.bringToFront();
  return page;
}

async function alignWindowToPrimaryDisplay(
  browser: Browser,
  page: Page,
): Promise<void> {
  const frame = await primaryScreenVisibleFrame(page);
  if (!frame) return;
  const session = await browser.newBrowserCDPSession();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const targets = await session.send('Target.getTargets');
    const targetId = Array.isArray(targets.targetInfos)
      ? targets.targetInfos.find(
          (target) =>
            target.type === 'page' && typeof target.targetId === 'string',
        )?.targetId
      : null;
    if (typeof targetId !== 'string') {
      await delay(100);
      continue;
    }
    const window = await session.send('Browser.getWindowForTarget', {
      targetId,
    });
    if (
      !Number.isInteger(window.windowId) ||
      !isWindowBounds(window.bounds)
    ) {
      return;
    }
    if (
      'windowState' in window.bounds &&
      window.bounds.windowState !== 'normal'
    ) {
      await session.send('Browser.setWindowBounds', {
        windowId: window.windowId,
        bounds: { windowState: 'normal' },
      });
    }
    await session.send('Browser.setWindowBounds', {
      windowId: window.windowId,
      bounds: rightAlignedWindowBounds(window.bounds, frame),
    });
    return;
  }
}

async function primaryScreenVisibleFrame(page: Page): Promise<ScreenFrame | null> {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('osascript', [
        '-l',
        'JavaScript',
        '-e',
        'ObjC.import("AppKit"); const screen = $.NSScreen.mainScreen; const visible = screen.visibleFrame; const full = screen.frame; JSON.stringify({x: Number(visible.origin.x), y: Number(full.size.height - visible.origin.y - visible.size.height), width: Number(visible.size.width), height: Number(visible.size.height)})',
      ]);
      const value: unknown = JSON.parse(stdout);
      return isScreenFrame(value) ? value : null;
    } catch {
      return null;
    }
  }
  if (process.platform !== 'win32') return null;
  try {
    const value: unknown = await page.evaluate(() => {
      const screen = window.screen as Screen & {
        availLeft?: number;
        availTop?: number;
      };
      return {
        x: Number(screen.availLeft ?? 0),
        y: Number(screen.availTop ?? 0),
        width: screen.availWidth,
        height: screen.availHeight,
      };
    });
    return isScreenFrame(value) ? value : null;
  } catch {
    return null;
  }
}

function isScreenFrame(value: unknown): value is ScreenFrame {
  if (value == null || typeof value !== 'object') return false;
  const frame = value as Record<string, unknown>;
  return (
    typeof frame.x === 'number' &&
    Number.isFinite(frame.x) &&
    typeof frame.y === 'number' &&
    Number.isFinite(frame.y) &&
    typeof frame.width === 'number' &&
    frame.width > 0 &&
    typeof frame.height === 'number' &&
    frame.height > 0
  );
}

function isWindowBounds(value: unknown): value is WindowBounds {
  if (value == null || typeof value !== 'object') return false;
  const bounds = value as Record<string, unknown>;
  return (
    [bounds.left, bounds.top, bounds.width, bounds.height].every(
      (item) => typeof item === 'number' && Number.isFinite(item),
    )
  );
}

function resolvePlaywrightEntry(configured: string): string | null {
  const path = resolve(configured);
  for (const candidate of [
    path,
    join(path, 'index.mjs'),
    join(path, 'index.js'),
    join(path, 'package', 'index.mjs'),
    join(path, 'package', 'index.js'),
  ]) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function availablePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address != null ? address.port : 0;
      server.close((error) =>
        error == null ? resolvePort(port) : reject(error),
      );
    });
  });
}

async function cdpAvailable(cdpUrl: string): Promise<boolean> {
  try {
    return (await fetch(`${cdpUrl}/json/version`)).ok;
  } catch {
    return false;
  }
}

async function waitForCdp(
  cdpUrl: string,
  chrome: ChildProcess,
): Promise<boolean> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (chrome.exitCode != null) return false;
    if (await cdpAvailable(cdpUrl)) return true;
    await delay(100);
  }
  return false;
}

async function waitForProcessExit(
  process: ChildProcess,
  timeout: number,
): Promise<void> {
  const deadline = Date.now() + timeout;
  while (process.exitCode == null && Date.now() < deadline) {
    await delay(100);
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

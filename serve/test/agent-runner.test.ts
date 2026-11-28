import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { AgentDeviceController } from '../src/agent/controllers/agent-device-controller.ts';
import { PlaywrightController } from '../src/agent/controllers/playwright-controller.ts';
import {
  chromeForTestingConfigPath,
  chromeLaunchArguments,
  controlledProfilePreferences,
  createTemporaryChromeProfile,
  rightAlignedWindowBounds,
  viewportScreenshotOptions,
  writeControlledBrowserProfile,
} from '../src/agent/lib/playwright-browser.ts';
import { StepFailure } from '../src/agent/lib/errors.ts';
import type { RunnerRequest } from '../src/agent/lib/request.ts';
import { RunnerServer } from '../src/agent/server.ts';
import {
  describeRuntime,
  RUNNER_PROTOCOL_VERSION,
} from '../src/agent/runtime.ts';
import {
  AgentDeviceService,
  keepAvailableIosDevices,
  mergeHarmonyEmulatorDevices,
  normalizeMobilePlatform,
  parseAdbDeviceSerials,
  parseDevEcoEmulatorInstances,
  parseIosAvailableSimulatorIds,
  type AgentDeviceClientFactory,
} from '../src/agent/services/agent-device-service.ts';
import {
  captureEvidence,
  PlaywrightService,
  waitForLayoutStable,
  type PlaywrightOperations,
} from '../src/agent/services/playwright-service.ts';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom') as {
  JSDOM: new (
    html?: string,
    options?: { url?: string },
  ) => {
    window: Window & typeof globalThis;
  };
};

test('normalizes Rust mobile platform names for agent-device', () => {
  assert.equal(normalizeMobilePlatform('harmony'), 'harmonyos');
  assert.equal(normalizeMobilePlatform('ios'), 'ios');
  assert.throws(() => normalizeMobilePlatform('web'), /不支持的移动平台/);
});

test('parses only available adb devices', () => {
  assert.deepEqual(
    parseAdbDeviceSerials(
      [
        'List of devices attached',
        'emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64',
        'R58M123               unauthorized',
        'offline-device        offline',
        '',
      ].join('\n'),
    ),
    ['emulator-5554'],
  );
});

test('keeps only downloaded iOS simulators', () => {
  const simctl = JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [
        { udid: 'ready-udid', isAvailable: true },
        { udid: 'missing-runtime-udid', isAvailable: false },
      ],
    },
  });
  const available = parseIosAvailableSimulatorIds(simctl);
  assert.deepEqual([...(available ?? [])], ['ready-udid']);

  const filtered = keepAvailableIosDevices(
    [
      { id: 'ready-udid', kind: 'simulator' },
      { id: 'missing-runtime-udid', kind: 'simulator' },
      { id: 'physical-device', kind: 'device' },
    ],
    available,
  );
  assert.deepEqual(
    (filtered as Array<{ id: string }>).map((device) => device.id),
    ['ready-udid', 'physical-device'],
  );
  assert.equal(parseIosAvailableSimulatorIds('not-json'), null);
});

test('adds stopped DevEco emulators with downloaded images', () => {
  const instances = parseDevEcoEmulatorInstances(
    JSON.stringify([
      {
        name: 'deeptest_lite',
        productModel: 'Pura 90 Pro',
        isRunning: 'false',
        imageRoot: '/tmp/harmony-sdk',
        imageSubPath: 'system-image/HarmonyOS-7.0.0/phone_all_arm/',
        'os.osVersion': 'HarmonyOS 7.0.0(26.0.0)',
      },
      {
        name: 'running_instance',
        isRunning: 'true',
        imageRoot: '/tmp/harmony-sdk',
        imageSubPath: 'system-image/HarmonyOS-7.0.0/phone_all_arm/',
      },
      {
        name: 'missing_image',
        isRunning: false,
        imageRoot: '/tmp/harmony-sdk',
        imageSubPath: 'system-image/missing/',
      },
    ]),
  );
  assert.equal(instances.length, 3);
  assert.equal(instances[0]?.running, false);
  assert.equal(instances[1]?.running, true);

  const merged = mergeHarmonyEmulatorDevices(
    [{ id: '127.0.0.1:5557', name: 'emulator', kind: 'device' }],
    instances,
    (instance) => instance.name === 'deeptest_lite',
  );
  assert.deepEqual(merged[1], {
    platform: 'harmonyos',
    id: 'deveco-emulator:deeptest_lite',
    name: 'deeptest_lite',
    kind: 'emulator',
    target: 'mobile',
    booted: false,
    osVersion: 'HarmonyOS 7.0.0(26.0.0)',
  });
  assert.equal(merged.length, 2);
});

test('starts a stopped DevEco emulator before configuring a session', async () => {
  const started: string[][] = [];
  const opened: unknown[] = [];
  let hdcListCalls = 0;
  const client = {
    sessions: { close: async () => undefined },
    apps: {
      open: async (options: Record<string, unknown>) => {
        opened.push(options);
        return {};
      },
    },
  };
  const service = new AgentDeviceService(
    async () => (() => client) as unknown as AgentDeviceClientFactory,
    async (_executable, args) => {
      if (args[0] === 'list' && args[1] === 'targets') {
        hdcListCalls += 1;
        return {
          stdout: hdcListCalls === 1 ? '[Empty]\n' : '127.0.0.1:5557\n',
          stderr: '',
          exitCode: 0,
        };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    },
    async (executable, args) => {
      started.push([executable, ...args]);
    },
  );

  await service.configure({
    command: 'configure',
    session: 'deeptest-lite-test',
    platform: 'harmony',
    deviceId: 'deveco-emulator:deeptest_lite',
    appId: 'com.example.app',
  });
  await service.openApp(1234);

  assert.deepEqual(started.at(-1)?.slice(-2), ['-start', 'deeptest_lite']);
  assert.deepEqual(opened, [
    {
      platform: 'harmonyos',
      target: 'mobile',
      serial: '127.0.0.1:5557',
      app: 'com.example.app',
      relaunch: true,
      foreground: true,
      timeoutMs: 1234,
    },
  ]);
});

test('starts a stopped Android AVD and connects with its real adb serial', async () => {
  const started: string[][] = [];
  const opened: unknown[] = [];
  let adbDevicesCalls = 0;
  const client = {
    sessions: { close: async () => undefined },
    devices: {
      list: async () => [
        {
          platform: 'android',
          target: 'mobile',
          kind: 'emulator',
          id: 'deeptest_lite_api33',
          name: 'deeptest_lite_api33',
          booted: false,
          identifiers: {
            deviceId: 'deeptest_lite_api33',
            serial: 'deeptest_lite_api33',
          },
        },
      ],
    },
    apps: {
      open: async (options: Record<string, unknown>) => {
        opened.push(options);
        return {};
      },
    },
  };
  const service = new AgentDeviceService(
    async () => (() => client) as unknown as AgentDeviceClientFactory,
    async (_executable, args) => {
      if (args[0] === 'devices') {
        adbDevicesCalls += 1;
        return {
          stdout:
            adbDevicesCalls === 1
              ? 'List of devices attached\n'
              : 'List of devices attached\nemulator-5554\tdevice\n',
          stderr: '',
          exitCode: 0,
        };
      }
      if (args[2] === 'emu' && args[3] === 'avd' && args[4] === 'name') {
        return { stdout: 'deeptest_lite_api33\nOK\n', stderr: '', exitCode: 0 };
      }
      if (args.includes('sys.boot_completed')) {
        return { stdout: '1\n', stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    },
    async (executable, args) => {
      started.push([executable, ...args]);
    },
  );

  await service.configure({
    command: 'configure',
    session: 'deeptest-lite-test',
    platform: 'android',
    deviceId: 'deeptest_lite_api33',
    appId: 'com.example.app',
  });
  await service.openApp(1234);

  assert.deepEqual(started.at(-1)?.slice(-2), ['-avd', 'deeptest_lite_api33']);
  assert.deepEqual(opened, [
    {
      platform: 'android',
      target: 'mobile',
      serial: 'emulator-5554',
      app: 'com.example.app',
      relaunch: true,
      foreground: true,
      timeoutMs: 1234,
    },
  ]);
});

test('releases stale UDocs device sessions before reusing a device', async () => {
  const closed: string[] = [];
  const sessions = [
    {name: 'udocs-49-1794448800000', address: 'udocs-49-1794448800000'},
    {name: 'udocs-50-1794448850131', address: 'udocs-50-1794448850131'},
    {name: 'someone-else', address: 'someone-else'},
  ];
  const factory = ((config: {session?: string}) => ({
    sessions: {
      list: async () => sessions,
      close: async () => {
        closed.push(config.session ?? '');
      },
    },
  })) as unknown as AgentDeviceClientFactory;
  const service = new AgentDeviceService(async () => factory);

  await service.releaseStaleUdoksSessions(factory, 'udocs-50');

  assert.deepEqual(closed.sort(), [
    'udocs-49-1794448800000',
    'udocs-50-1794448850131',
    `udocs-session-maintenance-${process.pid}`,
  ]);
});

test('surfaces iOS simulators through Xcode Device Hub', async () => {
  const opened: unknown[] = [];
  const commands: string[][] = [];
  const client = {
    sessions: { close: async () => undefined },
    apps: {
      open: async (options: Record<string, unknown>) => {
        opened.push(options);
        return {};
      },
    },
  };
  const service = new AgentDeviceService(async () =>
    (() => client) as unknown as AgentDeviceClientFactory,
    async (executable, args) => {
      commands.push([executable, ...args]);
      return {
        stdout: '',
        stderr: '',
        exitCode: executable === 'open' && args[1] === 'Device Hub' ? 0 : 1,
      };
    },
  );

  await service.configure({
    command: 'configure',
    session: 'deeptest-lite-test',
    platform: 'ios',
    deviceId: 'SIM-1',
    appId: 'com.example.app',
  });
  await service.openApp(1234);

  assert.deepEqual(opened, [
    {
      platform: 'ios',
      target: 'mobile',
      udid: 'SIM-1',
      deviceHub: true,
      app: 'com.example.app',
      relaunch: true,
      foreground: true,
      timeoutMs: 1234,
    },
  ]);
  assert.deepEqual(commands, [['open', '-a', 'Device Hub']]);
});

test('routes mobile commands through the typed agent-device client', async () => {
  const calls: unknown[][] = [];
  const client = {
    sessions: {
      close: async () => {
        calls.push(['sessions.close']);
      },
    },
    apps: {
      open: async (options: Record<string, unknown>) => {
        calls.push(['apps.open', options]);
        return { appId: options.app };
      },
    },
    interactions: {
      fill: async (options: Record<string, unknown>) => {
        calls.push(['interactions.fill', options]);
        return { filled: true };
      },
      scroll: async (options: Record<string, unknown>) => {
        calls.push(['interactions.scroll', options]);
        return { scrolled: true };
      },
    },
  };
  const session = new AgentDeviceController(
    new AgentDeviceService(async () =>
      (() => client) as unknown as AgentDeviceClientFactory,
    ),
  );

  await session.handle({
    command: 'configure',
    session: 'deeptest-lite-test',
    platform: 'harmony',
    deviceId: '127.0.0.1:5557',
    appId: 'com.example.app',
  });
  await session.handle({ command: 'apps.open', timeoutMs: 1234 });
  await session.handle({
    command: 'interactions.fill',
    ref: 'e42',
    value: 'alice',
  });
  await session.handle({ command: 'scroll', value: 'bottom' });

  assert.deepEqual(calls, [
    [
      'apps.open',
      {
        platform: 'harmonyos',
        target: 'mobile',
        serial: '127.0.0.1:5557',
        app: 'com.example.app',
        relaunch: true,
        foreground: true,
        timeoutMs: 1234,
      },
    ],
    [
      'interactions.fill',
      {
        platform: 'harmonyos',
        target: 'mobile',
        serial: '127.0.0.1:5557',
        ref: 'e42',
        text: 'alice',
        settle: true,
        verify: true,
      },
    ],
    [
      'interactions.scroll',
      {
        platform: 'harmonyos',
        target: 'mobile',
        serial: '127.0.0.1:5557',
        direction: 'bottom',
        amount: 1,
        settle: true,
      },
    ],
  ]);
  await session.handle({ command: 'sessions.close' });
  assert.deepEqual(calls.at(-1), ['sessions.close']);
});

test('assert only reports observations and leaves expected to the agent', async () => {
  let count = 1;
  let text = 'Bolt Cutters';
  const locator = {
    count: async () => count,
    textContent: async () => text,
  };
  const page = {
    locator: () => ({ first: () => locator }),
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        page,
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
  });
  await service.launch({ command: 'launch' });

  assert.equal(
    await service.execute({
      command: 'execute',
      action: 'assert',
      selector: 'text=Bolt Cutters',
      expected: '搜索结果中显示 Bolt Cutters',
    }),
    '观察到 text=Bolt Cutters：Bolt Cutters',
  );

  count = 0;
  text = '';
  assert.equal(
    await service.execute({
      command: 'execute',
      action: 'assert',
      selector: 'text=Missing',
      expected: '应该显示缺失内容',
    }),
    '观察到：未找到 text=Missing',
  );
});

test('scrolls the page through a bounded DOM scroll', async () => {
  const calls: unknown[][] = [];
  const page = {
    evaluate: async (script: unknown, value: unknown) => {
      calls.push(['evaluate', script, value]);
      return undefined;
    },
    mouse: {
      wheel: async () => {
        throw new Error('scroll should not dispatch a mouse wheel');
      },
    },
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        page,
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
  });
  await service.launch({ command: 'launch' });

  assert.equal(
    await service.execute({
      command: 'execute',
      action: 'scroll',
      value: '400',
    }),
    '已滚动页面 400px',
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.[2], 400);
});

test('dispatches playwright commands to the playwright service', async () => {
  const calls: unknown[][] = [];
  const service = {
    launch: async (request: RunnerRequest) => {
      calls.push(['launch', request.browserExecutable]);
      return { profilePath: '/tmp/profile', cdpUrl: 'http://127.0.0.1:9222' };
    },
    currentPage: async () => {
      calls.push(['currentPage']);
      return { url: 'https://example.test' };
    },
    execute: async (request: RunnerRequest) => {
      calls.push(['execute', request.action]);
      return 'clicked';
    },
    setMocks: async (request: RunnerRequest) => {
      calls.push(['setMocks', request.routes]);
      return { count: 1 };
    },
    clearMocks: async () => {
      calls.push(['clearMocks']);
      return { cleared: true };
    },
    probe: async (script: unknown) => {
      calls.push(['probe', script]);
      return { signature: 'probe' };
    },
    snapshot: async (request: RunnerRequest) => {
      calls.push(['snapshot', request.maxNodes]);
      return { snapshot: '- button "Save" [ref=e1]' };
    },
    screenshot: async (fullPage?: boolean) => {
      calls.push(['screenshot', fullPage]);
      return 'aW1hZ2U=';
    },
    captureEvidence: async (request: RunnerRequest) => {
      calls.push(['captureEvidence', request.selector]);
      return { selectorMatchCount: 1 };
    },
    extract: async (request: RunnerRequest) => {
      calls.push(['extract', request.attribute]);
      return 'value';
    },
    close: async () => {
      calls.push(['close']);
      return { closed: true };
    },
  };
  const controller = new PlaywrightController(
    service as unknown as PlaywrightOperations,
  );

  assert.deepEqual(
    await controller.handle({
      command: 'launch',
      browserExecutable: '/chrome',
    }),
    { profilePath: '/tmp/profile', cdpUrl: 'http://127.0.0.1:9222' },
  );
  assert.deepEqual(await controller.handle({ command: 'currentPage' }), {
    url: 'https://example.test',
  });
  assert.equal(
    await controller.handle({ command: 'execute', action: 'click' }),
    'clicked',
  );
  assert.deepEqual(
    await controller.handle({
      command: 'setMocks',
      routes: [{ url: '**/api/orders', body: { items: [] } }],
    }),
    { count: 1 },
  );
  assert.deepEqual(await controller.handle({ command: 'clearMocks' }), {
    cleared: true,
  });
  assert.deepEqual(
    await controller.handle({ command: 'probe', script: 'probe-script' }),
    { signature: 'probe' },
  );
  assert.deepEqual(
    await controller.handle({ command: 'snapshot', maxNodes: 12 }),
    { snapshot: '- button "Save" [ref=e1]' },
  );
  assert.deepEqual(
    await controller.handle({
      command: 'capture.evidence',
      selector: '#save',
    }),
    { selectorMatchCount: 1 },
  );
  assert.equal(
    await controller.handle({
      command: 'extract',
      selector: '#save',
      attribute: 'text',
    }),
    'value',
  );
  assert.equal(
    await controller.handle({ command: 'screenshot', fullPage: true }),
    'aW1hZ2U=',
  );
  assert.deepEqual(await controller.handle({ command: 'close' }), {
    closed: true,
  });
  assert.deepEqual(calls, [
    ['launch', '/chrome'],
    ['currentPage'],
    ['execute', 'click'],
    ['setMocks', [{ url: '**/api/orders', body: { items: [] } }]],
    ['clearMocks'],
    ['probe', 'probe-script'],
    ['snapshot', 12],
    ['captureEvidence', '#save'],
    ['extract', 'text'],
    ['screenshot', true],
    ['close'],
  ]);
});

test('executes actions through playwright refs from AI snapshots', async () => {
  const calls: unknown[][] = [];
  const page = {
    getByRef: (ref: string) => {
      calls.push(['getByRef', ref]);
      return {
        click: async () => calls.push(['click']),
      };
    },
    locator: () => {
      throw new Error('ref actions must not fall back to selectors');
    },
    url: () => 'https://example.test/',
    evaluate: async () => undefined,
    waitForLoadState: async () => undefined,
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        browser: {},
        page,
        chrome: {},
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
    closer: async () => undefined,
  });

  await service.launch({ command: 'launch', browserExecutable: '/chrome' });
  assert.equal(
    await service.execute({ command: 'execute', action: 'click', ref: 'e6' }),
    '已点击 e6',
  );
  assert.deepEqual(calls, [['getByRef', 'e6'], ['click']]);
  await service.close();
});

test('navigates with domcontentloaded and tolerates a slow load event', async () => {
  const calls: unknown[][] = [];
  let currentUrl = 'about:blank';
  const page = {
    goto: async (url: string, options: unknown) => {
      calls.push(['goto', url, options]);
      currentUrl = url;
      const error = new Error(
        'page.goto: Timeout 60000ms exceeded.\n' +
          'Call log:\n' +
          ` - navigating to "${url}", waiting until "domcontentloaded"`,
      );
      error.name = 'TimeoutError';
      throw error;
    },
    url: () => currentUrl,
    waitForLoadState: async (_state: string, options: unknown) => {
      calls.push(['waitForLoadState', options]);
    },
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        browser: {},
        page,
        chrome: {},
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
    closer: async () => undefined,
  });

  await service.launch({ command: 'launch', browserExecutable: '/chrome' });
  assert.equal(
    await service.execute({
      command: 'execute',
      action: 'navigate',
      value: 'https://practicesoftwaretesting.com/',
    }),
    '已打开 https://practicesoftwaretesting.com/',
  );
  assert.deepEqual(calls[0], [
    'goto',
    'https://practicesoftwaretesting.com/',
    { waitUntil: 'domcontentloaded', timeout: 30_000 },
  ]);
  assert.deepEqual(calls[1], ['waitForLoadState', { timeout: 5_000 }]);
  await service.close();
});

function withDomGlobals<T>(window: Window & typeof globalThis, run: () => T): T {
  const names = [
    'window',
    'document',
    'location',
    'Element',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLSelectElement',
    'HTMLTextAreaElement',
    'Node',
    'CSS',
  ] as const;
  const saved = names.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ] as const);
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: window[name],
    });
  }
  try {
    return run();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  }
}

function evidencePage(
  html: string,
  options: { closed?: boolean; hang?: boolean; url?: string } = {},
) {
  const dom = new JSDOM(html, {
    url: options.url ?? 'https://demo.test/customers',
  });
  const page = {
    isClosed: () => options.closed ?? false,
    url: () => dom.window.location.href,
    evaluate: async (script: unknown, argument: unknown) => {
      if (options.hang) return await new Promise<never>(() => undefined);
      const evaluate = script as (value: unknown) => unknown;
      return withDomGlobals(dom.window, () => evaluate(argument));
    },
  };
  return page as unknown as Parameters<typeof captureEvidence>[0];
}

test('captures a unique evidence target and redacts input values', async () => {
  const page = evidencePage(`
    <button data-testid="save-button" aria-label="保存">保存</button>
    <input data-testid="password-input" type="password" value="plain-secret" />
  `);
  const evidence = (await captureEvidence(
    page,
    '[data-testid="save-button"]',
    40,
    { node: { testId: 'save-button', role: null, tag: 'button' } },
    100,
  )) as {
    selectorMatchCount: number;
    totalCandidateCount: number;
    candidates: Array<{
      node: {
        testId: string | null;
        valuePresent: boolean;
        valueRedacted: string | null;
      };
    }>;
  };

  assert.equal(evidence.selectorMatchCount, 1);
  assert.equal(evidence.totalCandidateCount, 2);
  assert.equal(evidence.candidates[0].node.testId, 'save-button');
  const password = evidence.candidates.find(
    (candidate) => candidate.node.testId === 'password-input',
  );
  assert.equal(password?.node.valuePresent, true);
  assert.equal(password?.node.valueRedacted, '[redacted]');
  assert.doesNotMatch(JSON.stringify(evidence), /plain-secret/);
});

test('prefers stable labels and semantic text over volatile generated identifiers', async () => {
  const volatileProduct = 'product-01M6JWM15AAVCB6BE45K5NTHVM';
  const volatileInput = 'input-01M6JWM15AAVCB6BE45K5NTHVM';
  const page = evidencePage(`
    <a href="/product/pliers" data-test="${volatileProduct}">
      <h5>Combination Pliers</h5>
      <span>$12.99</span>
    </a>
    <label>Email <input data-test="${volatileInput}" /></label>
    <label for="mat-input-0">Search</label>
    <input id="mat-input-0" />
    <input id="mat-input-1" placeholder="Search orders" />
    <button data-test="add-to-cart">Add to cart</button>
  `);
  const evidence = (await captureEvidence(page, 'a', 40, null, 100)) as {
    candidates: Array<{
      node: {
        tag: string;
        testId: string | null;
        attributes: Record<string, string>;
      };
      locator: { strategy: string; value: string };
    }>;
  };

  const product = evidence.candidates.find(
    (candidate) => candidate.node.testId === volatileProduct,
  );
  const email = evidence.candidates.find(
    (candidate) => candidate.node.testId === volatileInput,
  );
  const labelled = evidence.candidates.find(
    (candidate) => candidate.node.attributes.id === 'mat-input-0',
  );
  const placeheld = evidence.candidates.find(
    (candidate) => candidate.node.attributes.id === 'mat-input-1',
  );
  const stableButton = evidence.candidates.find(
    (candidate) => candidate.node.testId === 'add-to-cart',
  );

  assert.equal(product?.locator.value, 'h5:text-is("Combination Pliers")');
  assert.equal(email?.locator.value, 'label:has-text("Email") input');
  assert.equal(
    labelled?.locator.value,
    'xpath=//label[normalize-space(.)="Search"]/following::input[1]',
  );
  assert.equal(placeheld?.locator.value, '[placeholder="Search orders"]');
  assert.equal(stableButton?.locator.value, '[data-test="add-to-cart"]');
});

test('reports missing and ambiguous selectors without hiding other candidates', async () => {
  const page = evidencePage(`
    <button data-testid="save-button">保存</button>
    <button data-testid="cancel-button">取消</button>
  `);
  const missing = (await captureEvidence(page, '#missing', 40, null, 100)) as {
    selectorMatchCount: number;
    candidates: unknown[];
  };
  const ambiguous = (await captureEvidence(page, 'button', 40, null, 100)) as {
    selectorMatchCount: number;
    candidates: unknown[];
  };

  assert.equal(missing.selectorMatchCount, 0);
  assert.equal(missing.candidates.length, 2);
  assert.equal(ambiguous.selectorMatchCount, 2);
  assert.equal(ambiguous.candidates.length, 2);
});

test('limits evidence candidates and truncates long text', async () => {
  const longText = 'x'.repeat(900);
  const page = evidencePage(
    Array.from(
      { length: 5 },
      (_, index) =>
        `<button data-testid="button-${index}">${index === 0 ? longText : index}</button>`,
    ).join(''),
  );
  const evidence = (await captureEvidence(page, 'button', 2, null, 100)) as {
    candidates: Array<{ node: { text: string } }>;
    totalCandidateCount: number;
    truncated: boolean;
  };

  assert.equal(evidence.candidates.length, 2);
  assert.equal(evidence.totalCandidateCount, 5);
  assert.equal(evidence.truncated, true);
  assert.ok(
    evidence.candidates.some((candidate) =>
      candidate.node.text.endsWith('…'),
    ),
  );
  assert.ok(
    evidence.candidates.every((candidate) => candidate.node.text.length <= 501),
  );
});

test('returns structured evidence failures for closed pages and timeouts', async () => {
  const closed = (await captureEvidence(
    evidencePage('<button>保存</button>', { closed: true }),
    'button',
    40,
    null,
    10,
  )) as { captureFailedReason?: string; selectorMatchCount: number | null };
  const timedOut = (await captureEvidence(
    evidencePage('<button>保存</button>', { hang: true }),
    'button',
    40,
    null,
    5,
  )) as { captureFailedReason?: string; selectorMatchCount: number | null };

  assert.match(closed.captureFailedReason ?? '', /页面已经关闭/);
  assert.equal(closed.selectorMatchCount, null);
  assert.match(timedOut.captureFailedReason ?? '', /采集超时/);
  assert.equal(timedOut.selectorMatchCount, null);
});

test('routes requests to the matching controller and closes both sessions', async () => {
  const calls: unknown[][] = [];
  const playwright = {
    handle: async (request: RunnerRequest) => {
      calls.push(['playwright.handle', request.command]);
      return 'playwright-result';
    },
    close: async () => {
      calls.push(['playwright.close']);
    },
  };
  const agentDevice = {
    handle: async (request: RunnerRequest) => {
      calls.push(['agentDevice.handle', request.command]);
      return 'agent-device-result';
    },
    close: async () => {
      calls.push(['agentDevice.close']);
    },
  };
  const server = new RunnerServer({ playwright, agentDevice });

  assert.equal(await server.handle({ command: 'currentPage' }), 'playwright-result');
  assert.equal(
    await server.handle({ domain: 'mobile', command: 'apps.list' }),
    'agent-device-result',
  );
  assert.deepEqual(await server.handle({ command: 'close' }), { closed: true });
  assert.deepEqual(calls, [
    ['playwright.handle', 'currentPage'],
    ['agentDevice.handle', 'apps.list'],
    ['agentDevice.close'],
    ['playwright.close'],
  ]);
});

test('times out a hanging runner command and recovers the browser', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let received = '';
  let recoveries = 0;
  let closes = 0;
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => {
    received += chunk;
  });
  const server = new RunnerServer({
    input,
    output,
    commandTimeoutMs: 20,
    playwright: {
      handle: async () => await new Promise<never>(() => undefined),
      recoverAfterTimeout: async () => {
        recoveries += 1;
      },
      close: async () => {
        closes += 1;
      },
    },
    agentDevice: {
      handle: async () => undefined,
      close: async () => undefined,
    },
  });

  const running = server.run();
  input.end(`${JSON.stringify({ id: 4, command: 'currentPage' })}\n`);
  await running;

  assert.equal(recoveries, 1);
  assert.equal(closes, 1);
  assert.deepEqual(
    received
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
    [
      {
        id: 4,
        ok: false,
        code: 'timeout',
        error: '执行代理命令超时（browser/currentPage，20ms）',
      },
    ],
  );
});

test('describes the runner without opening browser or mobile sessions', async () => {
  const server = new RunnerServer();
  const description = (await server.handle({
    command: 'describe',
  })) as Awaited<ReturnType<typeof describeRuntime>>;

  assert.equal(description.protocolVersion, RUNNER_PROTOCOL_VERSION);
  assert.equal(description.capabilities.web, true);
  assert.equal(description.capabilities.mobile, true);
  assert.match(description.dependencies.playwrightCore, /^\d+\.\d+\.\d+/);
  assert.match(description.dependencies.agentDevice, /^\d+\.\d+\.\d+/);
  await server.close();
});

test('serves controller results over the JSONL protocol', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let received = '';
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => {
    received += chunk;
  });
  const server = new RunnerServer({
    input,
    output,
    playwright: {
      handle: async (request: RunnerRequest) => {
        if (request.command === 'explode') throw new StepFailure('断言失败');
        return { url: 'https://example.test' };
      },
      close: async () => undefined,
    },
    agentDevice: {
      handle: async () => [{ id: 'emulator-5554' }],
      close: async () => undefined,
    },
  });

  const running = server.run();
  input.end(
    `${JSON.stringify({ id: 1, command: 'currentPage' })}\n` +
      `${JSON.stringify({ id: 2, domain: 'mobile', command: 'devices.list' })}\n` +
      `${JSON.stringify({ id: 3, command: 'explode' })}\n`,
  );
  await running;

  assert.deepEqual(
    received
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
    [
      { id: 1, ok: true, result: { url: 'https://example.test' } },
      { id: 2, ok: true, result: [{ id: 'emulator-5554' }] },
      { id: 3, ok: false, code: 'step_failed', error: '断言失败' },
    ],
  );
});

test('uses a low-quality viewport screenshot for model input', () => {
  assert.deepEqual(viewportScreenshotOptions, {
    type: 'jpeg',
    quality: 40,
    scale: 'css',
    fullPage: false,
    animations: 'disabled',
  });
});

test('captures recording evidence as a full-page screenshot when requested', async () => {
  let options: unknown;
  const page = {
    screenshot: async (value: unknown) => {
      options = value;
      return Buffer.from('image');
    },
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        page,
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
  });
  await service.launch({ command: 'launch' });

  assert.equal(await service.screenshot(true), 'aW1hZ2U=');
  assert.deepEqual(options, {
    type: 'jpeg',
    quality: 40,
    scale: 'css',
    fullPage: true,
    animations: 'disabled',
    timeout: 8_000,
  });

  await service.screenshot();
  assert.deepEqual(options, {
    type: 'jpeg',
    quality: 40,
    scale: 'css',
    fullPage: false,
    animations: 'disabled',
    timeout: 8_000,
  });
});

test('captures the current frame through CDP without waiting for animations', async () => {
  let playwrightCalls = 0;
  const page = {
    screenshot: async () => {
      playwrightCalls += 1;
      throw new Error('Playwright screenshot should not be used');
    },
    context: () => ({
      newCDPSession: async () => ({
        send: async (method: string) => {
          if (method === 'Page.getLayoutMetrics') {
            return { cssContentSize: { width: 800, height: 1200 } };
          }
          if (method === 'Page.captureScreenshot') {
            return { data: Buffer.from('cdp').toString('base64') };
          }
          throw new Error(`unexpected CDP method ${method}`);
        },
        detach: async () => undefined,
      }),
    }),
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        page,
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
  });
  await service.launch({ command: 'launch' });

  assert.equal(await service.screenshot(true), Buffer.from('cdp').toString('base64'));
  assert.equal(playwrightCalls, 0);
});

test('falls back to Playwright when CDP capture is unavailable', async () => {
  let options: Record<string, unknown> | undefined;
  const page = {
    screenshot: async (value: Record<string, unknown>) => {
      options = value;
      return Buffer.from('image');
    },
    context: () => ({
      newCDPSession: async () => {
        throw new Error('CDP unavailable');
      },
    }),
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        page,
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
  });
  await service.launch({ command: 'launch' });

  assert.equal(await service.screenshot(true), 'aW1hZ2U=');
  assert.equal(options?.fullPage, true);
});

test('starts Chrome with the same arguments as the legacy controlled browser', () => {
  assert.deepEqual(
    chromeLaunchArguments('/tmp/profile', 9222, { platform: 'darwin' }),
    [
      '--user-data-dir=/tmp/profile',
      '--remote-debugging-port=9222',
      '--remote-debugging-address=127.0.0.1',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-infobars',
      '--disable-save-password-bubble',
      '--hide-crash-restore-bubble',
      '--disable-component-extensions-with-background-pages',
      '--disable-translate',
      '--chrome-for-testing-config=/tmp/profile/chrome-for-testing-config.json',
      '--incognito',
      '--disable-features=PasswordManagerOnboarding,AutofillServerCommunication,AutofillEnableAccountWalletStorage,Translate',
      'about:blank',
    ],
  );
  assert.ok(
    !chromeLaunchArguments('/tmp/profile', 9222, {
      incognito: false,
    }).includes('--incognito'),
  );
});

test('adds Linux launch arguments without changing macOS or Windows', () => {
  const base = chromeLaunchArguments('/tmp/profile', 9222, {
    platform: 'win32',
    env: { WAYLAND_DISPLAY: 'wayland-0' },
  });
  assert.ok(!base.includes('--no-sandbox'));
  assert.ok(!base.includes('--ozone-platform=wayland'));

  const x11 = chromeLaunchArguments('/tmp/profile', 9222, {
    platform: 'linux',
    env: {},
  });
  assert.ok(x11.includes('--no-sandbox'));
  assert.ok(!x11.includes('--ozone-platform=wayland'));

  const wayland = chromeLaunchArguments('/tmp/profile', 9222, {
    platform: 'linux',
    env: { WAYLAND_DISPLAY: 'wayland-0' },
  });
  assert.ok(wayland.includes('--no-sandbox'));
  assert.ok(wayland.includes('--ozone-platform=wayland'));
});

test('supports headless Chrome launch without changing visible launches', () => {
  const headless = chromeLaunchArguments('/tmp/profile', 9222, {
    platform: 'darwin',
    headless: true,
  });
  assert.ok(headless.includes('--headless=new'));

  const visible = chromeLaunchArguments('/tmp/profile', 9222, {
    platform: 'darwin',
    headless: false,
  });
  assert.ok(!visible.includes('--headless=new'));
});

test('forwards the headless launch option to the browser launcher', async () => {
  const requests: unknown[] = [];
  const service = new PlaywrightService({
    launcher: async (options) => {
      requests.push(options);
      return {
        browser: {},
        page: {},
        chrome: {},
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      } as never;
    },
    closer: async () => undefined,
  });

  await service.launch({
    command: 'launch',
    browserExecutable: '/chrome',
    headless: true,
  });
  assert.deepEqual(requests[0], {
    browserExecutable: '/chrome',
    incognito: undefined,
    headless: true,
  });
});

test('waits for a stable document height with a bounded budget', async () => {
  const heights = [800, 1983, 1983, 1983];
  let calls = 0;
  const page = {
    evaluate: async () => heights[Math.min(calls++, heights.length - 1)],
    waitForTimeout: async () => new Promise((resolve) => setTimeout(resolve, 200)),
  };
  const started = Date.now();
  await waitForLayoutStable(page as never, {
    maxWaitMs: 2_000,
    stableMs: 600,
    pollMs: 200,
  });
  assert.ok(calls >= 3);
  assert.ok(Date.now() - started < 2_500);
});

test('hydration wait runs once after navigation', async () => {
  const calls: string[] = [];
  let hydrationRuns = 0;
  let previousCall = '';
  let currentUrl = 'about:blank';
  const page = {
    url: () => currentUrl,
    goto: async (url: string) => {
      currentUrl = url;
      calls.push('goto');
    },
    waitForLoadState: async () => undefined,
    evaluate: async (fn: unknown) => {
      if (String(fn).includes('scrollHeight')) {
        if (previousCall !== 'hydration') hydrationRuns += 1;
        calls.push('hydration');
        previousCall = 'hydration';
      } else {
        calls.push('other');
        previousCall = 'other';
      }
      return 1200;
    },
    waitForTimeout: async () =>
      new Promise((resolve) => setTimeout(resolve, 200)),
    locator: () => ({
      first: () => ({ click: async () => calls.push('click') }),
    }),
    getByRef: () => null,
  };
  const service = new PlaywrightService({
    launcher: async () =>
      ({
        browser: {},
        page,
        chrome: {},
        profilePath: '/tmp/profile',
        cdpUrl: 'http://127.0.0.1:9222',
      }) as never,
    closer: async () => undefined,
  });
  await service.launch({ command: 'launch', browserExecutable: '/chrome' });
  await service.execute({
    command: 'execute',
    action: 'navigate',
    value: 'https://example.test/',
  });
  await service.execute({
    command: 'execute',
    action: 'click',
    selector: '#save',
  });
  await service.execute({
    command: 'execute',
    action: 'click',
    selector: '#save',
  });
  assert.equal(hydrationRuns, 1);
});

test('aligns the window to the bottom-right of the visible screen', () => {
  assert.deepEqual(
    rightAlignedWindowBounds(
      { left: 100, top: 80, width: 1280, height: 720 },
      { x: 0, y: 25, width: 1512, height: 930 },
    ),
    { left: 232, top: 69, width: 1280, height: 886 },
  );
});

test('writes password, autofill and translate preferences', async () => {
  const profilePath = await createTemporaryChromeProfile();
  try {
    const preferences = JSON.parse(
      await readFile(`${profilePath}/Default/Preferences`, 'utf8'),
    );
    assert.deepEqual(preferences, controlledProfilePreferences());
    assert.deepEqual(
      JSON.parse(
        await readFile(chromeForTestingConfigPath(profilePath), 'utf8'),
      ),
      { enableUserEducationUI: false },
    );
    assert.equal(
      chromeForTestingConfigPath(profilePath),
      `${profilePath}/chrome-for-testing-config.json`,
    );
    await writeControlledBrowserProfile(profilePath);
  } finally {
    await rm(profilePath, { recursive: true, force: true });
  }
});

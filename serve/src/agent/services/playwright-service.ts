import {
  closeControlledBrowser,
  forceCloseControlledBrowser,
  launchControlledBrowser,
  viewportScreenshotOptions,
  type ControlledBrowserSession,
} from '../lib/playwright-browser.ts';
import {
  optionalBoolean,
  optionalNumber,
  optionalString,
  requireString,
  type RunnerRequest,
} from '../lib/request.ts';
import type { Page, Response } from 'playwright-core';

type PlaywrightLaunchResult = {
  profilePath: string;
  cdpUrl: string;
};

type MockRoute = {
  url: string;
  method?: string;
  status: number;
  body: string;
  contentType: string;
  delayMs: number;
};

type NetworkEntry = {
  url: string;
  method: string;
  status: number;
  contentType: string;
  body: string;
  capturedAt: number;
};

type PlaywrightLauncher = (
  options: {
    browserExecutable: unknown;
    incognito?: boolean;
    headless?: boolean;
  },
) => Promise<ControlledBrowserSession>;

type PlaywrightCloser = (
  session: ControlledBrowserSession | null,
) => Promise<void>;

export interface PlaywrightOperations {
  launch(request: RunnerRequest): Promise<PlaywrightLaunchResult>;
  close(): Promise<{ closed: boolean }>;
  forceClose(): Promise<void>;
  observe(script: unknown): Promise<unknown>;
  probe(script: unknown): Promise<unknown>;
  snapshot(request: RunnerRequest): Promise<unknown>;
  screenshot(fullPage?: boolean): Promise<string>;
  navigate(url: unknown): Promise<string>;
  setMocks(request: RunnerRequest): Promise<{ count: number }>;
  clearMocks(): Promise<{ cleared: boolean }>;
  network(): Promise<{ requests: NetworkEntry[] }>;
  resetPage(): Promise<{ reset: boolean }>;
  installRecorder(script: unknown): Promise<{ installed: boolean }>;
  drainRecordedEvents(script: unknown): Promise<unknown[]>;
  currentPage(): Promise<{ url: string; title: string }>;
  captureEvidence(request: RunnerRequest): Promise<unknown>;
  extract(request: RunnerRequest): Promise<unknown>;
  execute(request: RunnerRequest): Promise<string>;
}

export class PlaywrightService implements PlaywrightOperations {
  private readonly launcher: PlaywrightLauncher;
  private readonly closer: PlaywrightCloser;
  private session: ControlledBrowserSession | null;
  private mockRoutes: MockRoute[];
  private mockRoutesInstalled: boolean;
  private networkEntries: NetworkEntry[];

  constructor({
    launcher = launchControlledBrowser,
    closer = closeControlledBrowser,
  }: { launcher?: PlaywrightLauncher; closer?: PlaywrightCloser } = {}) {
    this.launcher = launcher;
    this.closer = closer;
    this.session = null;
    this.mockRoutes = [];
    this.mockRoutesInstalled = false;
    this.networkEntries = [];
  }

  async launch(request: RunnerRequest): Promise<PlaywrightLaunchResult> {
    if (this.session) {
      return {
        profilePath: this.session.profilePath,
        cdpUrl: this.session.cdpUrl,
      };
    }
    this.session = await this.launcher({
      browserExecutable: request.browserExecutable,
      incognito: optionalBoolean(request.incognito),
      headless: optionalBoolean(request.headless),
    });
    this.attachNetworkCapture(this.session.page);
    return {
      profilePath: this.session.profilePath,
      cdpUrl: this.session.cdpUrl,
    };
  }

  async close(): Promise<{ closed: boolean }> {
    const session = this.session;
    this.session = null;
    this.mockRoutes = [];
    this.mockRoutesInstalled = false;
    this.networkEntries = [];
    await this.closer(session);
    return { closed: true };
  }

  async forceClose(): Promise<void> {
    const session = this.session;
    this.session = null;
    await forceCloseControlledBrowser(session);
  }

  async observe(script: unknown): Promise<unknown> {
    return await this.requirePage().evaluate(requireString(script, 'script'));
  }

  async probe(script: unknown): Promise<unknown> {
    return await this.requirePage().evaluate(requireString(script, 'script'));
  }

  async snapshot(request: RunnerRequest): Promise<unknown> {
    const page = this.requirePage();
    const maxNodes = Math.min(
      Math.max(optionalNumber(request.maxNodes) ?? 40, 1),
      120,
    );
    const depth = Math.min(
      Math.max(optionalNumber(request.depth) ?? 8, 1),
      20,
    );
    const started = Date.now();
    const snapshot = await page.ariaSnapshot({
      mode: 'ai',
      boxes: true,
      depth,
      timeout: 5_000,
    });
    const lines = snapshot.split('\n').filter((line) => line.trim());
    const bounded = lines.slice(0, maxNodes).join('\n').slice(0, 16_000);
    return {
      snapshot: bounded,
      url: page.url(),
      title: await page.title(),
      totalNodes: lines.length,
      truncated: lines.length > maxNodes || bounded.length >= 16_000,
      elapsedMs: Date.now() - started,
    };
  }

  async screenshot(fullPage = false): Promise<string> {
    const page = this.requirePage();
    const attempts = fullPage
      ? [
          () => captureViaCdp(page, true),
          () => captureViaCdp(page, false),
          () =>
            page.screenshot({
              ...viewportScreenshotOptions,
              fullPage: true,
              timeout: playwrightScreenshotFallbackMs,
            }),
        ]
      : [
          () => captureViaCdp(page, false),
          () =>
            page.screenshot({
              ...viewportScreenshotOptions,
              fullPage: false,
              timeout: playwrightScreenshotFallbackMs,
            }),
        ];
    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        return (await attempt()).toString('base64');
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('截图失败：当前页面无法提供可截取的画面');
  }

  async navigate(url: unknown): Promise<string> {
    const target = requireString(url, 'url');
    await gotoForExploration(this.requirePage(), target);
    return `已打开 ${target}`;
  }

  async setMocks(request: RunnerRequest): Promise<{ count: number }> {
    const routes = Array.isArray(request.routes) ? request.routes : [];
    this.mockRoutes = routes.map((raw, index) => {
      if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error(`routes[${index}] 必须是对象`);
      }
      const route = raw as Record<string, unknown>;
      const body = route.body;
      const contentType =
        optionalString(route.contentType)?.trim() ||
        (typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json');
      return {
        url: requireString(route.url, `routes[${index}].url`),
        method: optionalString(route.method)?.trim().toUpperCase() || undefined,
        status: Math.min(Math.max(optionalNumber(route.status) ?? 200, 100), 599),
        body:
          typeof body === 'string'
            ? body
            : JSON.stringify(body == null ? {} : body),
        contentType,
        delayMs: Math.min(Math.max(optionalNumber(route.delayMs) ?? 0, 0), 10_000),
      };
    });
    if (!this.mockRoutesInstalled) {
      await this.requirePage().route('**/*', async (route) => {
        const request = route.request();
        const target = this.mockRoutes.find(
          (candidate) =>
            wildcardMatches(candidate.url, request.url()) &&
            (!candidate.method || candidate.method === request.method().toUpperCase()),
        );
        if (!target) {
          await route.continue();
          return;
        }
        if (target.delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, target.delayMs));
        }
        await route.fulfill({
          status: target.status,
          contentType: target.contentType,
          body: target.body,
        });
      });
      this.mockRoutesInstalled = true;
    }
    return { count: this.mockRoutes.length };
  }

  async clearMocks(): Promise<{ cleared: boolean }> {
    const page = this.session?.page;
    this.mockRoutes = [];
    if (page && this.mockRoutesInstalled) {
      await page.unroute('**/*');
    }
    this.mockRoutesInstalled = false;
    return { cleared: true };
  }

  async network(): Promise<{ requests: NetworkEntry[] }> {
    return { requests: this.networkEntries.slice(-40) };
  }

  private attachNetworkCapture(page: Page): void {
    if (typeof page.on !== 'function') return;
    page.on('response', (response) => {
      const type = response.request().resourceType();
      if (type !== 'xhr' && type !== 'fetch') return;
      void this.recordNetwork(response).catch(() => undefined);
    });
  }

  private async recordNetwork(response: Response): Promise<void> {
    const contentType = response.headers()['content-type'] ?? '';
    let body = '';
    if (/json|text|xml|javascript/i.test(contentType)) {
      body = await Promise.race([
        response.text().catch(() => ''),
        new Promise<string>((resolve) => setTimeout(() => resolve(''), 2_000)),
      ]);
    }
    const entry: NetworkEntry = {
      url: response.url(),
      method: response.request().method(),
      status: response.status(),
      contentType,
      body: body.slice(0, 20_000),
      capturedAt: Date.now(),
    };
    const key = `${entry.method} ${entry.url}`;
    this.networkEntries = this.networkEntries.filter(
      (candidate) => `${candidate.method} ${candidate.url}` !== key
    );
    this.networkEntries.push(entry);
    if (this.networkEntries.length > 80) {
      this.networkEntries.splice(0, this.networkEntries.length - 80);
    }
  }

  async resetPage(): Promise<{ reset: boolean }> {
    const session = this.requireSession();
    await session.page
      .evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      })
      .catch(() => undefined);
    await session.browser.contexts()[0]?.clearCookies().catch(() => undefined);
    await session.page.goto('about:blank');
    return { reset: true };
  }

  async installRecorder(script: unknown): Promise<{ installed: boolean }> {
    const source = requireString(script, 'script');
    const page = this.requirePage();
    await page.addInitScript(source);
    await page.evaluate(source);
    return { installed: true };
  }

  async drainRecordedEvents(script: unknown): Promise<unknown[]> {
    const raw = await this.requirePage().evaluate(
      requireString(script, 'script'),
    );
    if (Array.isArray(raw)) return raw;
    if (typeof raw !== 'string') {
      throw new Error('录制事件格式无效');
    }
    try {
      const events: unknown = JSON.parse(raw);
      return Array.isArray(events) ? events : [];
    } catch {
      throw new Error('录制事件 JSON 无效');
    }
  }

  async currentPage(): Promise<{ url: string; title: string }> {
    const page = this.requirePage();
    return {
      url: page.url(),
      title: await page.title(),
    };
  }

  async captureEvidence(request: RunnerRequest): Promise<unknown> {
    const selector = requireString(request.selector, 'selector');
    const limit = Math.min(
      Math.max(optionalNumber(request.limit) ?? 40, 1),
      40,
    );
    return await captureEvidence(
      this.requirePage(),
      selector,
      limit,
      request.target,
    );
  }

  async extract(request: RunnerRequest): Promise<unknown> {
    const expression = optionalString(request.expression);
    if (expression) {
      return await this.requirePage().evaluate(expression);
    }
    const selector = requireString(request.selector, 'selector');
    const attribute = optionalString(request.attribute) || 'text';
    const locator = this.requirePage().locator(selector).first();
    await locator.waitFor({ state: 'attached', timeout: 10_000 });
    return await locator.evaluate((element, name) => {
      const text = String(
        (element as HTMLElement).innerText ?? element.textContent ?? '',
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (name === 'text' || name === 'textContent') return text;
      if (name === 'value') {
        return (
          (element as HTMLInputElement).value ??
          element.getAttribute('value') ??
          ''
        );
      }
      if (name === 'html') return element.innerHTML;
      const attributeValue = element.getAttribute(name);
      if (attributeValue != null) return attributeValue;
      const property = (element as unknown as Record<string, unknown>)[name];
      return property == null ? null : property;
    }, attribute);
  }

  async execute(request: RunnerRequest): Promise<string> {
    return await executeAction(this.requirePage(), request);
  }

  requirePage(): Page {
    return this.requireSession().page;
  }

  requireSession(): ControlledBrowserSession {
    if (!this.session) throw new Error('浏览器尚未启动');
    return this.session;
  }
}

const evidenceCaptureTimeoutMs = 5_000;
const explorationNavigationTimeoutMs = 30_000;
const explorationActionTimeoutMs = 20_000;
const explorationLoadSettleTimeoutMs = 5_000;
const explorationDomQuietMs = 350;
const explorationDomQuietTimeoutMs = 2_500;
const cdpScreenshotTimeoutMs = 6_000;
const cdpLayoutMetricsTimeoutMs = 2_000;
const playwrightScreenshotFallbackMs = 8_000;
const hydrationMaxWaitMs = 2_000;
const hydrationStableMs = 600;
const hydrationPollMs = 200;
const hydrationPending = new WeakMap<Page, boolean>();

export type LayoutStableOptions = {
  maxWaitMs?: number;
  stableMs?: number;
  pollMs?: number;
};

export async function waitForLayoutStable(
  page: Page,
  options: LayoutStableOptions = {},
): Promise<void> {
  const maxWaitMs = options.maxWaitMs ?? hydrationMaxWaitMs;
  const stableMs = options.stableMs ?? hydrationStableMs;
  const pollMs = options.pollMs ?? hydrationPollMs;
  const started = Date.now();
  let previousHeight = -1;
  let stableSince = started;

  while (Date.now() - started < maxWaitMs) {
    const height = await page
      .evaluate(() => document.documentElement.scrollHeight)
      .catch(() => null);
    if (typeof height !== 'number') return;
    if (height !== previousHeight) {
      previousHeight = height;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= stableMs) {
      return;
    }
    await page.waitForTimeout(pollMs).catch(() => undefined);
  }
}

function markHydrationPending(page: Page): void {
  hydrationPending.set(page, true);
}

async function ensureHydrationSettled(page: Page): Promise<void> {
  if (!hydrationPending.get(page)) return;
  hydrationPending.delete(page);
  await waitForLayoutStable(page);
}

async function captureWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label}超时（${timeoutMs}ms）`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function captureViaCdp(page: Page, fullPage: boolean): Promise<Buffer> {
  const session = await captureWithTimeout(
    page.context().newCDPSession(page),
    cdpScreenshotTimeoutMs,
    'CDP 会话创建',
  );
  try {
    let clip:
      | { x: number; y: number; width: number; height: number; scale: number }
      | undefined;
    if (fullPage) {
      const metrics = (await captureWithTimeout(
        session.send('Page.getLayoutMetrics') as Promise<Record<string, unknown>>,
        cdpLayoutMetricsTimeoutMs,
        'CDP 布局读取',
      )) as {
        cssContentSize?: { width?: number; height?: number };
        contentSize?: { width?: number; height?: number };
      };
      const size = metrics.cssContentSize ?? metrics.contentSize;
      const width = Number(size?.width);
      const height = Number(size?.height);
      if (width > 0 && height > 0) {
        clip = { x: 0, y: 0, width, height, scale: 1 };
      }
    }
    const result = (await captureWithTimeout(
      session.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 40,
        fromSurface: true,
        optimizeForSpeed: true,
        captureBeyondViewport: fullPage,
        ...(clip ? { clip } : {}),
      }) as Promise<{ data?: string }>,
      cdpScreenshotTimeoutMs,
      'CDP 截图',
    )) as { data?: string };
    if (!result.data) throw new Error('CDP 截图没有返回图片数据');
    return Buffer.from(result.data, 'base64');
  } finally {
    await session.detach().catch(() => undefined);
  }
}

async function gotoForExploration(page: Page, url: string): Promise<void> {
  try {
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: explorationNavigationTimeoutMs,
    });
  } catch (error) {
    const current = page.url();
    const navigationCommitted = current !== '' && current !== 'about:blank';
    if (!isNavigationTimeout(error) || !navigationCommitted) throw error;
  }
  await page
    .waitForLoadState('load', { timeout: explorationLoadSettleTimeoutMs })
    .catch(() => undefined);
  markHydrationPending(page);
}

function wildcardMatches(pattern: string, value: string): boolean {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

async function settleAfterInteraction(page: Page): Promise<void> {
  const beforeUrl = page.url();
  await waitForDomQuiet(page);
  if (page.url() === beforeUrl) return;
  await page
    .waitForLoadState('domcontentloaded', { timeout: explorationLoadSettleTimeoutMs })
    .catch(() => undefined);
  await page
    .waitForLoadState('networkidle', { timeout: explorationLoadSettleTimeoutMs })
    .catch(() => undefined);
  await waitForDomQuiet(page);
  markHydrationPending(page);
  await page
    .evaluate(() => window.scrollTo(0, 0))
    .catch(() => undefined);
}

async function waitForDomQuiet(page: Page): Promise<void> {
  await page
    .evaluate(
      ({ quietMs, timeoutMs }) =>
        new Promise<void>((resolve) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            observer.disconnect();
            if (timer) clearTimeout(timer);
            resolve();
          };
          const observer = new MutationObserver(() => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(finish, quietMs);
          });
          observer.observe(document.documentElement, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
          });
          timer = setTimeout(finish, quietMs);
          setTimeout(finish, timeoutMs);
        }),
      {
        quietMs: explorationDomQuietMs,
        timeoutMs: explorationDomQuietTimeoutMs,
      },
    )
    .catch(() => undefined);
}

function isNavigationTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(error.message))
  );
}

export async function captureEvidence(
  page: Page,
  selector: string,
  limit: number,
  target: unknown,
  timeoutMs = evidenceCaptureTimeoutMs,
): Promise<unknown> {
  if (page.isClosed()) {
    return {
      schemaVersion: 1,
      platform: 'web',
      capturedAt: new Date().toISOString(),
      page: { url: '', title: '', routeKey: '' },
      selector,
      selectorMatchCount: null,
      candidates: [],
      totalCandidateCount: 0,
      truncated: false,
      captureFailedReason: '页面已经关闭，无法采集当前控件现场',
    };
  }
  let timeout: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      page.evaluate(
        evidenceScript,
        JSON.parse(
          JSON.stringify({
            selector,
            limit,
            target: target ?? null,
          }),
        ) as { selector: string; limit: number; target: unknown },
      ),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`当前现场采集超时（${timeoutMs}ms）`)),
          timeoutMs,
        );
      }),
    ]);
    return result;
  } catch (error) {
    const pageState = (() => {
      try {
        return { url: page.url(), title: '' };
      } catch {
        return { url: '', title: '' };
      }
    })();
    return {
      schemaVersion: 1,
      platform: 'web',
      capturedAt: new Date().toISOString(),
      page: {
        url: pageState.url,
        title: pageState.title,
        routeKey: routeKey(pageState.url),
      },
      selector,
      selectorMatchCount: null,
      candidates: [],
      totalCandidateCount: 0,
      truncated: false,
      captureFailedReason:
        error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function routeKey(url: string): string {
  try {
    return new URL(url).pathname || '/';
  } catch {
    return '/';
  }
}

function evidenceScript({
  selector,
  limit,
  target,
}: {
  selector: string;
  limit: number;
  target: unknown;
}) {
  const text = (value: unknown) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const truncate = (value: string, max = 500) =>
    value.length <= max ? value : `${value.slice(0, max)}…`;
  const visible = (element: Element) => {
    const style = window.getComputedStyle(element);
    return (
      style.visibility !== 'hidden' &&
      style.display !== 'none' &&
      element.getClientRects().length > 0
    );
  };
  const boundsOf = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: Math.round(rect.x * 100) / 100,
      y: Math.round(rect.y * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
    };
  };
  const stableAttributes = (element: Element) => {
    const attributes: Record<string, string> = {};
    for (const name of [
      'id',
      'name',
      'data-testid',
      'data-test',
      'aria-label',
      'aria-labelledby',
      'placeholder',
      'type',
      'role',
      'href',
    ]) {
      const value = element.getAttribute(name);
      if (value) attributes[name] = truncate(value, 200);
    }
    return attributes;
  };
  const ancestorPath = (element: Element) => {
    const path: Array<{ role: string; name: string | null; index: number | null }> =
      [];
    let current = element.parentElement;
    while (current && current !== document.documentElement && path.length < 6) {
      const role = current.getAttribute('role') || current.tagName.toLowerCase();
      const name = text(
        current.getAttribute('aria-label') ||
          current.getAttribute('data-testid') ||
          '',
      );
      const parent = current.parentElement;
      const index = parent
        ? Array.from(parent.children)
            .filter((item) => item.tagName === current?.tagName)
            .indexOf(current)
        : 0;
      path.unshift({
        role,
        name: name || null,
        index: index >= 0 ? index : null,
      });
      current = current.parentElement;
    }
    return path;
  };
  const unique = (value: string) => {
    try {
      return document.querySelectorAll(value).length === 1;
    } catch {
      return false;
    }
  };
  const pathSelector = (element: Element) => {
    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current !== document.documentElement) {
      const tag = current.tagName.toLowerCase();
      const parent: Element | null = current.parentElement;
      if (!parent) break;
      const siblings = Array.from(parent.children).filter(
        (item) => item.tagName === current?.tagName,
      );
      parts.unshift(`${tag}:nth-of-type(${siblings.indexOf(current) + 1})`);
      current = parent;
    }
    return parts.join(' > ');
  };
  const normalizedText = (value: unknown) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const textMatchCount = (tag: string, value: string) => {
    const wanted = normalizedText(value);
    if (!wanted) return 0;
    return Array.from(document.querySelectorAll(tag)).filter(
      (item) => normalizedText(item.textContent) === wanted,
    ).length;
  };
  const escapeTextSelector = (value: string) =>
    JSON.stringify(String(value)).slice(1, -1);
  const xpathLiteral = (value: string) => {
    if (!value.includes('"')) return `"${value}"`;
    if (!value.includes("'")) return `'${value}'`;
    const literals: string[] = [];
    value.split('"').forEach((part, index) => {
      if (index > 0) literals.push(`'"'`);
      if (part) literals.push(`"${part}"`);
    });
    return `concat(${literals.join(', ')})`;
  };
  const volatileValue = (value: string | null) => {
    const source = String(value ?? '').trim();
    if (!source) return false;
    if (/^:r[0-9a-z]+:$/i.test(source)) return true;
    const normalized = source.replace(/^[#.:]+/, '');
    if (/^\d+$/.test(normalized)) return true;
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(normalized)) return true;
    if (/^[0-9a-f]{16,}$/i.test(normalized) && /\d/.test(normalized)) {
      return true;
    }
    if (/^[0-9a-hjkmnp-tv-z]{26}$/i.test(normalized)) return true;
    if (
      /^(?:mat|cdk|ng|mui|ember|react|rc|el|ant|radix|headlessui|downshift)[-_:][a-z0-9:_-]*\d+[a-z0-9:_-]*$/i.test(
        normalized,
      )
    ) {
      return true;
    }
    if (
      /^(?:input|select|textarea|checkbox|radio|button|field|form|item|row|cell|tab|panel|dialog|tooltip|menu|option|component|node|element|control)[-_:]?\d+$/i.test(
        normalized,
      )
    ) {
      return true;
    }
    const parts = normalized.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    const candidates = parts.length > 0 ? parts : [source];
    return candidates.some((part) => {
      if (/^\d{6,}$/.test(part)) return true;
      if (/^[a-f0-9]{16,}$/i.test(part) && /\d/.test(part)) return true;
      if (/^[0-9a-hjkmnp-tv-z]{26}$/i.test(part)) return true;
      return (
        part.length >= 12 &&
        /[a-z]/.test(part) &&
        /[A-Z]/.test(part) &&
        /\d/.test(part)
      );
    });
  };
  const textSelectorFor = (element: Element) => {
    const tag = element.tagName.toLowerCase();
    if (!/^(?:a|button|h[1-6]|p|span)$/.test(tag)) return null;
    const value = normalizedText(element.textContent);
    if (!value || value.length > 120) return null;
    if (textMatchCount(tag, value) !== 1) return null;
    return {
      strategy: 'text',
      value: `${tag}:text-is("${escapeTextSelector(value)}")`,
      unique: true,
    };
  };
  const semanticSelectorFor = (element: Element) => {
    const title = Array.from(
      element.querySelectorAll(
        'h1, h2, h3, h4, h5, h6, [role="heading"], [data-test*="name" i], [data-test*="title" i], [class*="title" i], [itemprop="name"]',
      ),
    )
      .map((item) => textSelectorFor(item))
      .find(Boolean);
    return title ?? textSelectorFor(element);
  };
  const labelSelectorFor = (element: Element) => {
    if (
      !(element instanceof HTMLInputElement) &&
      !(element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLTextAreaElement)
    ) {
      return null;
    }
    const labels = Array.from(element.labels ?? []);
    if (labels.length !== 1) return null;
    const labelText = normalizedText(labels[0].textContent);
    if (!labelText || labelText.length > 120) return null;
    const sameLabels = Array.from(document.querySelectorAll('label')).filter(
      (item) => normalizedText(item.textContent) === labelText,
    );
    if (sameLabels.length !== 1) return null;
    const tag = element.tagName.toLowerCase();
    if (!labels[0].contains(element)) {
      return {
        strategy: 'label',
        value: `xpath=//label[normalize-space(.)=${xpathLiteral(labelText)}]/following::${tag}[1]`,
        unique: true,
      };
    }
    return {
      strategy: 'label',
      value: `label:has-text("${escapeTextSelector(labelText)}") ${tag}`,
      unique: true,
    };
  };
  const selectorCandidatesFor = (element: Element) => {
    const candidates: Array<{
      strategy: string;
      value: string;
      unique: boolean;
    }> = [];
    const push = (strategy: string, value: string, isUnique = true) => {
      if (
        !value ||
        candidates.some((candidate) => candidate.value === value)
      ) {
        return;
      }
      candidates.push({ strategy, value, unique: isUnique });
    };
    const testIdAttribute = element.hasAttribute('data-test')
      ? 'data-test'
      : element.hasAttribute('data-testid')
        ? 'data-testid'
        : null;
    const testId = testIdAttribute
      ? element.getAttribute(testIdAttribute)
      : null;
    const testIdSelector =
      testId && testIdAttribute
        ? `[${testIdAttribute}=${JSON.stringify(testId)}]`
        : '';
    if (testIdSelector && !volatileValue(testId) && unique(testIdSelector)) {
      push('test_id', testIdSelector);
    }
    for (const attribute of ['name', 'aria-label']) {
      const value = element.getAttribute(attribute);
      if (!value || volatileValue(value)) continue;
      const locator = `[${attribute}=${JSON.stringify(value)}]`;
      if (unique(locator)) {
        push(attribute === 'name' ? 'name' : 'label', locator);
      }
    }
    const label = labelSelectorFor(element);
    if (label) push(label.strategy, label.value, label.unique);
    const placeholder = element.getAttribute('placeholder');
    if (placeholder && !volatileValue(placeholder)) {
      const locator = `[placeholder=${JSON.stringify(placeholder)}]`;
      if (unique(locator)) push('label', locator);
    }
    if (element.id && !volatileValue(element.id)) {
      const value = `#${CSS.escape(element.id)}`;
      if (unique(value)) push('id', value);
    }
    const semantic = semanticSelectorFor(element);
    if (semantic) push(semantic.strategy, semantic.value, semantic.unique);
    push('css', pathSelector(element));
    if (testIdSelector) {
      push('test_id', testIdSelector, unique(testIdSelector));
    }
    return candidates;
  };
  const interactiveSelector = [
    'a[href]',
    'a.btn',
    'a[role="button"]',
    '.btn',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="combobox"]',
    '[contenteditable="true"]',
    '[data-testid]',
    '[data-test]',
    'table',
    '[role="status"]',
    '[role="alert"]',
    '[role="dialog"]',
    '[aria-live]',
    '[aria-invalid="true"]',
    'h1',
    'h2',
    'h3',
    'h4',
    'label',
  ].join(',');
  const page = {
    url: location.href,
    title: document.title || '',
    routeKey: location.pathname || '/',
  };
  const targetNode =
    target && typeof target === 'object' && 'node' in target
      ? (target as { node?: Record<string, unknown> }).node
      : undefined;
  const normalized = (value: unknown) => text(value).toLowerCase();
  const score = (
    node: {
      testId?: string | null;
      role?: string | null;
      accessibilityName?: string | null;
      label?: string | null;
      text?: string;
      tag?: string;
    },
  ) => {
    if (!targetNode) return 0;
    let total = 0;
    if (targetNode.testId && targetNode.testId === node.testId) total += 0.35;
    if (targetNode.role && targetNode.role === node.role) total += 0.15;
    if (
      targetNode.accessibilityName &&
      normalized(targetNode.accessibilityName) ===
        normalized(node.accessibilityName)
    ) {
      total += 0.2;
    }
    if (
      targetNode.label &&
      normalized(targetNode.label) === normalized(node.label)
    ) {
      total += 0.12;
    }
    if (targetNode.text && normalized(targetNode.text) === normalized(node.text)) {
      total += 0.12;
    }
    if (targetNode.tag && targetNode.tag === node.tag) total += 0.04;
    return total;
  };
  const nodes = Array.from(document.querySelectorAll(interactiveSelector))
    .filter((element): element is HTMLElement => element instanceof HTMLElement)
    .slice(0, 400)
    .map((element) => {
      const locatorCandidates = selectorCandidatesFor(element);
      const locator = locatorCandidates[0] ?? {
        strategy: 'css',
        value: pathSelector(element),
        unique: true,
      };
      const testId =
        element.getAttribute('data-testid') || element.getAttribute('data-test');
      const control =
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement;
      const node = {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute('role'),
        accessibilityName:
          element.getAttribute('aria-label') ||
          element.getAttribute('name') ||
          null,
        testId,
        label:
          element.getAttribute('aria-label') ||
          element.getAttribute('placeholder') ||
          null,
        text: truncate(text(element.innerText || element.textContent), 500),
        directText: truncate(
          text(
            Array.from(element.childNodes)
              .filter((child) => child.nodeType === Node.TEXT_NODE)
              .map((child) => child.textContent)
              .join(' '),
          ),
          500,
        ),
        placeholder: element.getAttribute('placeholder'),
        ariaLabel: element.getAttribute('aria-label'),
        inputType: element.getAttribute('type'),
        href: element.getAttribute('href'),
        valuePresent: control
          ? Boolean((element as HTMLInputElement).value)
          : false,
        valueRedacted: control
          ? (element as HTMLInputElement).value
            ? '[redacted]'
            : null
          : null,
        visible: visible(element),
        enabled:
          'disabled' in element
            ? !(element as HTMLInputElement).disabled
            : element.getAttribute('aria-disabled') !== 'true',
        checked:
          element instanceof HTMLInputElement &&
          ['checkbox', 'radio'].includes(element.type)
            ? element.checked
            : null,
        required: 'required' in element
          ? Boolean((element as HTMLInputElement).required)
          : element.getAttribute('aria-required') === 'true',
        readonly: 'readOnly' in element
          ? Boolean((element as HTMLInputElement).readOnly)
          : element.getAttribute('aria-readonly') === 'true',
        invalid: control
          ? !(element as HTMLInputElement).validity.valid ||
            element.getAttribute('aria-invalid') === 'true'
          : element.getAttribute('aria-invalid') === 'true',
        bounds: boundsOf(element),
        attributes: stableAttributes(element),
        ancestorPath: ancestorPath(element),
      };
      return {
        schemaVersion: 1,
        platform: 'web',
        capturedAt: new Date().toISOString(),
        page,
        node,
        locator,
        locatorCandidates: locatorCandidates.map((candidate) => ({
          ...candidate,
          source: 'generated',
        })),
        score: score(node),
      };
    })
    .sort((left, right) => right.score - left.score);
  let selectorMatchCount: number | null = null;
  let captureFailedReason: string | null = null;
  try {
    selectorMatchCount = document.querySelectorAll(selector).length;
  } catch (error) {
    captureFailedReason =
      error instanceof Error ? error.message : String(error);
  }
  return {
    schemaVersion: 1,
    platform: 'web',
    capturedAt: new Date().toISOString(),
    page,
    selector,
    selectorMatchCount,
    candidates: nodes.slice(0, limit).map(({ score: _score, ...node }) => node),
    totalCandidateCount: nodes.length,
    truncated: nodes.length > limit,
    ...(captureFailedReason ? { captureFailedReason } : {}),
  };
}

async function executeAction(
  page: Page,
  request: RunnerRequest,
): Promise<string> {
  const action = requireString(request.action, 'action');
  const selector = optionalString(request.selector);
  const ref = optionalString(request.ref);
  const value = optionalString(request.value);
  const locator = ref
    ? page.getByRef(ref)
    : selector
      ? page.locator(selector).first()
      : null;

  switch (action) {
    case 'navigate':
      if (!value) throw new Error('navigate 缺少 value');
      await gotoForExploration(page, value);
      return `已打开 ${value}`;
    case 'click':
      if (!locator) throw new Error('click 缺少 locator');
      await ensureHydrationSettled(page);
      await locator.click({ timeout: explorationActionTimeoutMs });
      await settleAfterInteraction(page);
      return `已点击 ${ref ?? selector}`;
    case 'fill':
      if (!locator) throw new Error('fill 缺少 locator');
      if (value == null) throw new Error('fill 缺少 value');
      await ensureHydrationSettled(page);
      await locator.fill(value, { timeout: explorationActionTimeoutMs });
      return `已填写 ${ref ?? selector}`;
    case 'select':
      if (!locator) throw new Error('select 缺少 locator');
      if (value == null) throw new Error('select 缺少 value');
      await ensureHydrationSettled(page);
      await locator.selectOption(value, { timeout: explorationActionTimeoutMs });
      await settleAfterInteraction(page);
      return `已选择 ${ref ?? selector}`;
    case 'press':
      if (!value) throw new Error('press 缺少 value');
      await ensureHydrationSettled(page);
      if (locator) {
        await locator.press(value, { timeout: explorationActionTimeoutMs });
      } else {
        await page.keyboard.press(value);
      }
      await settleAfterInteraction(page);
      return `已按键 ${value}`;
    case 'scroll': {
      await ensureHydrationSettled(page);
      const distance = Number.parseInt(value ?? '600', 10);
      if (locator) {
        await locator.scrollIntoViewIfNeeded({ timeout: 5_000 });
        return `已滚动到 ${ref ?? selector}`;
      }
      await page.evaluate(
        (pixels) => window.scrollBy(0, pixels),
        Number.isFinite(distance) ? distance : 600,
      );
      return `已滚动页面 ${distance}px`;
    }
    case 'wait': {
      const milliseconds = Number.parseInt(value ?? '1000', 10);
      await page.waitForTimeout(Number.isFinite(milliseconds) ? milliseconds : 1000);
      return `已等待 ${milliseconds}ms`;
    }
    case 'assert': {
      if (!locator) throw new Error('assert 缺少 locator');
      const count = await locator.count();
      if (count === 0) {
        return `观察到：未找到 ${ref ?? selector}`;
      }
      const actual = ((await locator.textContent()) ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 500);
      return `观察到 ${ref ?? selector}：${actual || '（无文本）'}`;
    }
    case 'function':
      throw new Error('函数调用需要通过 Playwright 函数执行器运行');
    default:
      throw new Error(`不支持的浏览器动作：${action}`);
  }
}

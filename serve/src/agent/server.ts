import { createInterface } from 'node:readline';

import { AgentDeviceController } from './controllers/agent-device-controller.ts';
import { PlaywrightController } from './controllers/playwright-controller.ts';
import { errorMessage, StepFailure } from './lib/errors.ts';
import {
  requireRunnerRequest,
  type RunnerRequest,
} from './lib/request.ts';
import { describeRuntime } from './runtime.ts';

interface RunnerController {
  handle(request: RunnerRequest): Promise<unknown>;
  recoverAfterTimeout?(): Promise<void>;
  close(): Promise<unknown>;
}

interface RunnerServerOptions {
  playwright?: RunnerController;
  agentDevice?: RunnerController;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  commandTimeoutMs?: number;
}

export type RunnerResponse =
  | { id: unknown; ok: true; result: unknown }
  | {
      id: unknown;
      ok: false;
      code: 'step_failed' | 'browser' | 'timeout';
      error: string;
    };

class RunnerTimeoutError extends Error {
  readonly domain: string;
  readonly command: string;
  readonly timeoutMs: number;

  constructor(domain: string, command: string, timeoutMs: number) {
    super(`执行代理命令超时（${domain}/${command}，${timeoutMs}ms）`);
    this.name = 'RunnerTimeoutError';
    this.domain = domain;
    this.command = command;
    this.timeoutMs = timeoutMs;
  }
}

const BROWSER_COMMAND_TIMEOUTS: Record<string, number> = {
  launch: 55_000,
  navigate: 55_000,
  execute: 45_000,
  observe: 20_000,
  probe: 20_000,
  snapshot: 20_000,
  screenshot: 25_000,
  resetPage: 20_000,
  'capture.evidence': 20_000,
  extract: 20_000,
  currentPage: 10_000,
  close: 10_000,
};
const BROWSER_DEFAULT_TIMEOUT_MS = 30_000;
const MOBILE_COMMAND_TIMEOUTS: Record<string, number> = {
  configure: 300_000,
  'apps.openUrl': 45_000,
  'apps.open': 45_000,
  'command.wait': 45_000,
  close: 10_000,
  'sessions.close': 10_000,
};
const MOBILE_DEFAULT_TIMEOUT_MS = 60_000;
const RECOVERY_TIMEOUT_MS = 5_000;

export class RunnerServer {
  private readonly playwright: RunnerController;
  private readonly agentDevice: RunnerController;
  private readonly input: NodeJS.ReadableStream;
  private readonly output: NodeJS.WritableStream;
  private readonly commandTimeoutMs: number | undefined;

  constructor({
    playwright = new PlaywrightController(),
    agentDevice = new AgentDeviceController(),
    input = process.stdin,
    output = process.stdout,
    commandTimeoutMs,
  }: RunnerServerOptions = {}) {
    this.playwright = playwright;
    this.agentDevice = agentDevice;
    this.input = input;
    this.output = output;
    this.commandTimeoutMs = commandTimeoutMs;
  }

  async handle(request: RunnerRequest): Promise<unknown> {
    if (request.command === 'describe') {
      return await describeRuntime();
    }
    if (request.command === 'close') {
      return await this.close();
    }
    if (request.domain === 'mobile') {
      return await this.agentDevice.handle(request);
    }
    return await this.playwright.handle(request);
  }

  async close(): Promise<{ closed: boolean }> {
    const results = await Promise.allSettled([
      this.agentDevice.close(),
      this.playwright.close(),
    ]);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    return { closed: true };
  }

  async execute(request: RunnerRequest): Promise<RunnerResponse> {
    try {
      const result = await this.handleWithTimeout(request);
      return { id: request.id ?? null, ok: true, result };
    } catch (error) {
      if (error instanceof RunnerTimeoutError) {
        await this.recoverAfterTimeout(request);
        return {
          id: request.id ?? null,
          ok: false,
          code: 'timeout',
          error: error.message,
        };
      }
      return {
        id: request.id ?? null,
        ok: false,
        code: error instanceof StepFailure ? 'step_failed' : 'browser',
        error: errorMessage(error),
      };
    }
  }

  async run(): Promise<void> {
    const lines = createInterface({ input: this.input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line.trim()) continue;
        let request: RunnerRequest | undefined;
        try {
          const parsed: unknown = JSON.parse(line);
          request = requireRunnerRequest(parsed);
          const result = await this.handleWithTimeout(request);
          this.write({
            id: request.id,
            ok: true,
            result,
          });
        } catch (error) {
          if (error instanceof RunnerTimeoutError && request) {
            const recovered = await this.recoverAfterTimeout(request);
            this.write({
              id: request.id ?? null,
              ok: false,
              code: 'timeout',
              error: error.message,
            });
            if (!recovered) break;
            continue;
          }
          this.write({
            id: request?.id ?? null,
            ok: false,
            code:
              error instanceof StepFailure
                ? 'step_failed'
                : 'browser',
            error: errorMessage(error),
          });
        }
      }
    } finally {
      await this.close();
    }
  }

  private async handleWithTimeout(request: RunnerRequest): Promise<unknown> {
    const timeoutMs = this.commandTimeoutMs ?? commandTimeout(request);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new RunnerTimeoutError(
              String(request.domain ?? 'browser'),
              request.command,
              timeoutMs,
            ),
          ),
        timeoutMs,
      );
    });
    try {
      return await Promise.race([this.handle(request), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async recoverAfterTimeout(request: RunnerRequest): Promise<boolean> {
    const controller =
      request.domain === 'mobile'
        ? this.agentDevice
        : this.playwright;
    if (!controller.recoverAfterTimeout) return true;
    try {
      await withTimeout(
        controller.recoverAfterTimeout(),
        RECOVERY_TIMEOUT_MS,
        `recover ${String(request.domain ?? 'browser')}`,
      );
      return true;
    } catch (error) {
      process.stderr.write(
        `agent-runner recovery failed: ${errorMessage(error)}\n`,
      );
      return false;
    }
  }

  write(response: RunnerResponse): void {
    this.output.write(`${JSON.stringify(response)}\n`);
  }
}

function commandTimeout(request: RunnerRequest): number {
  if (request.domain === 'mobile') {
    return (
      MOBILE_COMMAND_TIMEOUTS[request.command] ?? MOBILE_DEFAULT_TIMEOUT_MS
    );
  }
  return (
    BROWSER_COMMAND_TIMEOUTS[request.command] ?? BROWSER_DEFAULT_TIMEOUT_MS
  );
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} 超时（${timeoutMs}ms）`)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runRunnerServer(options?: RunnerServerOptions): Promise<void> {
  await new RunnerServer(options).run();
}

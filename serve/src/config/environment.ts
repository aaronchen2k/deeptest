import { config as loadDotenv } from 'dotenv';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { serveRoot } from '../version.ts';

export type ServeConfig = {
  host: string;
  port: number;
  corsOrigins: string[];
  dataDir: string;
  toolsDir: string;
  tempDir: string;
  cdnBaseUrl: string;
  manifestUrl: string;
  codexPath: string | null;
  chromePath: string | null;
};

export function loadEnvironmentFiles(
  environment = process.env.NODE_ENV ?? 'development',
): void {
  const values: Record<string, string> = {};
  loadDotenv({ path: resolve(serveRoot, '.env'), processEnv: values, quiet: true });
  loadDotenv({
    path: resolve(serveRoot, `.env.${environment}`),
    processEnv: values,
    override: true,
    quiet: true,
  });
  loadDotenv({
    path: resolve(serveRoot, '.env.local'),
    processEnv: values,
    override: true,
    quiet: true,
  });
  for (const [key, value] of Object.entries(values)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServeConfig {
  const dataDir = resolveConfiguredPath(
    optionalValue(env.SERVE_DATA_DIR) ?? '~/.deeptest',
  );
  const cdnBaseUrl = (
    optionalValue(env.SERVE_CDN_BASE_URL) ?? 'http://cdn.udocs.net'
  ).replace(/\/+$/, '');
  const manifestUrl =
    optionalValue(env.SERVE_TOOLS_MANIFEST_URL) ??
    `${cdnBaseUrl}/tools/manifest.json`;

  return {
    host: optionalValue(env.SERVE_SERVER_HOST) ?? '127.0.0.1',
    port: readPort(env.SERVE_SERVER_PORT, 9002),
    corsOrigins:
      env.SERVE_CORS_ORIGINS === undefined
        ? ['http://127.0.0.1:9000', 'http://localhost:9000']
        : env.SERVE_CORS_ORIGINS.split(',')
            .map((origin) => origin.trim())
            .filter(Boolean),
    dataDir,
    toolsDir: join(dataDir, 'tools'),
    tempDir: join(dataDir, 'tmp'),
    cdnBaseUrl,
    manifestUrl,
    codexPath: optionalValue(env.SERVE_CODEX_PATH),
    chromePath: optionalValue(env.SERVE_CHROME_PATH),
  };
}

function readPort(value: string | undefined, fallback: number): number {
  const port = Number(value ?? fallback);
  if (!Number.isInteger(port) || port <= 0 || port >= 65_536) {
    throw new Error('SERVE_SERVER_PORT must be an integer between 1 and 65535');
  }
  return port;
}

function optionalValue(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function resolveConfiguredPath(value: string): string {
  return isAbsolute(value) ? value : resolve(serveRoot, expandHomePath(value));
}

function expandHomePath(value: string): string {
  if (value === '~') return homedir();
  return value.startsWith('~/') ? join(homedir(), value.slice(2)) : value;
}

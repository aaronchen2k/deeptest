import { config } from 'dotenv';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

const platformRoot = resolve(__dirname, '../..');
const environment = process.env.NODE_ENV ?? 'development';

function loadEnvironmentFiles(): void {
  const values: Record<string, string> = {};
  config({ path: resolve(platformRoot, '.env'), processEnv: values, quiet: true });
  config({ path: resolve(platformRoot, `.env.${environment}`), processEnv: values, override: true, quiet: true });
  config({ path: resolve(platformRoot, '.env.local'), processEnv: values, override: true, quiet: true });
  for (const [key, value] of Object.entries(values)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvironmentFiles();

function readPort(value: string | undefined, fallback: number): number {
  const port = Number(value ?? fallback);
  if (!Number.isInteger(port) || port <= 0 || port >= 65_536) {
    throw new Error('PLATFORM_SERVER_PORT must be an integer between 1 and 65535');
  }
  return port;
}

function optionalValue(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function expandHomePath(value: string): string {
  if (value === '~') return homedir();
  return value.startsWith('~/') ? join(homedir(), value.slice(2)) : value;
}

function resolveConfiguredPath(value: string): string {
  const expanded = expandHomePath(value);
  return isAbsolute(expanded) ? expanded : resolve(platformRoot, expanded);
}

export const serverHost = optionalValue(process.env.PLATFORM_SERVER_HOST) ?? '127.0.0.1';
export const serverPort = readPort(process.env.PLATFORM_SERVER_PORT, 9001);

const rawCorsOrigins = process.env.PLATFORM_CORS_ORIGINS;
export const corsOrigins = rawCorsOrigins === undefined
  ? ['http://127.0.0.1:9000', 'http://localhost:9000']
  : rawCorsOrigins.split(',').map((origin) => origin.trim()).filter(Boolean);

const configuredDatabasePath = optionalValue(process.env.PLATFORM_DATABASE_PATH);
export const databasePath = configuredDatabasePath === ':memory:'
  ? configuredDatabasePath
  : resolveConfiguredPath(configuredDatabasePath ?? 'data/platform.sqlite');

const configuredJwtSecret = optionalValue(process.env.PLATFORM_JWT_SECRET);
if (environment === 'production' && !configuredJwtSecret) {
  throw new Error('PLATFORM_JWT_SECRET is required in production');
}
export const jwtSecret = configuredJwtSecret ?? 'local-development-only-platform-secret';
export const jwtExpiresIn = optionalValue(process.env.PLATFORM_JWT_EXPIRES_IN) ?? '8h';

const bootstrapUsername = optionalValue(process.env.PLATFORM_BOOTSTRAP_ADMIN_USERNAME);
const bootstrapEmail = optionalValue(process.env.PLATFORM_BOOTSTRAP_ADMIN_EMAIL);
const bootstrapPassword = optionalValue(process.env.PLATFORM_BOOTSTRAP_ADMIN_PASSWORD);
export const bootstrapAdmin = bootstrapUsername && bootstrapEmail && bootstrapPassword
  ? {
      username: bootstrapUsername,
      email: bootstrapEmail,
      password: bootstrapPassword,
      displayName: optionalValue(process.env.PLATFORM_BOOTSTRAP_ADMIN_DISPLAY_NAME) ?? 'Administrator',
    }
  : null;

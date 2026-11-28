#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'start') {
  console.error('Usage: node scripts/next.mjs <dev|start>');
  process.exit(1);
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const environment = mode === 'dev' ? 'development' : 'production';
const values = {};
config({ path: resolve(projectRoot, '.env'), processEnv: values, quiet: true });
config({ path: resolve(projectRoot, `.env.${environment}`), processEnv: values, override: true, quiet: true });
config({ path: resolve(projectRoot, '.env.local'), processEnv: values, override: true, quiet: true });
for (const [key, value] of Object.entries(values)) {
  if (process.env[key] === undefined) process.env[key] = value;
}

const port = Number(process.env.PORT ?? 9000);
if (!Number.isInteger(port) || port <= 0 || port >= 65_536) {
  console.error('PORT must be an integer between 1 and 65535');
  process.exit(1);
}

process.env.NODE_ENV = mode === 'dev' ? 'development' : 'production';
const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');
const child = spawn(process.execPath, [nextBin, mode, '-H', '127.0.0.1', '-p', String(port)], {
  cwd: projectRoot,
  env: process.env,
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}

child.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadPlaywright } from './lib/playwright-browser.ts';
import { loadAgentDeviceClientFactory } from './services/agent-device-service.ts';
import { serveVersion } from '../version.ts';

export const RUNNER_PROTOCOL_VERSION = 1;

export interface RunnerDescription {
  runnerVersion: string;
  protocolVersion: number;
  capabilities: {
    web: boolean;
    mobile: boolean;
  };
  dependencies: {
    playwrightCore: string;
    agentDevice: string;
  };
  node: {
    version: string;
    platform: string;
    arch: string;
    modules: string;
  };
}

interface PackageMetadata {
  name?: string;
  version?: string;
}

export async function describeRuntime(): Promise<RunnerDescription> {
  await loadPlaywright();
  await loadAgentDeviceClientFactory();
  return {
    runnerVersion: serveVersion,
    protocolVersion: RUNNER_PROTOCOL_VERSION,
    capabilities: {
      web: true,
      mobile: true,
    },
    dependencies: {
      playwrightCore: packageVersion('playwright-core'),
      agentDevice: packageVersion('agent-device'),
    },
    node: {
      version: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      modules: process.versions.modules ?? '',
    },
  };
}

function packageVersion(name: string): string {
  const configured = configuredPackageRoot(name);
  if (configured) {
    return requireVersion(readPackageMetadata(join(configured, 'package.json')), name);
  }
  const entry = fileURLToPath(import.meta.resolve(name));
  return requireVersion(
    readPackageMetadata(join(nearestPackageRoot(dirname(entry)), 'package.json')),
    name,
  );
}

function configuredPackageRoot(name: string): string | undefined {
  const key = name === 'playwright-core'
    ? 'DEEPTEST_LITE_PLAYWRIGHT_PACKAGE'
    : name === 'agent-device'
      ? 'DEEPTEST_LITE_AGENT_DEVICE_PACKAGE'
      : undefined;
  if (!key) return undefined;
  const value = process.env[key]?.trim();
  if (!value) return undefined;
  return existsSync(join(value, 'package.json')) ? value : nearestPackageRoot(value);
}

function nearestPackageRoot(start: string): string {
  let current = start;
  const root = parse(current).root;
  while (true) {
    if (existsSync(join(current, 'package.json'))) return current;
    if (current === root) return start;
    current = dirname(current);
  }
}

function readPackageMetadata(path: string): PackageMetadata {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as PackageMetadata;
  } catch {
    return {};
  }
}

function requireVersion(metadata: PackageMetadata, name: string): string {
  const version = metadata.version?.trim();
  if (!version) throw new Error(`无法读取 ${name} 版本`);
  return version;
}

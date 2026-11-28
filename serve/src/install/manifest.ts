import { compareVersions } from './version.ts';
import {
  chromePlatform,
  codexTarget,
  type TargetPlatform,
} from './targets.ts';

export type ToolPackage = {
  feature: string;
  version: string;
  target?: string;
  platform?: string;
  os?: string;
  arch?: string;
  url?: string;
  path?: string;
  sha256: string;
  size?: number;
  entry?: string;
  nodeRange?: string;
  protocolVersion?: number;
  playwrightCore?: string;
  agentDevice?: string;
};

export type ToolManifest = {
  schemaVersion?: number;
  generatedAt?: string;
  baseUrl?: string;
  packages: ToolPackage[];
};

export type LatestToolVersions = {
  codex: string | null;
  chrome: string | null;
};

type FetchLike = typeof fetch;

export class ToolManifestClient {
  readonly url: string;
  private readonly fetchImpl: FetchLike;

  constructor(url: string, fetchImpl: FetchLike = fetch) {
    this.url = url;
    this.fetchImpl = fetchImpl;
  }

  async load(timeoutMs = 30_000): Promise<ToolManifest> {
    const separator = this.url.includes('?') ? '&' : '?';
    const requestUrl = `${this.url}${separator}_deeptest_ts=${Date.now()}`;
    const response = await this.fetchImpl(requestUrl, {
      headers: { 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`读取工具清单失败：HTTP ${response.status}`);
    }
    const value: unknown = await response.json();
    if (
      value == null ||
      typeof value !== 'object' ||
      !Array.isArray((value as { packages?: unknown }).packages)
    ) {
      throw new Error('工具清单格式无效');
    }
    return value as ToolManifest;
  }

  async latestVersions(timeoutMs = 5_000): Promise<LatestToolVersions> {
    try {
      const manifest = await this.load(timeoutMs);
      return {
        codex: selectPackage(manifest, 'codex')?.version ?? null,
        chrome: selectPackage(manifest, 'chrome-for-testing')?.version ?? null,
      };
    } catch {
      return { codex: null, chrome: null };
    }
  }
}

export function selectPackage(
  manifest: ToolManifest,
  feature: 'codex' | 'chrome-for-testing',
  platform?: TargetPlatform,
): ToolPackage | null {
  const target =
    feature === 'codex'
      ? codexTarget(platform ?? currentPlatform())
      : chromePlatform(platform ?? currentPlatform());
  let selected: ToolPackage | null = null;
  for (const item of manifest.packages) {
    if (item.feature !== feature) continue;
    const matches =
      feature === 'codex'
        ? item.target === target
        : item.platform === target;
    if (!matches) continue;
    if (!selected || compareVersions(item.version, selected.version) > 0) {
      selected = item;
    }
  }
  return selected;
}

export function resolvePackageUrl(
  item: ToolPackage,
  manifestUrl: string,
): string {
  const base = manifestUrl.replace(/\/manifest\.json(?:\?.*)?$/, '');
  if (item.path?.trim()) {
    const relative = item.path
      .trim()
      .replace(/^\/+/, '')
      .replace(/^tools\//, '');
    return `${base.replace(/\/+$/, '')}/${relative}`;
  }
  if (item.url?.trim()) return item.url;
  throw new Error(`工具 ${item.feature} ${item.version} 缺少下载地址`);
}

function currentPlatform(): TargetPlatform {
  return {
    os:
      process.platform === 'darwin'
        ? 'macos'
        : process.platform === 'win32'
          ? 'windows'
          : 'linux',
    arch:
      process.arch === 'arm64' || process.arch === 'aarch64'
        ? 'aarch64'
        : 'x86_64',
  };
}

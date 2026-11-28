export type TargetPlatform = {
  os: 'macos' | 'linux' | 'windows';
  arch: 'aarch64' | 'x86_64';
};

export function currentTargetPlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): TargetPlatform {
  return {
    os:
      platform === 'darwin'
        ? 'macos'
        : platform === 'win32'
          ? 'windows'
          : 'linux',
    arch: normalizeArch(arch),
  };
}

export function normalizeArch(arch: string): 'aarch64' | 'x86_64' {
  if (arch === 'arm64' || arch === 'aarch64') return 'aarch64';
  return 'x86_64';
}

export function codexTarget(platform: TargetPlatform): string {
  const targets: Record<string, string> = {
    'macos:aarch64': 'aarch64-apple-darwin',
    'macos:x86_64': 'x86_64-apple-darwin',
    'linux:aarch64': 'aarch64-unknown-linux-musl',
    'linux:x86_64': 'x86_64-unknown-linux-musl',
    'windows:x86_64': 'x86_64-pc-windows-msvc',
  };
  const target = targets[`${platform.os}:${platform.arch}`];
  if (!target) {
    throw new Error(
      `当前平台 ${platform.os} ${platform.arch} 暂不支持自动安装 Codex`,
    );
  }
  return target;
}

export function chromePlatform(platform: TargetPlatform): string {
  const targets: Record<string, string> = {
    'linux:aarch64': 'linux-arm64',
    'linux:x86_64': 'linux64',
    'macos:aarch64': 'mac-arm64',
    'macos:x86_64': 'mac-x64',
    'windows:x86_64': 'win64',
  };
  const target = targets[`${platform.os}:${platform.arch}`];
  if (!target) {
    throw new Error(
      `当前平台 ${platform.os} ${platform.arch} 暂不支持自动安装浏览器`,
    );
  }
  return target;
}

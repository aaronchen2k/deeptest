export function parseVersion(value: string): number[] | null {
  const parts = value
    .split('.')
    .map((part) => {
      const digits = part.match(/^\d+/)?.[0];
      return digits === undefined ? null : Number(digits);
    });
  return parts.every((part) => part !== null) ? (parts as number[]) : null;
}

export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return left.localeCompare(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function versionIsNewer(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

export function versionFromText(value: string): string | null {
  const match = value.match(/\d+(?:\.\d+)+/);
  return match?.[0] ?? null;
}

export function safeComponent(value: string): string | null {
  if (
    !value ||
    value === '.' ||
    value === '..' ||
    !/^[A-Za-z0-9._-]+$/.test(value)
  ) {
    return null;
  }
  return value;
}

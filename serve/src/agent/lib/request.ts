export type RunnerRequest = {
  command: string;
  id?: unknown;
  domain?: unknown;
  [key: string]: unknown;
};

export function requireRunnerRequest(value: unknown): RunnerRequest {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Agent runner 请求必须是对象');
  }
  const request = value as Record<string, unknown>;
  if (typeof request.command !== 'string' || !request.command.trim()) {
    throw new Error('Agent runner 请求缺少 command');
  }
  return request as RunnerRequest;
}

export function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${field} 必须是非空字符串`);
  }
  return value;
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

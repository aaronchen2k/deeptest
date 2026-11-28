export type DependencyKey =
  | 'codex'
  | 'agent-runner'
  | 'chrome'
  | 'android'
  | 'ios'
  | 'harmony';

export type InstallableToolKey = 'codex' | 'chrome';

export type DependencyStatus = {
  key: DependencyKey;
  name: string;
  required: boolean;
  available: boolean;
  outdated: boolean;
  installRecommended: boolean;
  unsupported: boolean;
  detail: string;
  version: string | null;
  path: string | null;
  remediation: string | null;
};

export type Readiness = {
  ready: boolean;
  modelConfigured: boolean;
  dependencies: DependencyStatus[];
};

export type InstallPhase =
  | 'downloading'
  | 'extracting'
  | 'installing'
  | 'done'
  | 'failed';

export type InstallProgress = {
  key: string;
  phase: InstallPhase;
  downloaded: number;
  total: number;
  percent: number;
};

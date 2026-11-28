import type { InstallPhase, InstallProgress } from '../contracts.ts';

const DOWNLOAD_PERCENT = 85;

export class InstallProgressStore {
  private readonly entries = new Map<string, InstallProgress>();

  get(key: string): InstallProgress | null {
    return this.entries.get(key) ?? null;
  }

  set(progress: InstallProgress): void {
    this.entries.set(progress.key, progress);
  }

  phase(key: string, phase: InstallPhase, percent: number): void {
    const current = this.get(key);
    this.set({
      key,
      phase,
      downloaded: current?.downloaded ?? 0,
      total: current?.total ?? 0,
      percent,
    });
  }

  downloading(key: string, downloaded: number, total: number): void {
    const percent =
      total === 0
        ? 0
        : Math.min(
            Math.floor((downloaded * DOWNLOAD_PERCENT) / total),
            DOWNLOAD_PERCENT,
          );
    this.set({
      key,
      phase: 'downloading',
      downloaded,
      total,
      percent,
    });
  }
}

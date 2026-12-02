import type { SyncProgress, SyncTargetType } from '@amber-x/shared';
export interface SyncLockState {
    runId: string;
    target: SyncTargetType;
    startedAt: number;
    progress?: SyncProgress;
}
let current: SyncLockState | null = null;
export function acquireSyncLock(state: SyncLockState): boolean {
    if (current)
        return false;
    current = state;
    return true;
}
export function updateSyncLockProgress(runId: string, progress: SyncProgress): void {
    if (!current || current.runId !== runId)
        return;
    current.progress = progress;
}
export function releaseSyncLock(runId: string): void {
    if (current && current.runId === runId)
        current = null;
}
export function getSyncLock(): SyncLockState | null {
    return current;
}

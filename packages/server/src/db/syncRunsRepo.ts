import { randomUUID } from 'node:crypto';
import type { SyncRunRecord, SyncStatus, SyncTargetType } from '@amber-x/shared';
import { getDb } from './index.js';
import { ensureArray, safeParseJson, safeStringify } from '../lib/json.js';
interface SyncRunRow {
    id: string;
    target: string;
    status: string;
    started_at: number;
    finished_at: number | null;
    duration_ms: number | null;
    upserted_count: number;
    downloaded_media_count: number;
    warnings_json: string;
    errors_json: string;
}
function rowToRecord(row: SyncRunRow): SyncRunRecord {
    const record: SyncRunRecord = {
        id: row.id,
        target: row.target as SyncTargetType,
        status: row.status as SyncStatus,
        startedAt: row.started_at,
        upsertedCount: row.upserted_count,
        downloadedMediaCount: row.downloaded_media_count,
        warnings: ensureArray<string>(safeParseJson<unknown>(row.warnings_json, [])),
        errors: ensureArray<string>(safeParseJson<unknown>(row.errors_json, [])),
    };
    if (row.finished_at !== null)
        record.finishedAt = row.finished_at;
    if (row.duration_ms !== null)
        record.durationMs = row.duration_ms;
    return record;
}
export function createSyncRun(target: SyncTargetType, startedAt: number): SyncRunRecord {
    const db = getDb();
    const id = randomUUID();
    db.prepare(`INSERT INTO sync_runs (id, target, status, started_at) VALUES (?, ?, 'running', ?)`).run(id, target, startedAt);
    return {
        id,
        target,
        status: 'running',
        startedAt,
        upsertedCount: 0,
        downloadedMediaCount: 0,
        warnings: [],
        errors: [],
    };
}
export interface FinishSyncRunPatch {
    status: SyncStatus;
    finishedAt: number;
    durationMs: number;
    upsertedCount: number;
    downloadedMediaCount: number;
    warnings: string[];
    errors: string[];
}
export function finishSyncRun(id: string, patch: FinishSyncRunPatch): void {
    const db = getDb();
    db.prepare(`UPDATE sync_runs
        SET status = ?, finished_at = ?, duration_ms = ?, upserted_count = ?,
            downloaded_media_count = ?, warnings_json = ?, errors_json = ?
      WHERE id = ?`).run(patch.status, patch.finishedAt, patch.durationMs, patch.upsertedCount, patch.downloadedMediaCount, safeStringify(patch.warnings), safeStringify(patch.errors), id);
}
export function listSyncRuns(limit: number): SyncRunRecord[] {
    const db = getDb();
    const rows = db
        .prepare(`SELECT id, target, status, started_at, finished_at, duration_ms, upserted_count,
              downloaded_media_count, warnings_json, errors_json
         FROM sync_runs
        ORDER BY started_at DESC
        LIMIT ?`)
        .all(limit) as unknown as SyncRunRow[];
    return rows.map(rowToRecord);
}
export function failStaleRuns(at: number): number {
    const db = getDb();
    const info = db
        .prepare(`UPDATE sync_runs
          SET status = 'failed',
              finished_at = ?,
              duration_ms = ? - started_at,
              errors_json = ?
        WHERE status = 'running'`)
        .run(at, at, JSON.stringify(['服务重启，任务已中断']));
    return Number(info.changes ?? 0);
}
export function getLatestFinishedRun(): SyncRunRecord | undefined {
    const db = getDb();
    const row = db
        .prepare(`SELECT id, target, status, started_at, finished_at, duration_ms, upserted_count,
              downloaded_media_count, warnings_json, errors_json
         FROM sync_runs
        WHERE status <> 'running'
        ORDER BY started_at DESC
        LIMIT 1`)
        .get() as unknown as SyncRunRow | undefined;
    return row ? rowToRecord(row) : undefined;
}

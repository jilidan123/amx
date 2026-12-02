import type { DeletedTweetEntry } from '@amber-x/shared';
import { getDb } from './index.js';
export function addTombstone(id: string, deletedAt: number): void {
    getDb()
        .prepare(`INSERT INTO deleted_tweets (id, deleted_at) VALUES (?, ?)
       ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at`)
        .run(id, deletedAt);
}
export function removeTombstone(id: string): boolean {
    const result = getDb().prepare('DELETE FROM deleted_tweets WHERE id = ?').run(id);
    return Number(result.changes ?? 0) > 0;
}
export function isTombstoned(id: string): boolean {
    const row = getDb().prepare('SELECT 1 AS hit FROM deleted_tweets WHERE id = ?').get(id);
    return row !== undefined;
}
export function listTombstoneIds(): Set<string> {
    const rows = getDb().prepare('SELECT id FROM deleted_tweets').all() as unknown as Array<{
        id: string;
    }>;
    return new Set(rows.map((row) => row.id));
}
export function listTombstones(limit = 200, offset = 0): DeletedTweetEntry[] {
    const rows = getDb()
        .prepare('SELECT id, deleted_at FROM deleted_tweets ORDER BY deleted_at DESC LIMIT ? OFFSET ?')
        .all(limit, offset) as unknown as Array<{
        id: string;
        deleted_at: number;
    }>;
    return rows.map((row) => ({ id: row.id, deletedAt: row.deleted_at }));
}
export function countTombstones(): number {
    const row = getDb().prepare('SELECT COUNT(*) AS total FROM deleted_tweets').get() as unknown as {
        total: number;
    } | undefined;
    return Number(row?.total ?? 0);
}
export function clearTombstones(): number {
    const result = getDb().prepare('DELETE FROM deleted_tweets').run();
    return Number(result.changes ?? 0);
}

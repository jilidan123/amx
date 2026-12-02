import { getDb } from './index.js';
export function getAllSettings(): Record<string, string> {
    const rows = getDb().prepare('SELECT key, value FROM settings').all() as unknown as Array<{
        key: string;
        value: string;
    }>;
    const result: Record<string, string> = {};
    for (const row of rows)
        result[row.key] = row.value;
    return result;
}
export function getSetting(key: string): string | null {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as unknown as {
        value: string;
    } | undefined;
    return row?.value ?? null;
}
export function setSetting(key: string, value: string, updatedAt = Date.now()): void {
    getDb()
        .prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
        .run(key, value, updatedAt);
}
export function setSettings(entries: Record<string, string>, updatedAt = Date.now()): void {
    for (const [key, value] of Object.entries(entries))
        setSetting(key, value, updatedAt);
}
export function deleteSettings(keys: readonly string[]): number {
    if (keys.length === 0)
        return 0;
    const statement = getDb().prepare('DELETE FROM settings WHERE key = ?');
    let removed = 0;
    for (const key of keys) {
        const result = statement.run(key);
        removed += Number(result.changes ?? 0);
    }
    return removed;
}

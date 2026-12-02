import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
const moduleDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(moduleDir, '../../..');
try {
    loadEnvFile(resolve(repoRoot, '.env'));
}
catch {
}
function envString(name: string, fallback: string): string {
    const value = process.env[name];
    return value === undefined || value === '' ? fallback : value;
}
function envNumber(name: string, fallback: number): number {
    const raw = process.env[name];
    if (!raw)
        return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
}
function envClamped(name: string, fallback: number, min: number, max: number): number {
    const value = envNumber(name, fallback);
    return Math.min(max, Math.max(min, value));
}
function resolvePath(value: string): string {
    return isAbsolute(value) ? value : resolve(repoRoot, value);
}
function firstExisting(candidates: string[]): string {
    for (const candidate of candidates) {
        if (existsSync(candidate))
            return candidate;
    }
    return candidates[0] as string;
}
function resolveGalleryDlBinary(explicit: string): string {
    if (explicit.length > 0) {
        return explicit.includes('/') || explicit.includes('\\') ? resolvePath(explicit) : explicit;
    }
    const portable = resolve(repoRoot, '.tools/python/Scripts/gallery-dl.exe');
    return existsSync(portable) ? portable : 'gallery-dl';
}
export const config = {
    repoRoot,
    host: envString('HOST', '0.0.0.0'),
    port: envNumber('PORT', 3000),
    logLevel: envString('LOG_LEVEL', 'info'),
    sqlitePath: resolvePath(envString('SQLITE_PATH', './data/amber-x.sqlite')),
    storagePath: resolvePath(envString('STORAGE_PATH', './storage')),
    galleryDlConfig: resolvePath(envString('GALLERY_DL_CONFIG', './config/gallery-dl.conf')),
    galleryDlBinary: resolveGalleryDlBinary(envString('GALLERY_DL_BIN', '')),
    cookiesPath: resolvePath(envString('COOKIES_PATH', './config/cookies.txt')),
    galleryDlArchive: resolvePath(envString('GALLERY_DL_ARCHIVE', './data/gallery-dl-archive.sqlite3')),
    xUsername: envString('X_USERNAME', ''),
    galleryDl: {
        retries: envClamped('GALLERY_DL_RETRIES', 4, 0, 20),
        httpTimeout: envClamped('GALLERY_DL_HTTP_TIMEOUT', 45, 5, 300),
        sleepRequest: envString('GALLERY_DL_SLEEP_REQUEST', '3.0-7.0'),
        sleepItem: envString('GALLERY_DL_SLEEP', '1.0-2.5'),
        abortAfterSkips: envClamped('GALLERY_DL_ABORT_SKIPS', 50, 0, 10000),
        maxItems: envClamped('GALLERY_DL_MAX_ITEMS', 0, 0, 100000),
        batchSize: envClamped('GALLERY_DL_BATCH_SIZE', 20, 1, 500),
        abortOnRateLimit: envString('GALLERY_DL_ABORT_ON_RATE_LIMIT', 'true') !== 'false',
    },
    targetDelay: {
        minMs: envClamped('SYNC_TARGET_DELAY_MIN_MS', 8000, 0, 600000),
        maxMs: envClamped('SYNC_TARGET_DELAY_MAX_MS', 20000, 0, 600000),
    },
    syncTimeoutMs: envNumber('SYNC_TIMEOUT_MS', 30 * 60 * 1000),
    webDistPath: firstExisting([
        resolvePath(envString('WEB_DIST_PATH', '../web/dist')),
        resolve(repoRoot, 'packages/web/dist'),
        resolve(moduleDir, '../../web/dist'),
    ]),
    syncHistoryLimit: envNumber('SYNC_HISTORY_LIMIT', 10),
    backup: {
        dir: resolvePath(envString('BACKUP_DIR', './data/backups')),
        tmpDir: resolvePath(envString('BACKUP_TMP_DIR', './data/.backup-tmp')),
        maxBytes: envClamped('BACKUP_MAX_BYTES', 20 * 1024 * 1024 * 1024, 1024 * 1024, 200 * 1024 * 1024 * 1024),
        keepSnapshots: envClamped('BACKUP_KEEP_SNAPSHOTS', 2, 1, 50),
    },
} as const;
export type AppConfig = typeof config;

import { chmodSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { BackupEntry, BackupImportResult, BackupManifest, BackupStatusResponse, } from '@amber-x/shared';
import { config } from '../config.js';
import { closeDb, getDb } from '../db/index.js';
import { createLogger } from '../lib/logger.js';
import { getSyncLock } from '../sync/lock.js';
import { recoverInterruptedRuns } from '../sync/service.js';
import { assertSafeEntries, createArchive, extractArchive, listArchive, measureDir, TarError, tarAvailable } from './tar.js';
const log = createLogger('backup');
const MANIFEST_NAME = 'manifest.json';
const FORMAT_VERSION = 1;
export class BackupError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
        super(message);
        this.name = 'BackupError';
        this.code = code;
    }
}
function stamp(now = new Date()): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return [
        now.getFullYear(),
        pad(now.getMonth() + 1),
        pad(now.getDate()),
        '-',
        pad(now.getHours()),
        pad(now.getMinutes()),
        pad(now.getSeconds()),
    ].join('');
}
function sqlLiteral(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}
function ensureDir(path: string): void {
    mkdirSync(path, { recursive: true });
}
function removeDir(path: string): void {
    try {
        rmSync(path, { recursive: true, force: true });
    }
    catch (error) {
        log.warn(`清理临时目录失败: ${path} (${(error as Error).message})`);
    }
}
function moveDir(from: string, to: string): void {
    ensureDir(dirname(to));
    try {
        renameSync(from, to);
        return;
    }
    catch {
        cpSync(from, to, { recursive: true });
        rmSync(from, { recursive: true, force: true });
    }
}
function moveFile(from: string, to: string): void {
    ensureDir(dirname(to));
    try {
        renameSync(from, to);
    }
    catch {
        copyFileSync(from, to);
        rmSync(from, { force: true });
    }
}
function linkTree(from: string, to: string): void {
    ensureDir(to);
    for (const entry of readdirSync(from, { withFileTypes: true })) {
        const src = join(from, entry.name);
        const dest = join(to, entry.name);
        if (entry.isDirectory()) {
            linkTree(src, dest);
            continue;
        }
        try {
            linkSync(src, dest);
        }
        catch {
            copyFileSync(src, dest);
        }
    }
}
function countTweets(): number {
    try {
        const row = getDb().prepare('SELECT COUNT(*) AS total FROM tweets').get() as {
            total: number;
        } | undefined;
        return Number(row?.total ?? 0);
    }
    catch {
        return 0;
    }
}
function dirBytes(path: string): number {
    try {
        return statSync(path).size;
    }
    catch {
        return 0;
    }
}
function listSnapshots(): BackupEntry[] {
    if (!existsSync(config.backup.dir))
        return [];
    const entries: BackupEntry[] = [];
    for (const entry of readdirSync(config.backup.dir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.startsWith('pre-import-'))
            continue;
        const full = join(config.backup.dir, entry.name);
        const measured = measureDir(full);
        entries.push({
            name: entry.name,
            bytes: measured.bytes,
            files: measured.files,
            createdAt: Math.round(statSync(full).mtimeMs),
        });
    }
    return entries.sort((a, b) => b.createdAt - a.createdAt);
}
function pruneSnapshots(): string[] {
    const removed: string[] = [];
    const snapshots = listSnapshots();
    for (const snapshot of snapshots.slice(config.backup.keepSnapshots)) {
        try {
            rmSync(join(config.backup.dir, snapshot.name), { recursive: true, force: true });
            removed.push(snapshot.name);
        }
        catch (error) {
            log.warn(`删除旧快照失败: ${snapshot.name} (${(error as Error).message})`);
        }
    }
    if (removed.length > 0)
        log.info(`已清理旧快照: ${removed.join(', ')}`);
    return removed;
}
function assertIdle(): void {
    const lock = getSyncLock();
    if (lock) {
        throw new BackupError('SYNC_RUNNING', '同步任务正在运行，先等它结束再备份，避免拿到写了一半的数据');
    }
}
export interface ExportResult {
    archivePath: string;
    fileName: string;
    bytes: number;
    manifest: BackupManifest;
}
export async function exportBackup(includeCookies: boolean): Promise<ExportResult> {
    assertIdle();
    if (!tarAvailable()) {
        throw new BackupError('TAR_MISSING', '系统缺少 tar 命令，无法打包备份');
    }
    const moment = new Date();
    const token = stamp(moment);
    const staging = join(config.backup.tmpDir, `export-${token}`);
    ensureDir(config.backup.dir);
    ensureDir(staging);
    const fileName = `amber-x-backup-${token}.tar.gz`;
    const archivePath = join(config.backup.dir, fileName);
    try {
        const dataDir = join(staging, 'data');
        ensureDir(dataDir);
        const snapshotDb = join(dataDir, 'amber-x.sqlite');
        const tweets = countTweets();
        getDb().exec(`VACUUM INTO ${sqlLiteral(snapshotDb)}`);
        if (existsSync(config.galleryDlArchive)) {
            copyFileSync(config.galleryDlArchive, join(dataDir, basename(config.galleryDlArchive)));
        }
        const storageStats = existsSync(config.storagePath)
            ? measureDir(config.storagePath)
            : { bytes: 0, files: 0 };
        if (existsSync(config.storagePath)) {
            linkTree(config.storagePath, join(staging, 'storage'));
        }
        const configDir = join(staging, 'config');
        ensureDir(configDir);
        if (existsSync(config.galleryDlConfig)) {
            copyFileSync(config.galleryDlConfig, join(configDir, 'gallery-dl.conf'));
        }
        const cookiesIncluded = includeCookies && existsSync(config.cookiesPath);
        if (cookiesIncluded) {
            copyFileSync(config.cookiesPath, join(configDir, 'cookies.txt'));
        }
        const manifest: BackupManifest = {
            app: 'amber-x',
            formatVersion: FORMAT_VERSION,
            exportedAt: moment.toISOString(),
            tweets,
            storageBytes: storageStats.bytes,
            storageFiles: storageStats.files,
            archiveBytes: dirBytes(config.galleryDlArchive),
            includesCookies: cookiesIncluded,
        };
        writeFileSync(join(staging, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
        await createArchive(archivePath, staging);
        const bytes = dirBytes(archivePath);
        log.info(`导出完成: ${fileName} (${(bytes / 1024 / 1024).toFixed(1)} MB, ${tweets} 条推文)`);
        return { archivePath, fileName, bytes, manifest };
    }
    finally {
        removeDir(staging);
    }
}
function readManifest(workDir: string): BackupManifest {
    const manifestPath = join(workDir, MANIFEST_NAME);
    if (!existsSync(manifestPath)) {
        throw new BackupError('INVALID_BACKUP', '备份包缺少 manifest.json，无法确认来源');
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
    }
    catch {
        throw new BackupError('INVALID_BACKUP', 'manifest.json 不是合法 JSON');
    }
    const record = parsed as Partial<BackupManifest> | null;
    if (!record || record.app !== 'amber-x') {
        throw new BackupError('INVALID_BACKUP', '这不是 amber-x 的备份包');
    }
    if (Number(record.formatVersion) > FORMAT_VERSION) {
        throw new BackupError('INVALID_BACKUP', `备份格式版本 ${record.formatVersion} 高于当前支持的 ${FORMAT_VERSION}，请升级服务后再导入`);
    }
    return {
        app: 'amber-x',
        formatVersion: Number(record.formatVersion ?? FORMAT_VERSION),
        exportedAt: String(record.exportedAt ?? ''),
        tweets: Number(record.tweets ?? 0),
        storageBytes: Number(record.storageBytes ?? 0),
        storageFiles: Number(record.storageFiles ?? 0),
        archiveBytes: Number(record.archiveBytes ?? 0),
        includesCookies: Boolean(record.includesCookies),
    };
}
export interface ImportOptions {
    restoreCookies: boolean;
}
export async function importBackup(uploadPath: string, options: ImportOptions): Promise<BackupImportResult> {
    assertIdle();
    const token = stamp();
    const workDir = join(config.backup.tmpDir, `import-${token}`);
    ensureDir(workDir);
    const warnings: string[] = [];
    let reopened = false;
    try {
        let entries: string[];
        try {
            entries = await listArchive(uploadPath, workDir);
        }
        catch (error) {
            throw new BackupError('INVALID_BACKUP', (error as Error).message);
        }
        if (entries.length === 0) {
            throw new BackupError('INVALID_BACKUP', '备份包是空的');
        }
        try {
            assertSafeEntries(entries);
        }
        catch (error) {
            throw new BackupError('INVALID_BACKUP', (error as Error).message);
        }
        try {
            await extractArchive(uploadPath, workDir);
        }
        catch (error) {
            if (error instanceof TarError)
                throw new BackupError('INVALID_BACKUP', error.message);
            throw error;
        }
        const manifest = readManifest(workDir);
        const importedDb = join(workDir, 'data', 'amber-x.sqlite');
        if (!existsSync(importedDb)) {
            throw new BackupError('INVALID_BACKUP', '备份包缺少 data/amber-x.sqlite');
        }
        const snapshotDir = join(config.backup.dir, `pre-import-${token}`);
        ensureDir(snapshotDir);
        closeDb();
        if (existsSync(config.sqlitePath))
            moveFile(config.sqlitePath, join(snapshotDir, 'amber-x.sqlite'));
        for (const suffix of ['-wal', '-shm']) {
            const extra = `${config.sqlitePath}${suffix}`;
            if (existsSync(extra))
                moveFile(extra, join(snapshotDir, `amber-x.sqlite${suffix}`));
        }
        if (existsSync(config.galleryDlArchive)) {
            moveFile(config.galleryDlArchive, join(snapshotDir, 'gallery-dl-archive.sqlite3'));
        }
        if (existsSync(config.storagePath))
            moveDir(config.storagePath, join(snapshotDir, 'storage'));
        ensureDir(dirname(config.sqlitePath));
        copyFileSync(importedDb, config.sqlitePath);
        const importedArchive = join(workDir, 'data', 'gallery-dl-archive.sqlite3');
        if (existsSync(importedArchive)) {
            ensureDir(dirname(config.galleryDlArchive));
            copyFileSync(importedArchive, config.galleryDlArchive);
        }
        else {
            warnings.push('备份包不含 gallery-dl 下载归档，下次同步可能重复下载已有媒体');
        }
        const importedStorage = join(workDir, 'storage');
        if (existsSync(importedStorage)) {
            moveDir(importedStorage, config.storagePath);
        }
        else {
            ensureDir(config.storagePath);
            warnings.push('备份包不含 storage 目录，媒体需要重新同步');
        }
        const importedCookies = join(workDir, 'config', 'cookies.txt');
        let restoredCookies = false;
        if (options.restoreCookies && existsSync(importedCookies)) {
            ensureDir(dirname(config.cookiesPath));
            copyFileSync(importedCookies, config.cookiesPath);
            try {
                chmodSync(config.cookiesPath, 0o600);
            }
            catch {
            }
            restoredCookies = true;
        }
        else if (!options.restoreCookies && manifest.includesCookies) {
            warnings.push('备份包含 Cookie，本次未勾选恢复（可单独在账号设置里上传）');
        }
        getDb();
        reopened = true;
        try {
            recoverInterruptedRuns();
        }
        catch (error) {
            warnings.push(`清理中断的同步记录失败：${(error as Error).message}`);
        }
        const tweets = countTweets();
        const storageStats = measureDir(config.storagePath);
        pruneSnapshots();
        log.info(`导入完成: ${tweets} 条推文 / ${storageStats.files} 个媒体文件 / 快照 ${basename(snapshotDir)}`);
        return {
            ok: true,
            tweets,
            storageBytes: storageStats.bytes,
            storageFiles: storageStats.files,
            restoredCookies,
            snapshotPath: snapshotDir,
            exportedAt: manifest.exportedAt,
            warnings,
        };
    }
    finally {
        if (!reopened) {
            try {
                getDb();
            }
            catch (error) {
                log.error(`重新打开数据库失败: ${(error as Error).message}`);
            }
        }
        removeDir(workDir);
    }
}
export function readBackupStatus(): BackupStatusResponse {
    const storageStats = existsSync(config.storagePath)
        ? measureDir(config.storagePath)
        : { bytes: 0, files: 0 };
    return {
        tarAvailable: tarAvailable(),
        syncRunning: getSyncLock() !== null,
        backupDir: config.backup.dir,
        current: {
            tweets: countTweets(),
            storageBytes: storageStats.bytes,
            storageFiles: storageStats.files,
            dbBytes: dirBytes(config.sqlitePath) +
                dirBytes(`${config.sqlitePath}-wal`) +
                dirBytes(`${config.sqlitePath}-shm`),
            archivePresent: existsSync(config.galleryDlArchive),
            cookiesPresent: existsSync(config.cookiesPath),
        },
        snapshots: listSnapshots(),
    };
}
export function deleteSnapshot(name: string): void {
    if (!/^pre-import-[\w-]+$/.test(name)) {
        throw new BackupError('INVALID_NAME', '快照名称不合法');
    }
    const target = join(config.backup.dir, name);
    if (!existsSync(target)) {
        throw new BackupError('NOT_FOUND', '快照不存在');
    }
    rmSync(target, { recursive: true, force: true });
}

import { readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createLogger } from '../lib/logger.js';
import { walk } from './ingest.js';
const log = createLogger('prune');
export interface PurgeResult {
    removedMetadataFiles: number;
    removedMediaFiles: number;
    removedDirs: number;
}
function tweetFilePattern(id: string): RegExp {
    return new RegExp(`^${id}[_-].*`);
}
export function collectTweetFiles(storageRoot: string, id: string): {
    metadataFiles: string[];
    mediaFiles: string[];
} {
    const { metadataFiles, mediaFiles } = walk(storageRoot);
    const pattern = tweetFilePattern(id);
    const belongs = (file: string): boolean => {
        const name = basename(file);
        return pattern.test(name) || name === `${id}.json` || name === `${id}.mp4`;
    };
    return {
        metadataFiles: metadataFiles.filter(belongs),
        mediaFiles: mediaFiles.filter(belongs),
    };
}
function unlinkQuietly(file: string): boolean {
    try {
        unlinkSync(file);
        return true;
    }
    catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
            log.warn(`删除文件失败: ${file} (${(error as Error).message})`);
        }
        return false;
    }
}
function pruneEmptyDirs(storageRoot: string, startDir: string): number {
    const root = resolve(storageRoot);
    let removed = 0;
    let current = resolve(startDir);
    while (current !== root && current.startsWith(root)) {
        try {
            if (readdirSync(current).length > 0)
                break;
            rmdirSync(current);
            removed += 1;
        }
        catch {
            break;
        }
        const parent = dirname(current);
        if (parent === current)
            break;
        current = parent;
    }
    return removed;
}
export function purgeTweetFiles(storageRoot: string, id: string): PurgeResult {
    const { metadataFiles, mediaFiles } = collectTweetFiles(storageRoot, id);
    let removedMetadataFiles = 0;
    let removedMediaFiles = 0;
    const touchedDirs = new Set<string>();
    for (const file of metadataFiles) {
        if (unlinkQuietly(file)) {
            removedMetadataFiles += 1;
            touchedDirs.add(dirname(file));
        }
    }
    for (const file of mediaFiles) {
        if (unlinkQuietly(file)) {
            removedMediaFiles += 1;
            touchedDirs.add(dirname(file));
        }
    }
    let removedDirs = 0;
    for (const dir of touchedDirs)
        removedDirs += pruneEmptyDirs(storageRoot, dir);
    log.info(`清理推文 ${id}: 元数据 ${removedMetadataFiles} / 媒体 ${removedMediaFiles} / 空目录 ${removedDirs}`);
    return { removedMetadataFiles, removedMediaFiles, removedDirs };
}

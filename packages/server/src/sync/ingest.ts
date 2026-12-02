import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { MediaItem, TweetDocument } from '@amber-x/shared';
import { detectMediaType, isMetadataFile, probeImageSize } from '../lib/media.js';
import { toMediaUrl, toStorageRelative } from '../lib/paths.js';
import { upsertTweets } from '../db/tweetsRepo.js';
import { listTombstoneIds } from '../db/deletedRepo.js';
import { createLogger } from '../lib/logger.js';
const log = createLogger('ingest');
const MAX_WALK_DEPTH = 8;
const MAX_WARNINGS = 50;
export interface IngestResult {
    upsertedCount: number;
    scannedMetadataFiles: number;
    newMediaFiles: number;
    skippedDeletedCount: number;
    warnings: string[];
    errors: string[];
}
export interface WalkResult {
    metadataFiles: string[];
    mediaFiles: string[];
}
export function walk(root: string, modifiedSince?: number): WalkResult {
    const metadataFiles: string[] = [];
    const mediaFiles: string[] = [];
    const visit = (dir: string, depth: number): void => {
        if (depth > MAX_WALK_DEPTH)
            return;
        let entries: import('node:fs').Dirent[];
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        }
        catch (error) {
            log.warn(`目录不可读，跳过: ${dir}`, (error as Error).message);
            return;
        }
        for (const entry of entries) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                visit(full, depth + 1);
                continue;
            }
            if (!entry.isFile())
                continue;
            if (isMetadataFile(full)) {
                if (typeof modifiedSince === 'number') {
                    try {
                        if (statSync(full).mtimeMs < modifiedSince)
                            continue;
                    }
                    catch {
                        continue;
                    }
                }
                metadataFiles.push(full);
            }
            else if (detectMediaType(full)) {
                mediaFiles.push(full);
            }
        }
    };
    visit(root, 0);
    return { metadataFiles, mediaFiles };
}
function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}
const BIG_INT_LITERAL = /(:\s*)(\d{16,})(?=\s*[,}\]])/g;
export function parseMetadataJson(text: string): unknown {
    return JSON.parse(text.replace(BIG_INT_LITERAL, '$1"$2"'));
}
function pickString(record: Record<string, unknown>, keys: string[]): string | undefined {
    for (const key of keys) {
        const value = record[key];
        if (typeof value === 'string' && value.trim().length > 0)
            return value.trim();
        if (typeof value === 'number' && Number.isFinite(value))
            return String(value);
    }
    return undefined;
}
function pickNumber(record: Record<string, unknown>, keys: string[]): number | undefined {
    for (const key of keys) {
        const value = record[key];
        if (typeof value === 'number' && Number.isFinite(value))
            return value;
        if (typeof value === 'string' && value.trim() !== '') {
            const parsed = Number(value);
            if (Number.isFinite(parsed))
                return parsed;
        }
    }
    return undefined;
}
export function toTimestamp(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
    }
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length === 0)
            return null;
        if (/^\d+$/.test(trimmed))
            return toTimestamp(Number(trimmed));
        const parsed = Date.parse(trimmed);
        if (!Number.isNaN(parsed))
            return parsed;
    }
    return null;
}
const TWEET_ID_FROM_NAME = /^(\d{6,})[_-]/;
export function mediaBucketKey(file: string): string {
    const match = TWEET_ID_FROM_NAME.exec(basename(file));
    return `${dirname(file)}|${match?.[1] ?? ''}`;
}
function buildMediaItems(storageRoot: string, mediaFiles: string[]): MediaItem[] {
    const items: MediaItem[] = [];
    for (const file of mediaFiles) {
        const type = detectMediaType(file);
        if (!type)
            continue;
        const urlPath = toMediaUrl(storageRoot, file);
        if (!urlPath)
            continue;
        const indexMatch = /_(\d+)\.[^.]+$/.exec(basename(file)) ?? /(\d+)\.[^.]+$/.exec(basename(file));
        const index = indexMatch?.[1] ? Number.parseInt(indexMatch[1], 10) : Number.NaN;
        const item: MediaItem = { type, urlPath };
        if (Number.isFinite(index))
            item.index = index;
        if (type === 'image' || type === 'gif') {
            Object.assign(item, probeImageSize(file));
        }
        items.push(item);
    }
    return items.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}
function normalizeDocument(storageRoot: string, metadataPath: string, mediaByDir: Map<string, string[]>, warnings: string[]): TweetDocument | null {
    let raw: unknown;
    try {
        raw = parseMetadataJson(readFileSync(metadataPath, 'utf8'));
    }
    catch (error) {
        warnings.push(`元数据解析失败，已跳过: ${toStorageRelative(storageRoot, metadataPath)} (${(error as Error).message})`);
        return null;
    }
    const record = asRecord(raw);
    if (!record) {
        warnings.push(`元数据不是对象，已跳过: ${toStorageRelative(storageRoot, metadataPath)}`);
        return null;
    }
    const tweetDir = dirname(metadataPath);
    const segments = toStorageRelative(storageRoot, tweetDir).split('/').filter(Boolean);
    const handleFromPath = segments.length >= 2 ? segments[0] : undefined;
    const dirAsId = basename(tweetDir);
    const author = asRecord(record['author']) ?? asRecord(record['user']);
    const id = pickString(record, ['tweet_id', 'tweetId', 'id', 'id_str']) ??
        (/^\d+$/.test(dirAsId) ? dirAsId : undefined);
    const authorHandle = pickString(record, ['author_handle', 'authorHandle', 'screen_name', 'username']) ??
        (author ? pickString(author, ['name', 'screen_name', 'username']) : undefined) ??
        handleFromPath;
    const authorName = pickString(record, ['author_name', 'authorName']) ??
        (author ? pickString(author, ['nick', 'nickname', 'display_name', 'name']) : undefined) ??
        authorHandle;
    const content = pickString(record, ['content', 'text', 'full_text']) ?? '';
    const createdAt = toTimestamp(record['created_at'] ?? record['createdAt'] ?? record['date'] ?? record['timestamp']) ??
        Date.now();
    if (!id || !authorHandle) {
        warnings.push(`元数据缺少推文 ID 或作者，已跳过: ${toStorageRelative(storageRoot, metadataPath)}`);
        return null;
    }
    const media = buildMediaItems(storageRoot, [
        ...(mediaByDir.get(`${tweetDir}|${id}`) ?? []),
        ...(mediaByDir.get(`${tweetDir}|`) ?? []),
    ]);
    return {
        id,
        authorHandle,
        authorName: authorName ?? authorHandle,
        content,
        createdAt,
        savedAt: Date.now(),
        media,
        tags: [],
        likes: pickNumber(record, ['likes', 'like_count', 'favorite_count']) ?? 0,
        retweets: pickNumber(record, ['retweets', 'retweet_count']) ?? 0,
        isLiked: record['is_liked'] === true || record['isLiked'] === true,
        isBookmarked: record['is_bookmarked'] === true || record['isBookmarked'] === true,
    };
}
function mergeDocuments(target: Map<string, TweetDocument>, incoming: TweetDocument): void {
    const existing = target.get(incoming.id);
    if (!existing) {
        target.set(incoming.id, incoming);
        return;
    }
    const mediaByPath = new Map<string, MediaItem>();
    for (const item of [...existing.media, ...incoming.media])
        mediaByPath.set(item.urlPath, item);
    target.set(incoming.id, {
        ...existing,
        ...incoming,
        content: incoming.content || existing.content,
        media: [...mediaByPath.values()].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)),
        likes: Math.max(existing.likes, incoming.likes),
        retweets: Math.max(existing.retweets, incoming.retweets),
        isLiked: existing.isLiked || incoming.isLiked,
        isBookmarked: existing.isBookmarked || incoming.isBookmarked,
        savedAt: Math.min(existing.savedAt, incoming.savedAt),
    });
}
export interface IngestOptions {
    storageRoot: string;
    since?: number;
    modifiedSince?: number;
    mark?: {
        isLiked?: boolean;
        isBookmarked?: boolean;
    };
}
export function ingestStorage(options: IngestOptions): IngestResult {
    const { storageRoot, since, modifiedSince, mark } = options;
    const warnings: string[] = [];
    const errors: string[] = [];
    const { metadataFiles, mediaFiles } = walk(storageRoot, modifiedSince);
    const mediaByDir = new Map<string, string[]>();
    for (const file of mediaFiles) {
        const key = mediaBucketKey(file);
        const bucket = mediaByDir.get(key);
        if (bucket)
            bucket.push(file);
        else
            mediaByDir.set(key, [file]);
    }
    let newMediaFiles = 0;
    if (typeof since === 'number') {
        for (const file of mediaFiles) {
            try {
                if (statSync(file).mtimeMs >= since)
                    newMediaFiles += 1;
            }
            catch {
            }
        }
    }
    const merged = new Map<string, TweetDocument>();
    for (const metadataPath of metadataFiles) {
        try {
            const doc = normalizeDocument(storageRoot, metadataPath, mediaByDir, warnings);
            if (!doc)
                continue;
            if (mark?.isLiked)
                doc.isLiked = true;
            if (mark?.isBookmarked)
                doc.isBookmarked = true;
            mergeDocuments(merged, doc);
        }
        catch (error) {
            errors.push(`解析异常: ${toStorageRelative(storageRoot, metadataPath)} (${(error as Error).message})`);
        }
    }
    const documents: TweetDocument[] = [];
    const blocked = listTombstoneIds();
    let skippedDeletedCount = 0;
    for (const doc of merged.values()) {
        if (blocked.has(doc.id)) {
            skippedDeletedCount += 1;
            continue;
        }
        documents.push(doc);
    }
    const upsertedCount = upsertTweets(documents, Date.now());
    log.info(`入库完成: 元数据 ${metadataFiles.length} 个 / 推文 ${upsertedCount} 条 / 新增媒体 ${newMediaFiles} 个` +
        (skippedDeletedCount > 0 ? ` / 跳过已删除 ${skippedDeletedCount} 条` : ''));
    return {
        upsertedCount,
        scannedMetadataFiles: metadataFiles.length,
        newMediaFiles,
        skippedDeletedCount,
        warnings: warnings.slice(0, MAX_WARNINGS),
        errors: errors.slice(0, MAX_WARNINGS),
    };
}

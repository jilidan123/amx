import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, isTweetMediaFilter, isTweetSortField, isTweetSortOrder, isTweetSourceFlag, } from '@amber-x/shared';
import type { AuthorsResponse, ClearDeletedResult, DeleteTweetResult, DeletedTweetsResponse, TagsResponse, UpdateTweetTagsResponse, } from '@amber-x/shared';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { addTombstone, clearTombstones, countTombstones, listTombstones } from '../db/deletedRepo.js';
import { deleteTweetRow, getTweetById, listTweets } from '../db/tweetsRepo.js';
import { countDistinctTags, listAuthors, listTagCounts, normalizeTag, setTweetTags, } from '../db/tagsRepo.js';
import { createLogger } from '../lib/logger.js';
import { purgeTweetFiles } from '../sync/prune.js';
const log = createLogger('routes.tweets');
const TWEET_ID_PATTERN = /^\d{6,25}$/;
const AUTHOR_PATTERN = /^[A-Za-z0-9_]{1,16}$/;
function clampInt(value: unknown, fallback: number, min: number, max: number): number {
    const raw = Array.isArray(value) ? value[0] : value;
    const parsed = typeof raw === 'string' ? Number.parseInt(raw, 10) : Number(raw);
    if (!Number.isFinite(parsed))
        return fallback;
    return Math.min(Math.max(Math.trunc(parsed), min), max);
}
function queryString(value: unknown): string | undefined {
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw !== 'string')
        return undefined;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}
export function registerTweetRoutes(app: FastifyInstance): void {
    app.get('/api/tweets', async (request) => {
        const query = (request.query ?? {}) as Record<string, unknown>;
        const filter = isTweetSourceFlag(query['filter']) ? query['filter'] : 'all';
        const sortBy = isTweetSortField(query['sortBy']) ? query['sortBy'] : 'savedAt';
        const order = isTweetSortOrder(query['order']) ? query['order'] : 'desc';
        const limit = clampInt(query['limit'], DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
        const offset = clampInt(query['offset'], 0, 0, Number.MAX_SAFE_INTEGER);
        const rawTag = queryString(query['tag']);
        const tag = rawTag ? (normalizeTag(rawTag) ?? undefined) : undefined;
        const rawAuthor = queryString(query['author']);
        const handle = rawAuthor ? rawAuthor.replace(/^@/, '') : '';
        const author = handle && AUTHOR_PATTERN.test(handle) ? handle : undefined;
        const rawSearch = queryString(query['q']) ?? queryString(query['search']);
        const search = rawSearch ? rawSearch.slice(0, 120) : undefined;
        const mediaRaw = queryString(query['media']) ?? queryString(query['mediaType']);
        const mediaType = isTweetMediaFilter(mediaRaw) ? mediaRaw : 'all';
        return listTweets({
            filter,
            sortBy,
            order,
            tag,
            author,
            query: search,
            mediaType,
            limit,
            offset,
        });
    });
    app.get('/api/tags', async (request): Promise<TagsResponse> => {
        const query = (request.query ?? {}) as Record<string, unknown>;
        const limit = clampInt(query['limit'], 200, 1, 1000);
        return { items: listTagCounts(limit), total: countDistinctTags() };
    });
    app.get('/api/authors', async (request): Promise<AuthorsResponse> => {
        const query = (request.query ?? {}) as Record<string, unknown>;
        const limit = clampInt(query['limit'], 500, 1, 2000);
        const items = listAuthors(limit);
        return { items, total: items.length };
    });
    app.put<{
        Params: {
            id: string;
        };
        Body: {
            tags?: unknown;
        };
    }>('/api/tweets/:id/tags', async (request, reply) => {
        const id = String(request.params.id ?? '').trim();
        if (!TWEET_ID_PATTERN.test(id)) {
            return reply.code(400).send({ error: '推文 ID 不合法' });
        }
        if (!getTweetById(id)) {
            return reply.code(404).send({ error: '推文不存在（可能已被删除）' });
        }
        const body = (request.body ?? {}) as {
            tags?: unknown;
        };
        if (!Array.isArray(body.tags)) {
            return reply.code(400).send({ error: 'tags 必须是字符串数组' });
        }
        const tags = setTweetTags(id, body.tags.filter((item): item is string => typeof item === 'string'), Date.now());
        log.info(`更新标签 ${id}: ${tags.length > 0 ? tags.join('、') : '（清空）'}`);
        const response: UpdateTweetTagsResponse = { id, tags };
        return response;
    });
    app.delete<{
        Params: {
            id: string;
            tag: string;
        };
    }>('/api/tweets/:id/tags/:tag', async (request, reply) => {
        const id = String(request.params.id ?? '').trim();
        if (!TWEET_ID_PATTERN.test(id)) {
            return reply.code(400).send({ error: '推文 ID 不合法' });
        }
        const tag = normalizeTag(String(request.params.tag ?? ''));
        if (!tag)
            return reply.code(400).send({ error: '标签不合法' });
        const current = getTweetById(id);
        if (!current)
            return reply.code(404).send({ error: '推文不存在（可能已被删除）' });
        const next = current.tags.filter((item) => item.toLowerCase() !== tag.toLowerCase());
        const tags = setTweetTags(id, next, Date.now());
        const response: UpdateTweetTagsResponse = { id, tags };
        return response;
    });
    app.get('/api/tweets/deleted', async (request): Promise<DeletedTweetsResponse> => {
        const query = (request.query ?? {}) as Record<string, unknown>;
        const limit = clampInt(query['limit'], 100, 1, 500);
        const offset = clampInt(query['offset'], 0, 0, Number.MAX_SAFE_INTEGER);
        return { items: listTombstones(limit, offset), total: countTombstones() };
    });
    app.delete('/api/tweets/deleted', async (): Promise<ClearDeletedResult> => {
        const cleared = clearTombstones();
        log.info(`清空墓碑 ${cleared} 条`);
        return { cleared };
    });
    app.delete<{
        Params: {
            id: string;
        };
    }>('/api/tweets/:id', async (request, reply) => {
        const id = String(request.params.id ?? '').trim();
        if (!TWEET_ID_PATTERN.test(id)) {
            return reply.code(400).send({ error: '推文 ID 不合法' });
        }
        if (!getTweetById(id)) {
            return reply.code(404).send({ error: '推文不存在（可能已被删除）' });
        }
        const { removedMetadataFiles, removedMediaFiles } = purgeTweetFiles(config.storagePath, id);
        const rowDeleted = deleteTweetRow(id);
        const tombstoneAt = Date.now();
        addTombstone(id, tombstoneAt);
        log.info(`删除推文 ${id}: 行=${rowDeleted ? 'yes' : 'no'} 元数据=${removedMetadataFiles} 媒体=${removedMediaFiles}`);
        const result: DeleteTweetResult = {
            deleted: rowDeleted,
            id,
            removedMetadataFiles,
            removedMediaFiles,
            tombstoneAt,
        };
        return result;
    });
}

import { isSyncTarget } from '@amber-x/shared';
import type { FastifyInstance } from 'fastify';
import { parseSyncUrlInput } from '../sync/urls.js';
import { startSync, startUrlSync, SyncBusyError, getSyncStatus } from '../sync/service.js';
function busyReply(error: unknown): {
    code: number;
    payload: Record<string, unknown>;
} | null {
    if (error instanceof SyncBusyError) {
        return {
            code: 409,
            payload: {
                error: 'SYNC_RUNNING',
                message: '已有同步任务正在运行，请等待完成',
                current: error.current,
            },
        };
    }
    return null;
}
export function registerSyncRoutes(app: FastifyInstance): void {
    app.post('/api/sync', async (request, reply) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const rawTarget = body['target'] ?? 'all';
        if (rawTarget === 'urls' || !isSyncTarget(rawTarget)) {
            return reply.code(400).send({
                error: 'INVALID_TARGET',
                message: "target 仅支持 'bookmark' | 'like' | 'all'（按链接同步请用 POST /api/sync/urls）",
            });
        }
        try {
            const accepted = startSync(rawTarget);
            return reply.code(202).send(accepted);
        }
        catch (error) {
            const busy = busyReply(error);
            if (busy)
                return reply.code(busy.code).send(busy.payload);
            throw error;
        }
    });
    app.post('/api/sync/urls', async (request, reply) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const raw = body['urls'] ?? body['url'] ?? body['links'];
        let input: string | string[] | null = null;
        if (typeof raw === 'string')
            input = raw;
        else if (Array.isArray(raw))
            input = raw.filter((item): item is string => typeof item === 'string');
        if (input === null) {
            return reply.code(400).send({
                error: 'INVALID_URLS',
                message: 'urls 需要是字符串（换行分隔）或字符串数组',
            });
        }
        const parsed = parseSyncUrlInput(input);
        if (parsed.accepted.length === 0) {
            return reply.code(400).send({
                error: 'NO_VALID_URL',
                message: '没有解析出可抓取的链接',
                rejected: parsed.rejected,
            });
        }
        try {
            const run = startUrlSync(parsed.accepted.map((item) => item.url));
            return reply.code(202).send({
                accepted: parsed.accepted.length,
                urls: parsed.accepted,
                rejected: parsed.rejected,
                run,
            });
        }
        catch (error) {
            const busy = busyReply(error);
            if (busy)
                return reply.code(busy.code).send(busy.payload);
            throw error;
        }
    });
    app.get('/api/sync/status', async () => {
        return getSyncStatus();
    });
}

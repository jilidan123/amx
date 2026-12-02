import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { config } from './config.js';
import { getDb } from './db/index.js';
import { createLogger } from './lib/logger.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerBackupRoutes } from './routes/backup.js';
import { registerMediaRoutes } from './routes/media.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerTweetRoutes } from './routes/tweets.js';
const log = createLogger('app');
const WEB_HINT_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><title>amber-x</title></head>
<body style="background:#000;color:#e7e9ea;font-family:system-ui;padding:48px">
  <h1>amber-x 前端尚未构建</h1>
  <p>请先执行 <code style="color:#1d9bf0">pnpm --filter @amber-x/web build</code>，
  或在开发模式下运行 <code style="color:#1d9bf0">pnpm --filter @amber-x/web dev</code> 访问 Vite 端口。</p>
  <p>API 已就绪：<a style="color:#1d9bf0" href="/api/health">/api/health</a></p>
</body></html>`;
export async function buildApp(): Promise<FastifyInstance> {
    mkdirSync(config.storagePath, { recursive: true });
    const app = Fastify({
        logger: {
            level: config.logLevel,
            transport: undefined,
        },
        bodyLimit: 1024 * 1024,
    });
    getDb();
    registerHealthRoutes(app);
    registerTweetRoutes(app);
    registerSyncRoutes(app);
    registerMediaRoutes(app);
    registerSettingsRoutes(app);
    registerBackupRoutes(app);
    const webDist = config.webDistPath;
    const webAvailable = existsSync(join(webDist, 'index.html'));
    if (webAvailable) {
        await app.register(fastifyStatic, {
            root: webDist,
            prefix: '/',
            index: ['index.html'],
            maxAge: '1h',
            cacheControl: true,
        });
        log.info(`前端产物挂载: ${webDist}`);
    }
    else {
        log.warn(`未找到前端产物（${webDist}），仅提供 API；开发期请使用 Vite dev server`);
        app.get('/', async (_request, reply) => {
            return reply.type('text/html; charset=utf-8').send(WEB_HINT_HTML);
        });
    }
    app.setNotFoundHandler(async (request, reply) => {
        const url = request.raw.url ?? '';
        if (url.startsWith('/api/') || url.startsWith('/media/')) {
            return reply.code(404).send({ error: 'NOT_FOUND', path: url });
        }
        if (webAvailable) {
            return reply.type('text/html; charset=utf-8').sendFile('index.html');
        }
        return reply.code(404).send({ error: 'WEB_NOT_BUILT' });
    });
    app.setErrorHandler(async (error: FastifyError, request, reply) => {
        request.log.error(error);
        const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
        return reply.code(statusCode).send({
            error: statusCode >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
            message: error.message,
        });
    });
    return app;
}

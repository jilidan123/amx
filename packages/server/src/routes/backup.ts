import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { createLogger } from '../lib/logger.js';
import { BackupError, deleteSnapshot, exportBackup, importBackup, readBackupStatus } from '../backup/service.js';
import { tarAvailable } from '../backup/tar.js';
const log = createLogger('routes.backup');
interface UploadedArchive {
    tmpPath: string;
    bytes: number;
}
function errorReply(error: unknown, reply: {
    code: (status: number) => {
        send: (body: unknown) => unknown;
    };
}) {
    if (error instanceof BackupError) {
        const status = error.code === 'SYNC_RUNNING' ? 409 : error.code === 'NOT_FOUND' ? 404 : 400;
        return reply.code(status).send({ error: error.code, message: error.message });
    }
    const message = error instanceof Error ? error.message : String(error);
    log.error(`备份操作失败: ${message}`);
    return reply.code(500).send({ error: 'BACKUP_FAILED', message });
}
function queryFlag(value: unknown, fallback = false): boolean {
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw !== 'string')
        return fallback;
    return raw === '1' || raw.toLowerCase() === 'true';
}
export function registerBackupRoutes(app: FastifyInstance): void {
    app.addContentTypeParser(['application/gzip', 'application/x-gzip', 'application/octet-stream', 'application/x-tar'], (request: FastifyRequest, payload, done) => {
        const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const tmpPath = join(config.backup.tmpDir, `upload-${token}.tar.gz`);
        mkdirSync(config.backup.tmpDir, { recursive: true });
        const out = createWriteStream(tmpPath);
        let bytes = 0;
        let aborted = false;
        const fail = (error: Error): void => {
            if (aborted)
                return;
            aborted = true;
            out.destroy();
            rmSync(tmpPath, { force: true });
            done(error);
        };
        payload.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > config.backup.maxBytes) {
                const limitMb = Math.round(config.backup.maxBytes / 1024 / 1024);
                fail(Object.assign(new Error(`备份包超过上限 ${limitMb} MB`), { statusCode: 413 }));
                payload.destroy();
            }
        });
        payload.on('error', (error: Error) => fail(error));
        out.on('error', (error: Error) => fail(error));
        out.on('finish', () => {
            if (aborted)
                return;
            if (bytes === 0) {
                rmSync(tmpPath, { force: true });
                done(Object.assign(new Error('请求体为空，请上传 .tar.gz 备份包'), { statusCode: 400 }));
                return;
            }
            done(null, { tmpPath, bytes } satisfies UploadedArchive);
        });
        payload.pipe(out);
    });
    app.get('/api/backup/status', async () => readBackupStatus());
    app.get('/api/backup/export', async (request, reply) => {
        if (!tarAvailable()) {
            return reply.code(400).send({ error: 'TAR_MISSING', message: '系统缺少 tar 命令，无法打包备份' });
        }
        const includeCookies = queryFlag((request.query as Record<string, unknown>)['cookies']);
        try {
            const result = await exportBackup(includeCookies);
            const stream = createReadStream(result.archivePath);
            stream.on('close', () => {
                rmSync(result.archivePath, { force: true });
            });
            log.info(`开始下载 ${result.fileName} (${(result.bytes / 1024 / 1024).toFixed(1)} MB)`);
            return reply
                .type('application/gzip')
                .header('Content-Disposition', `attachment; filename="${result.fileName}"`)
                .header('X-Backup-Bytes', String(result.bytes))
                .header('X-Backup-Tweets', String(result.manifest.tweets))
                .send(stream);
        }
        catch (error) {
            return errorReply(error, reply);
        }
    });
    app.post('/api/backup/import', async (request, reply) => {
        const body = request.body as UploadedArchive | undefined;
        if (!body || !body.tmpPath || !existsSync(body.tmpPath)) {
            return reply.code(400).send({ error: 'NO_BODY', message: '没有收到备份包，请选择 .tar.gz 文件' });
        }
        const restoreCookies = queryFlag((request.query as Record<string, unknown>)['cookies'], false);
        try {
            const result = await importBackup(body.tmpPath, { restoreCookies });
            return result;
        }
        catch (error) {
            return errorReply(error, reply);
        }
        finally {
            rmSync(body.tmpPath, { force: true });
        }
    });
    app.delete<{
        Params: {
            name: string;
        };
    }>('/api/backup/snapshots/:name', async (request, reply) => {
        try {
            deleteSnapshot(String(request.params.name ?? ''));
            return { ok: true };
        }
        catch (error) {
            return errorReply(error, reply);
        }
    });
}

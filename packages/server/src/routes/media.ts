import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { mediaUrlToAbsolute } from '../lib/paths.js';
const CONTENT_TYPES: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.json': 'application/json; charset=utf-8',
};
export function contentTypeFor(filePath: string): string {
    return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}
interface RangeRequest {
    start: number;
    end: number;
}
export function parseRange(header: string | undefined, size: number): RangeRequest | null {
    if (!header)
        return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!match)
        return null;
    const [, rawStart = '', rawEnd = ''] = match;
    if (rawStart === '' && rawEnd === '')
        return null;
    let start: number;
    let end: number;
    if (rawStart === '') {
        const suffix = Number.parseInt(rawEnd, 10);
        if (!Number.isFinite(suffix) || suffix <= 0)
            return null;
        start = Math.max(size - suffix, 0);
        end = size - 1;
    }
    else {
        start = Number.parseInt(rawStart, 10);
        end = rawEnd === '' ? size - 1 : Number.parseInt(rawEnd, 10);
        if (!Number.isFinite(start) || !Number.isFinite(end))
            return null;
    }
    if (start < 0 || start >= size)
        return null;
    return { start, end: Math.min(end, size - 1) };
}
export function registerMediaRoutes(app: FastifyInstance): void {
    const handler = async (request: FastifyRequest, reply: FastifyReply) => {
        const params = request.params as Record<string, string | undefined>;
        const wildcard = params['*'] ?? '';
        const absolute = mediaUrlToAbsolute(config.storagePath, wildcard);
        if (!absolute) {
            return reply.code(400).send({ error: 'INVALID_MEDIA_PATH' });
        }
        let stat;
        try {
            stat = statSync(absolute);
        }
        catch {
            return reply.code(404).send({ error: 'MEDIA_NOT_FOUND' });
        }
        if (!stat.isFile()) {
            return reply.code(404).send({ error: 'MEDIA_NOT_FOUND' });
        }
        const size = stat.size;
        reply
            .header('Content-Type', contentTypeFor(absolute))
            .header('Accept-Ranges', 'bytes')
            .header('Cache-Control', 'public, max-age=31536000, immutable')
            .header('Last-Modified', stat.mtime.toUTCString());
        const range = parseRange(request.headers.range, size);
        if (!range) {
            reply.header('Content-Length', String(size));
            return reply.send(createReadStream(absolute));
        }
        reply
            .code(206)
            .header('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
            .header('Content-Length', String(range.end - range.start + 1));
        return reply.send(createReadStream(absolute, { start: range.start, end: range.end }));
    };
    app.get('/media/*', handler);
}

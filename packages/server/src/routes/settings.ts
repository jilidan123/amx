import type { AppSettingsResponse } from '@amber-x/shared';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { loadGalleryDlSettings, overriddenSettingKeys, resetGalleryDlSettings, saveGalleryDlSettings, } from '../settings/gallerySettings.js';
import { clearCookies, CookieFormatError, readCookiesStatus, saveCookies } from '../settings/cookies.js';
import { galleryDlBinaryConfigured } from '../sync/galleryRunner.js';
const MAX_COOKIE_TEXT_BYTES = 256 * 1024;
function buildResponse(): AppSettingsResponse {
    return {
        galleryDl: loadGalleryDlSettings(),
        cookies: readCookiesStatus(),
        overriddenKeys: overriddenSettingKeys(),
        galleryDlBinary: config.galleryDlBinary,
        galleryDlConfigPath: config.galleryDlConfig,
        cookiesPath: config.cookiesPath,
        storagePath: config.storagePath,
    };
}
export function registerSettingsRoutes(app: FastifyInstance): void {
    app.get('/api/settings', async () => {
        return {
            ...buildResponse(),
            galleryDlBinaryConfigured: galleryDlBinaryConfigured(),
        };
    });
    app.put('/api/settings', async (request) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const patch = typeof body['galleryDl'] === 'object' && body['galleryDl'] !== null
            ? body['galleryDl']
            : body;
        const { errors } = saveGalleryDlSettings(patch);
        return { ...buildResponse(), warnings: errors, galleryDlBinaryConfigured: galleryDlBinaryConfigured() };
    });
    app.post('/api/settings/reset', async () => {
        resetGalleryDlSettings();
        return { ...buildResponse(), warnings: [], galleryDlBinaryConfigured: galleryDlBinaryConfigured() };
    });
    app.put('/api/settings/cookies', async (request, reply) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const content = body['content'];
        if (typeof content !== 'string' || content.trim().length === 0) {
            return reply.code(400).send({ error: 'EMPTY_COOKIES', message: 'content 不能为空' });
        }
        if (Buffer.byteLength(content, 'utf8') > MAX_COOKIE_TEXT_BYTES) {
            return reply.code(413).send({ error: 'COOKIES_TOO_LARGE', message: 'Cookie 文本过大' });
        }
        try {
            const cookies = saveCookies(content);
            return { cookies, galleryDlBinaryConfigured: galleryDlBinaryConfigured() };
        }
        catch (error) {
            if (error instanceof CookieFormatError) {
                return reply.code(400).send({ error: 'INVALID_COOKIES', message: error.message });
            }
            throw error;
        }
    });
    app.delete('/api/settings/cookies', async () => {
        clearCookies();
        return { cookies: readCookiesStatus() };
    });
}

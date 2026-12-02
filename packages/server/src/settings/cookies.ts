import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync, } from 'node:fs';
import { dirname } from 'node:path';
import type { CookiesStatus } from '@amber-x/shared';
import { config } from '../config.js';
import { createLogger } from '../lib/logger.js';
const log = createLogger('cookies');
const NETSCAPE_FILE_HEADER = '# Netscape HTTP Cookie File';
const REQUIRED_COOKIE_NAMES = ['auth_token', 'ct0'] as const;
export interface RawCookie {
    name: string;
    value: string;
    domain: string;
    secure: boolean;
    expiry: number;
}
export class CookieFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CookieFormatError';
    }
}
function splitCookieHeader(text: string): RawCookie[] {
    const cookies: RawCookie[] = [];
    for (const chunk of text.split(';')) {
        const piece = chunk.trim();
        if (piece.length === 0)
            continue;
        const index = piece.indexOf('=');
        if (index <= 0)
            continue;
        cookies.push({
            name: piece.slice(0, index).trim(),
            value: piece.slice(index + 1).trim(),
            domain: '.x.com',
            secure: true,
            expiry: 0,
        });
    }
    return cookies;
}
function parseNetscapeLines(text: string): RawCookie[] {
    const cookies: RawCookie[] = [];
    for (const line of text.split(/\r?\n/)) {
        let trimmed = line.trim();
        if (trimmed.length === 0)
            continue;
        if (trimmed.startsWith('#HttpOnly_')) {
            trimmed = trimmed.slice('#HttpOnly_'.length);
        }
        else if (trimmed.startsWith('#')) {
            continue;
        }
        const fields = trimmed.split('\t');
        if (fields.length < 7)
            continue;
        const domain = fields[0] ?? '';
        const secure = fields[3] ?? '';
        const expiry = fields[4] ?? '0';
        const name = fields[5] ?? '';
        const value = fields.slice(6).join('\t').trim();
        if (name.trim().length === 0)
            continue;
        cookies.push({
            name: name.trim(),
            value,
            domain: domain.trim(),
            secure: secure.trim().toUpperCase() === 'TRUE',
            expiry: Number.parseInt(expiry, 10) || 0,
        });
    }
    return cookies;
}
function parseJsonCookies(text: string): RawCookie[] {
    const parsed = JSON.parse(text) as unknown;
    const container = parsed as {
        cookies?: unknown;
    };
    let list: unknown[] | null = null;
    if (Array.isArray(parsed))
        list = parsed;
    else if (typeof parsed === 'object' && parsed !== null && Array.isArray(container.cookies)) {
        list = container.cookies;
    }
    if (!list)
        throw new CookieFormatError('JSON 里没有 cookie 数组');
    const cookies: RawCookie[] = [];
    for (const item of list) {
        if (typeof item !== 'object' || item === null)
            continue;
        const record = item as Record<string, unknown>;
        const name = typeof record['name'] === 'string' ? record['name'] : '';
        const value = typeof record['value'] === 'string' ? record['value'] : '';
        if (name.length === 0 || value.length === 0)
            continue;
        cookies.push({
            name,
            value,
            domain: typeof record['domain'] === 'string' ? record['domain'] : '.x.com',
            secure: record['secure'] !== false,
            expiry: typeof record['expirationDate'] === 'number' ? Math.trunc(record['expirationDate']) : 0,
        });
    }
    return cookies;
}
export function normalizeCookieText(raw: string): {
    text: string;
    cookies: RawCookie[];
} {
    const cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
    if (cleaned.length === 0)
        throw new CookieFormatError('内容为空');
    let cookies: RawCookie[];
    if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
        cookies = parseJsonCookies(cleaned);
    }
    else if (cleaned.includes('\t')) {
        cookies = parseNetscapeLines(cleaned);
    }
    else if (cleaned.includes('=')) {
        cookies = splitCookieHeader(cleaned.split('\n').join('; '));
    }
    else {
        throw new CookieFormatError('无法识别格式：需要 Netscape cookies.txt、`k=v; k=v` 头串或浏览器插件 JSON');
    }
    if (cookies.length === 0)
        throw new CookieFormatError('没有解析出任何 cookie');
    const missing = REQUIRED_COOKIE_NAMES.filter((name) => !cookies.some((cookie) => cookie.name === name && cookie.value.length > 0));
    if (missing.length > 0) {
        throw new CookieFormatError(`缺少 X 登录必需的 cookie：${missing.join('、')}`);
    }
    const lines = cookies.map((cookie) => {
        const rawDomain = cookie.domain.replace(/^\./, '');
        const domain = rawDomain.length === 0 ? '.x.com' : `.${rawDomain}`;
        return [
            domain,
            'TRUE',
            '/',
            cookie.secure ? 'TRUE' : 'FALSE',
            String(cookie.expiry),
            cookie.name,
            cookie.value,
        ].join('\t');
    });
    return { text: [NETSCAPE_FILE_HEADER, ...lines].join('\n') + '\n', cookies };
}
function mask(value: string): string {
    if (value.length <= 10)
        return `${value.slice(0, 2)}…`;
    return `${value.slice(0, 4)}…${value.slice(-4)}`;
}
export function hasCookieName(name: string): boolean {
    const path = config.cookiesPath;
    if (!existsSync(path))
        return false;
    try {
        return parseNetscapeLines(readFileSync(path, 'utf8')).some((cookie) => cookie.name === name);
    }
    catch {
        return false;
    }
}
export function readCookiesStatus(): CookiesStatus {
    const path = config.cookiesPath;
    if (!existsSync(path)) {
        return { configured: false, authTokenPresent: false, ct0Present: false };
    }
    let text = '';
    let bytes = 0;
    let updatedAt = 0;
    try {
        text = readFileSync(path, 'utf8');
        const stats = statSync(path);
        bytes = stats.size;
        updatedAt = Math.trunc(stats.mtimeMs);
    }
    catch (error) {
        log.warn(`读取 cookies 失败: ${(error as Error).message}`);
        return { configured: false, authTokenPresent: false, ct0Present: false };
    }
    const cookies = parseNetscapeLines(text);
    const find = (name: string): string => cookies.find((cookie) => cookie.name === name)?.value ?? '';
    const status: CookiesStatus = {
        configured: cookies.length > 0,
        updatedAt,
        bytes,
        lineCount: text.split('\n').filter((line) => line.trim().length > 0).length,
        authTokenPresent: find('auth_token').length > 0,
        ct0Present: find('ct0').length > 0,
    };
    const preview: string[] = [];
    for (const name of REQUIRED_COOKIE_NAMES) {
        const value = find(name);
        if (value.length > 0)
            preview.push(`${name}=${mask(value)}`);
    }
    if (preview.length > 0)
        status.maskedPreview = preview.join('、');
    return status;
}
export function saveCookies(raw: string): CookiesStatus {
    const { text } = normalizeCookieText(raw);
    const path = config.cookiesPath;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { encoding: 'utf8', mode: 0o600 });
    try {
        chmodSync(path, 0o600);
    }
    catch {
    }
    log.info(`已更新 Cookie（${path}）`);
    return readCookiesStatus();
}
export function clearCookies(): void {
    const path = config.cookiesPath;
    if (!existsSync(path))
        return;
    unlinkSync(path);
    log.info(`已删除 Cookie（${path}）`);
}
export { REQUIRED_COOKIE_NAMES };

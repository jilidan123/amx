import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { GalleryDlSettings } from '@amber-x/shared';
import { config } from '../config.js';
import { createLogger } from '../lib/logger.js';
import { loadGalleryDlSettings } from '../settings/gallerySettings.js';
import { hasCookieName } from '../settings/cookies.js';
const log = createLogger('gallery-dl');
export type GalleryTarget = 'bookmark' | 'like';
export interface GalleryRunResult {
    label: string;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    stdoutTail: string;
    stderrTail: string;
    itemsSeen: number;
    spawnError?: string;
}
const MAX_CAPTURED_LINES = 400;
class LineBuffer {
    private readonly lines: string[] = [];
    private items = 0;
    push(chunk: string): void {
        for (const line of chunk.split(/\r?\n/)) {
            if (line.trim().length === 0)
                continue;
            if (line.startsWith('# '))
                this.items += 1;
            this.lines.push(line);
            if (this.lines.length > MAX_CAPTURED_LINES)
                this.lines.shift();
        }
    }
    get itemCount(): number {
        return this.items;
    }
    tail(count = 40): string {
        return this.lines.slice(-count).join('\n');
    }
    toString(): string {
        return this.lines.join('\n');
    }
}
function buildUrl(target: GalleryTarget): string | null {
    if (target === 'bookmark')
        return 'https://x.com/i/bookmarks';
    if (config.xUsername.length > 0) {
        return `https://x.com/${encodeURIComponent(config.xUsername)}/likes`;
    }
    if (hasCookieName('twid'))
        return 'https://x.com/i/history/likes';
    return null;
}
export interface RangeWindow {
    start: number;
    end: number;
}
export function buildThrottleArgs(settings: GalleryDlSettings = loadGalleryDlSettings(), range?: RangeWindow): string[] {
    const args: string[] = [
        '--retries',
        String(settings.retries),
        '--http-timeout',
        settings.httpTimeout.toFixed(1),
        '--sleep-request',
        settings.sleepRequest,
        '--sleep',
        settings.sleepItem,
    ];
    if (settings.abortAfterSkips > 0) {
        args.push('--abort', String(settings.abortAfterSkips));
    }
    if (range) {
        args.push('--range', `${range.start}-${range.end}`);
    }
    else if (settings.maxItems > 0) {
        args.push('--range', `1-${settings.maxItems}`);
    }
    return args;
}
export interface RunOptions {
    simulate?: boolean;
}
export function buildArgs(urls: string | string[], settings: GalleryDlSettings = loadGalleryDlSettings(), range?: RangeWindow, options: RunOptions = {}): string[] {
    const args = [
        '--config',
        config.galleryDlConfig,
        ...buildThrottleArgs(settings, range),
        '--write-metadata',
        '--download-archive',
        config.galleryDlArchive,
        '--destination',
        config.storagePath,
    ];
    if (options.simulate) {
        args.push('--simulate');
    }
    if (existsSync(config.cookiesPath)) {
        args.push('--cookies', config.cookiesPath);
    }
    args.push(...(Array.isArray(urls) ? urls : [urls]));
    return args;
}
export function looksLikeRateLimited(output: string): boolean {
    return /(HTTP\s*429|too many requests|rate[\s_-]?limit|rate-limit-exceeded|RATE_LIMIT)/i.test(output);
}
export function looksLikeAuthError(output: string): boolean {
    return /(authentication|unauthorized|not authorized|HTTP\s*(401|403)|cookies?\s+(?:file|expired|invalid)|login required|请先登录)/i.test(output);
}
function spawnGalleryDl(label: string, urls: string[], settings: GalleryDlSettings, range?: RangeWindow, options: RunOptions = {}): Promise<GalleryRunResult> {
    const started = Date.now();
    const stdout = new LineBuffer();
    const stderr = new LineBuffer();
    log.info(`启动 gallery-dl (${label})${options.simulate ? ' [只计数]' : ''} retries=${settings.retries} sleep-request=${settings.sleepRequest} sleep=${settings.sleepItem} timeout=${settings.httpTimeout}s range=${range ? `${range.start}-${range.end}` : 'all'} urls=${urls.length}`);
    return new Promise<GalleryRunResult>((resolve) => {
        let settled = false;
        let timedOut = false;
        const child = spawn(config.galleryDlBinary, buildArgs(urls, settings, range, options), {
            cwd: config.storagePath,
            env: process.env,
            windowsHide: true,
        });
        const timer = setTimeout(() => {
            timedOut = true;
            log.warn(`gallery-dl (${label}) 超时，终止子进程`);
            child.kill('SIGTERM');
            setTimeout(() => child.kill('SIGKILL'), 5000).unref();
        }, config.syncTimeoutMs);
        timer.unref();
        child.stdout?.setEncoding('utf8');
        child.stderr?.setEncoding('utf8');
        child.stdout?.on('data', (chunk: string) => stdout.push(chunk));
        child.stderr?.on('data', (chunk: string) => stderr.push(chunk));
        const finish = (result: Omit<GalleryRunResult, 'durationMs' | 'label' | 'itemsSeen'>): void => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve({
                label,
                durationMs: Date.now() - started,
                stdoutTail: result.stdoutTail,
                stderrTail: result.stderrTail,
                exitCode: result.exitCode,
                timedOut: result.timedOut,
                itemsSeen: stdout.itemCount,
                ...(result.spawnError ? { spawnError: result.spawnError } : {}),
            });
        };
        child.on('error', (error: NodeJS.ErrnoException) => {
            const hint = error.code === 'ENOENT'
                ? `未找到 gallery-dl 可执行文件（解析结果=${config.galleryDlBinary}）。`
                    + '在 Windows / 无 Python 的环境下执行 `npm run setup:gallery-dl` 安装便携版，'
                    + '或用 GALLERY_DL_BIN 指向已有的 gallery-dl 可执行文件。'
                : error.message;
            finish({
                exitCode: null,
                timedOut: false,
                stdoutTail: stdout.tail(),
                stderrTail: stderr.tail(),
                spawnError: hint,
            });
        });
        child.on('close', (code: number | null) => {
            finish({
                exitCode: code,
                timedOut,
                stdoutTail: stdout.tail(),
                stderrTail: stderr.tail(),
            });
        });
    });
}
export async function runGalleryDl(target: GalleryTarget, settings: GalleryDlSettings = loadGalleryDlSettings(), range?: RangeWindow, options: RunOptions = {}): Promise<GalleryRunResult> {
    const url = buildUrl(target);
    const label = range ? `${target}[${range.start}-${range.end}]` : target;
    if (!url) {
        return {
            label,
            exitCode: 1,
            timedOut: false,
            durationMs: 0,
            stdoutTail: '',
            stderrTail: '',
            itemsSeen: 0,
            spawnError: '抓取喜爱列表需要账号信息：请在 .env 里设置 X_USERNAME，'
                + '或在设置页上传包含 twid 的完整 Cookie（twid 用于定位「我的喜欢」）',
        };
    }
    return spawnGalleryDl(label, [url], settings, range, options);
}
export function runGalleryDlUrls(urls: string[], settings: GalleryDlSettings = loadGalleryDlSettings()): Promise<GalleryRunResult> {
    if (urls.length === 0) {
        return Promise.resolve({
            label: 'urls',
            exitCode: 1,
            timedOut: false,
            durationMs: 0,
            stdoutTail: '',
            stderrTail: '',
            itemsSeen: 0,
            spawnError: '没有可抓取的链接',
        });
    }
    return spawnGalleryDl('urls', urls, settings);
}
export function runGalleryDlBatch(target: GalleryTarget, range: RangeWindow, settings: GalleryDlSettings = loadGalleryDlSettings()): Promise<GalleryRunResult> {
    return runGalleryDl(target, settings, range);
}
export function countGalleryDlBatch(target: GalleryTarget, range: RangeWindow, settings: GalleryDlSettings = loadGalleryDlSettings()): Promise<GalleryRunResult> {
    return runGalleryDl(target, settings, range, { simulate: true });
}
export function galleryDlBinaryConfigured(): boolean {
    const binary = config.galleryDlBinary;
    return binary.includes('/') || binary.includes('\\') ? existsSync(binary) : true;
}

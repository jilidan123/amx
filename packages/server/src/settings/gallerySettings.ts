import { GALLERY_DL_SETTING_KEYS, type GalleryDlSettingKey, type GalleryDlSettings, } from '@amber-x/shared';
import { config } from '../config.js';
import { deleteSettings, getAllSettings, setSettings } from '../db/settingsRepo.js';
const SETTINGS_PREFIX = 'galleryDl.';
function settingKey(key: GalleryDlSettingKey): string {
    return `${SETTINGS_PREFIX}${key}`;
}
export function defaultGalleryDlSettings(): GalleryDlSettings {
    const { galleryDl, targetDelay } = config;
    return {
        retries: galleryDl.retries,
        httpTimeout: galleryDl.httpTimeout,
        sleepRequest: galleryDl.sleepRequest,
        sleepItem: galleryDl.sleepItem,
        abortAfterSkips: galleryDl.abortAfterSkips,
        maxItems: galleryDl.maxItems,
        batchSize: galleryDl.batchSize,
        abortOnRateLimit: galleryDl.abortOnRateLimit,
        targetDelayMinMs: targetDelay.minMs,
        targetDelayMaxMs: targetDelay.maxMs,
    };
}
const SLEEP_PATTERN = /^\d+(?:\.\d+)?(?:[-~]\d+(?:\.\d+)?)?$/;
function toNumber(value: unknown): number | null {
    const parsed = typeof value === 'string' ? Number(value.trim()) : Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}
function clampInt(value: unknown, min: number, max: number): number | null {
    const parsed = toNumber(value);
    if (parsed === null)
        return null;
    return Math.min(Math.max(Math.trunc(parsed), min), max);
}
function clampFloat(value: unknown, min: number, max: number): number | null {
    const parsed = toNumber(value);
    if (parsed === null)
        return null;
    return Math.min(Math.max(parsed, min), max);
}
function coerceSleep(value: unknown): string | null {
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim().replace(/\s+/g, '');
    if (!SLEEP_PATTERN.test(trimmed))
        return null;
    const parts = trimmed.split(/[-~]/).map((part) => Number(part));
    if (parts.some((part) => !Number.isFinite(part) || part < 0))
        return null;
    if (parts.length === 1)
        return (parts[0] as number).toFixed(1);
    const lo = Math.min(parts[0] as number, parts[1] as number);
    const hi = Math.max(parts[0] as number, parts[1] as number);
    return `${lo.toFixed(1)}-${hi.toFixed(1)}`;
}
export interface CoerceResult {
    settings: GalleryDlSettings;
    errors: string[];
}
export function coerceGalleryDlSettings(input: unknown, base: GalleryDlSettings): CoerceResult {
    const errors: string[] = [];
    const next: GalleryDlSettings = { ...base };
    if (typeof input !== 'object' || input === null) {
        return { settings: next, errors: ['参数体必须是对象'] };
    }
    const patch = input as Record<string, unknown>;
    const takeNumber = (key: keyof GalleryDlSettings, min: number, max: number, integer: boolean): void => {
        if (!(key in patch))
            return;
        const raw = patch[key];
        const value = integer ? clampInt(raw, min, max) : clampFloat(raw, min, max);
        if (value === null) {
            errors.push(`${key} 需要是 ${min} ~ ${max} 之间的${integer ? '整数' : '数字'}`);
            return;
        }
        Object.assign(next, { [key]: value });
    };
    takeNumber('retries', 0, 20, true);
    takeNumber('httpTimeout', 5, 300, false);
    takeNumber('abortAfterSkips', 0, 10000, true);
    takeNumber('maxItems', 0, 100000, true);
    takeNumber('batchSize', 1, 500, true);
    takeNumber('targetDelayMinMs', 0, 600000, true);
    takeNumber('targetDelayMaxMs', 0, 600000, true);
    for (const key of ['sleepRequest', 'sleepItem'] as const) {
        if (!(key in patch))
            continue;
        const value = coerceSleep(patch[key]);
        if (value === null) {
            errors.push(`${key} 需形如 "3.0" 或 "3.0-7.0"（秒，可带区间）`);
            continue;
        }
        Object.assign(next, { [key]: value });
    }
    if ('abortOnRateLimit' in patch) {
        const raw = patch['abortOnRateLimit'];
        if (typeof raw === 'boolean')
            next.abortOnRateLimit = raw;
        else
            errors.push('abortOnRateLimit 需要是布尔值');
    }
    if (next.targetDelayMinMs > next.targetDelayMaxMs) {
        const lo = next.targetDelayMaxMs;
        next.targetDelayMaxMs = next.targetDelayMinMs;
        next.targetDelayMinMs = lo;
        errors.push('targetDelayMinMs 大于 targetDelayMaxMs，已自动交换');
    }
    return { settings: next, errors };
}
export function loadGalleryDlSettings(): GalleryDlSettings {
    const base = defaultGalleryDlSettings();
    const stored = getAllSettings();
    const patch: Record<string, unknown> = {};
    for (const key of GALLERY_DL_SETTING_KEYS) {
        const raw = stored[settingKey(key)];
        if (raw === undefined)
            continue;
        try {
            patch[key] = JSON.parse(raw) as unknown;
        }
        catch {
        }
    }
    const { settings } = coerceGalleryDlSettings(patch, base);
    return settings;
}
export function saveGalleryDlSettings(patch: unknown): CoerceResult {
    const current = loadGalleryDlSettings();
    const coerced = coerceGalleryDlSettings(patch, current);
    const source = typeof patch === 'object' && patch !== null ? (patch as Record<string, unknown>) : {};
    const entries: Record<string, string> = {};
    for (const key of GALLERY_DL_SETTING_KEYS) {
        if (!(key in source))
            continue;
        entries[settingKey(key)] = JSON.stringify(coerced.settings[key]);
    }
    if (Object.keys(entries).length > 0)
        setSettings(entries);
    return coerced;
}
export function resetGalleryDlSettings(): GalleryDlSettings {
    deleteSettings(GALLERY_DL_SETTING_KEYS.map((key) => settingKey(key)));
    return defaultGalleryDlSettings();
}
export function overriddenSettingKeys(): GalleryDlSettingKey[] {
    const stored = getAllSettings();
    return GALLERY_DL_SETTING_KEYS.filter((key) => settingKey(key) in stored);
}
export { SETTINGS_PREFIX };

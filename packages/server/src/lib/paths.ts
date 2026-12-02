import { relative, resolve, sep } from 'node:path';
export function toPosix(value: string): string {
    return value.split(sep).join('/');
}
export function toStorageRelative(storageRoot: string, absolutePath: string): string {
    return toPosix(relative(storageRoot, absolutePath));
}
export function toMediaUrl(storageRoot: string, absolutePath: string): string | null {
    const rel = toStorageRelative(storageRoot, absolutePath);
    if (rel.startsWith('..') || rel.includes('\0'))
        return null;
    return `/media/${rel}`;
}
export function mediaUrlToAbsolute(storageRoot: string, requestPath: string): string | null {
    let decoded: string;
    try {
        decoded = decodeURIComponent(requestPath);
    }
    catch {
        return null;
    }
    if (decoded.includes('\0'))
        return null;
    const cleaned = decoded.replace(/^\/+/, '').replace(/^media\/?/, '');
    if (cleaned.length === 0)
        return null;
    const absolute = resolve(storageRoot, cleaned);
    const root = resolve(storageRoot);
    if (absolute !== root && !absolute.startsWith(root + sep))
        return null;
    return absolute;
}

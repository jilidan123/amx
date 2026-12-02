import { readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { imageSize } from 'image-size';
import type { MediaType } from '@amber-x/shared';
const IMAGE_EXTENSIONS = new Set([
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
    '.avif',
    '.heic',
    '.bmp',
]);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.webm', '.mov', '.mkv']);
const MAX_PROBE_BYTES = 8 * 1024 * 1024;
export function detectMediaType(filePath: string): MediaType | null {
    const ext = extname(filePath).toLowerCase();
    if (ext === '.gif')
        return 'gif';
    if (IMAGE_EXTENSIONS.has(ext))
        return 'image';
    if (VIDEO_EXTENSIONS.has(ext))
        return 'video';
    return null;
}
export function isMetadataFile(filePath: string): boolean {
    return extname(filePath).toLowerCase() === '.json';
}
export interface SizeInfo {
    width?: number;
    height?: number;
}
export function probeImageSize(filePath: string): SizeInfo {
    try {
        const stat = statSync(filePath);
        if (stat.size === 0 || stat.size > MAX_PROBE_BYTES)
            return {};
        const buffer = readFileSync(filePath);
        const size = imageSize(buffer);
        if (typeof size.width === 'number' && typeof size.height === 'number') {
            return { width: size.width, height: size.height };
        }
        return {};
    }
    catch {
        return {};
    }
}

export function formatCount(value: number): string {
    if (value >= 10000000)
        return `${(value / 10000000).toFixed(1).replace(/\.0$/, '')}千万`;
    if (value >= 10000)
        return `${(value / 10000).toFixed(1).replace(/\.0$/, '')}万`;
    if (value >= 1000)
        return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}千`;
    return String(value);
}
export function formatAbsolute(timestampMs: number): string {
    const date = new Date(timestampMs);
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function formatRelative(timestampMs: number): string {
    const diff = Date.now() - timestampMs;
    if (!Number.isFinite(diff))
        return '';
    if (diff < 0)
        return formatAbsolute(timestampMs);
    const minute = 60000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (diff < minute)
        return '刚刚';
    if (diff < hour)
        return `${Math.floor(diff / minute)} 分钟前`;
    if (diff < day)
        return `${Math.floor(diff / hour)} 小时前`;
    if (diff < 7 * day)
        return `${Math.floor(diff / day)} 天前`;
    const date = new Date(timestampMs);
    const now = new Date();
    const sameYear = date.getFullYear() === now.getFullYear();
    const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
    return sameYear ? monthDay : `${date.getFullYear()}年${monthDay}`;
}
export function initialOf(name: string): string {
    const trimmed = name.trim();
    return trimmed.length > 0 ? trimmed.slice(0, 1).toUpperCase() : '?';
}
export function avatarTint(handle: string): string {
    let hash = 0;
    for (let i = 0; i < handle.length; i += 1) {
        hash = (hash * 31 + handle.charCodeAt(i)) % 360;
    }
    return `hsl(${hash} 55% 32%)`;
}

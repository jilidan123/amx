export function safeParseJson<T>(raw: unknown, fallback: T): T {
    if (typeof raw !== 'string' || raw.length === 0)
        return fallback;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed === null || parsed === undefined)
            return fallback;
        return parsed as T;
    }
    catch {
        return fallback;
    }
}
export function safeStringify(value: unknown, fallback = '[]'): string {
    try {
        const text = JSON.stringify(value);
        return typeof text === 'string' ? text : fallback;
    }
    catch {
        return fallback;
    }
}
export function ensureArray<T>(value: unknown): T[] {
    return Array.isArray(value) ? (value as T[]) : [];
}

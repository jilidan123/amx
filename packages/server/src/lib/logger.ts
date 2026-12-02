type Level = 'debug' | 'info' | 'warn' | 'error';
const LEVEL_WEIGHT: Record<Level, number> = {
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
};
function threshold(): number {
    const raw = (process.env.LOG_LEVEL ?? 'info').toLowerCase() as Level;
    return LEVEL_WEIGHT[raw] ?? LEVEL_WEIGHT.info;
}
function emit(level: Level, scope: string, message: string, extra?: unknown): void {
    if (LEVEL_WEIGHT[level] < threshold())
        return;
    const line = `[${new Date().toISOString()}] ${level.toUpperCase().padEnd(5)} (${scope}) ${message}`;
    if (extra === undefined) {
        process.stdout.write(`${line}\n`);
    }
    else {
        process.stdout.write(`${line} ${safeStringify(extra)}\n`);
    }
}
function safeStringify(value: unknown): string {
    try {
        return typeof value === 'string' ? value : JSON.stringify(value);
    }
    catch {
        return String(value);
    }
}
export interface ScopedLogger {
    debug(message: string, extra?: unknown): void;
    info(message: string, extra?: unknown): void;
    warn(message: string, extra?: unknown): void;
    error(message: string, extra?: unknown): void;
}
export function createLogger(scope: string): ScopedLogger {
    return {
        debug: (message, extra) => emit('debug', scope, message, extra),
        info: (message, extra) => emit('info', scope, message, extra),
        warn: (message, extra) => emit('warn', scope, message, extra),
        error: (message, extra) => emit('error', scope, message, extra),
    };
}

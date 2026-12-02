import { buildApp } from './app.js';
import { config } from './config.js';
import { closeDb } from './db/index.js';
import { createLogger } from './lib/logger.js';
import { getSyncLock } from './sync/lock.js';
import { recoverInterruptedRuns } from './sync/service.js';
const log = createLogger('boot');
const app = await buildApp();
recoverInterruptedRuns();
try {
    await app.listen({ port: config.port, host: config.host });
    log.info(`amber-x 已启动: http://${config.host}:${config.port}`);
}
catch (error) {
    log.error('启动失败', (error as Error).message);
    process.exit(1);
}
async function shutdown(signal: string): Promise<void> {
    log.info(`收到 ${signal}，开始优雅退出`);
    const lock = getSyncLock();
    if (lock)
        log.warn(`同步任务 ${lock.runId} 仍在运行，将被中断`);
    try {
        await app.close();
    }
    finally {
        closeDb();
        process.exit(0);
    }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        void shutdown(signal);
    });
}

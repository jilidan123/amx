import type { HealthResponse } from '@amber-x/shared';
import type { FastifyInstance } from 'fastify';
import { countTweets } from '../db/tweetsRepo.js';
import { getSyncLock } from '../sync/lock.js';
export function registerHealthRoutes(app: FastifyInstance): void {
    app.get('/api/health', async (): Promise<HealthResponse> => {
        const syncLock = getSyncLock();
        return {
            status: 'ok',
            uptimeMs: Math.round(process.uptime() * 1000),
            tweetCount: countTweets(),
            syncRunning: syncLock !== null,
        };
    });
}

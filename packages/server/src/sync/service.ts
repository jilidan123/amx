import { type SyncStatus, type SyncStatusResponse, type SyncTargetType, type SyncTriggerResponse, } from '@amber-x/shared';
import { config } from '../config.js';
import { createLogger } from '../lib/logger.js';
import { createSyncRun, failStaleRuns, finishSyncRun, getLatestFinishedRun, listSyncRuns, } from '../db/syncRunsRepo.js';
import { ingestStorage } from './ingest.js';
import { looksLikeAuthError, looksLikeRateLimited, runGalleryDlBatch, countGalleryDlBatch, runGalleryDlUrls, type GalleryRunResult, type GalleryTarget, type RangeWindow, } from './galleryRunner.js';
import { acquireSyncLock, getSyncLock, releaseSyncLock, updateSyncLockProgress, } from './lock.js';
import { loadGalleryDlSettings } from '../settings/gallerySettings.js';
import type { GalleryDlSettings } from '@amber-x/shared';
const log = createLogger('sync');
const MAX_BATCHES_PER_SOURCE = 200;
const MAX_CONSECUTIVE_BATCH_FAILURES = 3;
function randomDelayMs(settings: GalleryDlSettings): number {
    const { targetDelayMinMs: minMs, targetDelayMaxMs: maxMs } = settings;
    const lower = Math.min(minMs, maxMs);
    const upper = Math.max(minMs, maxMs);
    return lower + Math.floor(Math.random() * Math.max(1, upper - lower + 1));
}
function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}
export class SyncBusyError extends Error {
    readonly current: NonNullable<ReturnType<typeof getSyncLock>>;
    constructor(current: NonNullable<ReturnType<typeof getSyncLock>>) {
        super('已有同步任务正在运行');
        this.name = 'SyncBusyError';
        this.current = current;
    }
}
const MAX_MESSAGES = 50;
function appendUnique(target: string[], incoming: string[]): void {
    for (const line of incoming) {
        const trimmed = line.trim();
        if (trimmed.length === 0)
            continue;
        if (target.includes(trimmed))
            continue;
        target.push(trimmed);
        if (target.length >= MAX_MESSAGES)
            return;
    }
}
function describeFailure(label: string, result: GalleryRunResult): string[] {
    const messages: string[] = [];
    const output = `${result.stdoutTail}\n${result.stderrTail}`;
    if (result.spawnError) {
        messages.push(`[${label}] ${result.spawnError}`);
    }
    else if (result.timedOut) {
        messages.push(`[${label}] 执行超时（${config.syncTimeoutMs}ms），已终止`);
    }
    else if (result.exitCode !== 0) {
        messages.push(`[${label}] gallery-dl 退出码 ${result.exitCode ?? 'null'}`);
    }
    if (looksLikeRateLimited(output)) {
        messages.push(`[${label}] 触发 X 速率限制（429），已按反风控策略中止本轮；建议 30-60 分钟后再同步`);
    }
    else if (looksLikeAuthError(output)) {
        messages.push(`[${label}] Cookie 可能已失效或未登录，请在设置页重新粘贴 Cookie 后重试`);
    }
    const stderrLines = result.stderrTail
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .slice(-5);
    messages.push(...stderrLines.map((line) => `[${label}] ${line}`));
    return messages;
}
type IngestMark = NonNullable<Parameters<typeof ingestStorage>[0]['mark']>;
async function execute(runId: string, target: SyncTargetType, startedAt: number, urls: string[] = []): Promise<void> {
    const warnings: string[] = [];
    const errors: string[] = [];
    let upsertedCount = 0;
    let downloadedMediaCount = 0;
    let failedRuns = 0;
    let rateLimited = false;
    const settings = loadGalleryDlSettings();
    const targets: GalleryTarget[] = target === 'all' ? ['bookmark', 'like'] : target === 'urls' ? [] : [target];
    const collect = (result: GalleryRunResult, label: string, mark: IngestMark | undefined, batchStart?: number): void => {
        const succeeded = result.exitCode === 0 && !result.spawnError;
        const output = `${result.stdoutTail}\n${result.stderrTail}`;
        if (looksLikeRateLimited(output)) {
            rateLimited = true;
            failedRuns += 1;
            appendUnique(errors, describeFailure(label, result));
        }
        else if (!succeeded) {
            failedRuns += 1;
            appendUnique(errors, describeFailure(label, result));
        }
        else if (looksLikeAuthError(output)) {
            warnings.push(`[${label}] 输出包含鉴权相关告警，请检查 Cookie 有效期`);
        }
        const ingest = ingestStorage({
            storageRoot: config.storagePath,
            since: batchStart ?? startedAt,
            ...(batchStart !== undefined ? { modifiedSince: batchStart - 2000 } : {}),
            mark: succeeded ? mark : undefined,
        });
        upsertedCount += ingest.upsertedCount;
        downloadedMediaCount += ingest.newMediaFiles;
        appendUnique(warnings, ingest.warnings);
        appendUnique(errors, ingest.errors);
        if (ingest.skippedDeletedCount > 0) {
            warnings.push(`[${label}] 跳过已删除的推文 ${ingest.skippedDeletedCount} 条（本地墓碑记录）`);
        }
    };
    const runSourceInBatches = async (current: GalleryTarget, mark: IngestMark): Promise<void> => {
        const batchSize = Math.max(1, settings.batchSize);
        const hardLimit = settings.maxItems > 0 ? settings.maxItems : Number.MAX_SAFE_INTEGER;
        let batchesDone = 0;
        let itemsSeen = 0;
        let consecutiveFailures = 0;
        for (let start = 1; start <= hardLimit; start += batchSize) {
            if (batchesDone >= MAX_BATCHES_PER_SOURCE) {
                warnings.push(`[${current}] 已达到单来源批次数上限 ${MAX_BATCHES_PER_SOURCE}，本次停止该来源（可调大「每批条数」继续）`);
                break;
            }
            const range: RangeWindow = { start, end: Math.min(start + batchSize - 1, hardLimit) };
            const batchStartedAt = Date.now();
            const result = await runGalleryDlBatch(current, range, settings);
            collect(result, result.label, mark, batchStartedAt);
            const failed = Boolean(result.spawnError) || result.timedOut || result.exitCode !== 0;
            let batchItems = result.itemsSeen;
            if (!failed && batchItems < batchSize) {
                const probe = await countGalleryDlBatch(current, range, settings);
                if (!probe.spawnError && !probe.timedOut) {
                    batchItems = probe.itemsSeen;
                }
            }
            batchesDone += 1;
            itemsSeen += batchItems;
            updateSyncLockProgress(runId, { label: current, batchesDone, itemsSeen, batchSize });
            log.info(`${current} 第 ${batchesDone} 批 (${range.start}-${range.end}) 完成: 条目=${batchItems} 入库累计=${upsertedCount}`);
            if (rateLimited && settings.abortOnRateLimit) {
                warnings.push(`[${current}] 第 ${batchesDone} 批命中 429，已停止后续批次（本来源已入库 ${upsertedCount} 条，建议 30-60 分钟后再同步）`);
                break;
            }
            if (failed) {
                consecutiveFailures += 1;
                if (consecutiveFailures >= MAX_CONSECUTIVE_BATCH_FAILURES) {
                    warnings.push(`[${current}] 连续 ${consecutiveFailures} 批失败，已停止该来源（前面批次已入库 ${upsertedCount} 条）`);
                    break;
                }
            }
            else {
                consecutiveFailures = 0;
            }
            if (batchItems === 0) {
                log.info(`${current} 第 ${batchesDone} 批没有新条目，判定已到末尾`);
                break;
            }
            if (batchItems < batchSize)
                break;
            if (settings.maxItems > 0 && range.end >= settings.maxItems)
                break;
            const delay = randomDelayMs(settings);
            if (delay > 0) {
                log.info(`批间冷却 ${delay}ms 后再抓 ${current} 第 ${batchesDone + 1} 批`);
                await sleep(delay);
            }
        }
    };
    try {
        if (target === 'urls') {
            log.info(`开始抓取 ${urls.length} 条链接`);
            collect(await runGalleryDlUrls(urls, settings), `链接×${urls.length}`, undefined);
        }
        else {
            for (const [index, current] of targets.entries()) {
                if (index > 0) {
                    const delay = randomDelayMs(settings);
                    if (delay > 0) {
                        log.info(`来源间冷却 ${delay}ms 后再抓取 ${current}`);
                        await sleep(delay);
                    }
                }
                const mark: IngestMark = current === 'bookmark' ? { isBookmarked: true } : { isLiked: true };
                log.info(`开始抓取来源: ${current}（每批 ${settings.batchSize} 条）`);
                await runSourceInBatches(current, mark);
                if (rateLimited && settings.abortOnRateLimit) {
                    const rest = targets.slice(index + 1);
                    if (rest.length > 0) {
                        failedRuns += rest.length;
                        warnings.push(`[${current}] 命中 429，已跳过剩余来源 ${rest.join(', ')}，待冷却后重试`);
                        log.warn(`命中速率限制，跳过剩余来源: ${rest.join(', ')}`);
                    }
                    break;
                }
            }
        }
        const totalUnits = target === 'urls' ? 1 : targets.length;
        const status: SyncStatus = failedRuns === 0 ? 'success' : failedRuns >= totalUnits ? 'failed' : 'partial_error';
        const finishedAt = Date.now();
        finishSyncRun(runId, {
            status,
            finishedAt,
            durationMs: finishedAt - startedAt,
            upsertedCount,
            downloadedMediaCount,
            warnings,
            errors,
        });
        log.info(`同步结束: target=${target} status=${status} 入库=${upsertedCount} 新媒体=${downloadedMediaCount} 耗时=${finishedAt - startedAt}ms`);
    }
    catch (error) {
        const finishedAt = Date.now();
        errors.push(`同步任务异常终止: ${(error as Error).message}`);
        log.error('同步任务异常终止', (error as Error).stack ?? (error as Error).message);
        finishSyncRun(runId, {
            status: 'failed',
            finishedAt,
            durationMs: finishedAt - startedAt,
            upsertedCount,
            downloadedMediaCount,
            warnings,
            errors,
        });
    }
    finally {
        releaseSyncLock(runId);
    }
}
export function recoverInterruptedRuns(): void {
    const count = failStaleRuns(Date.now());
    if (count > 0) {
        log.warn(`收尾 ${count} 个被中断的同步任务（已标记为 failed）`);
    }
}
export function startSync(target: SyncTargetType): SyncTriggerResponse {
    const running = getSyncLock();
    if (running)
        throw new SyncBusyError(running);
    const startedAt = Date.now();
    const run = createSyncRun(target, startedAt);
    if (!acquireSyncLock({ runId: run.id, target, startedAt })) {
        throw new SyncBusyError(getSyncLock() as NonNullable<ReturnType<typeof getSyncLock>>);
    }
    log.info(`接受同步任务: target=${target} runId=${run.id}`);
    setImmediate(() => {
        void execute(run.id, target, startedAt);
    });
    return { runId: run.id, target, status: 'running', acceptedAt: startedAt };
}
export function startUrlSync(urls: string[]): SyncTriggerResponse {
    const running = getSyncLock();
    if (running)
        throw new SyncBusyError(running);
    const normalized = urls.map((url) => url.trim()).filter((url) => url.length > 0);
    if (normalized.length === 0)
        throw new Error('没有可同步的链接');
    const startedAt = Date.now();
    const run = createSyncRun('urls', startedAt);
    if (!acquireSyncLock({ runId: run.id, target: 'urls', startedAt })) {
        throw new SyncBusyError(getSyncLock() as NonNullable<ReturnType<typeof getSyncLock>>);
    }
    log.info(`接受链接同步任务: ${normalized.length} 条 runId=${run.id}`);
    setImmediate(() => {
        void execute(run.id, 'urls', startedAt, normalized);
    });
    return { runId: run.id, target: 'urls', status: 'running', acceptedAt: startedAt };
}
export function getSyncStatus(): SyncStatusResponse {
    const lock = getSyncLock();
    const recent = listSyncRuns(config.syncHistoryLimit);
    const latestFinished = getLatestFinishedRun();
    const response: SyncStatusResponse = {
        running: lock !== null,
        recent,
    };
    if (lock) {
        response.current = {
            runId: lock.runId,
            target: lock.target,
            startedAt: lock.startedAt,
            ...(lock.progress ? { progress: lock.progress } : {}),
        };
    }
    const lastSuccess = recent.find((run) => run.status === 'success');
    if (lastSuccess?.finishedAt)
        response.lastSuccessAt = lastSuccess.finishedAt;
    if (latestFinished && latestFinished.status !== 'success') {
        const message = latestFinished.errors[0];
        if (message)
            response.lastError = message;
    }
    return response;
}

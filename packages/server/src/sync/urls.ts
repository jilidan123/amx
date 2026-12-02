import type { ParsedSyncUrl } from '@amber-x/shared';
export const MAX_URLS_PER_REQUEST = 50;
const TWEET_ID_PATTERN = /^\d{6,25}$/;
const STATUS_PATTERN = /\/(?:[^/?#]+|i\/web)\/status\/(\d{6,25})(?:\/.*)?$/i;
const ALLOWED_HOSTS = new Set([
    'x.com',
    'www.x.com',
    'mobile.x.com',
    'twitter.com',
    'www.twitter.com',
    'mobile.twitter.com',
    'm.twitter.com',
]);
const LIST_PATH_PATTERN = /\/(?:i\/(?:bookmarks|history|lists|communities|events)|[^/]+\/(?:media|likes|tweets|with_replies|reposts|highlights|articles|following|followers|info|photo)|search|hashtag\/)/i;
export interface UrlParseResult {
    accepted: ParsedSyncUrl[];
    rejected: Array<{
        input: string;
        reason: string;
    }>;
}
function canonicalTweetUrl(tweetId: string): string {
    return `https://x.com/i/web/status/${tweetId}`;
}
function toCandidateUrl(input: string): URL | null {
    const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    try {
        return new URL(withScheme);
    }
    catch {
        return null;
    }
}
export function splitUrlInput(input: string | string[]): string[] {
    const lines = Array.isArray(input) ? input : input.split(/\r?\n/);
    const candidates: string[] = [];
    for (const line of lines) {
        const trimmedLine = line.trim();
        if (trimmedLine.length === 0 || trimmedLine.startsWith('#') || trimmedLine.startsWith('//')) {
            continue;
        }
        for (const piece of trimmedLine.split(/\s+/)) {
            if (piece.length > 0)
                candidates.push(piece);
        }
    }
    return candidates;
}
export function parseSyncUrlInput(input: string | string[]): UrlParseResult {
    const accepted: ParsedSyncUrl[] = [];
    const rejected: Array<{
        input: string;
        reason: string;
    }> = [];
    const seen = new Set<string>();
    for (const original of splitUrlInput(input)) {
        if (accepted.length >= MAX_URLS_PER_REQUEST) {
            rejected.push({ input: original, reason: `单次最多 ${MAX_URLS_PER_REQUEST} 条，其余已忽略` });
            continue;
        }
        if (TWEET_ID_PATTERN.test(original)) {
            const url = canonicalTweetUrl(original);
            if (!seen.has(url)) {
                seen.add(url);
                accepted.push({ original, url, tweetId: original });
            }
            continue;
        }
        const parsed = toCandidateUrl(original);
        if (!parsed) {
            rejected.push({ input: original, reason: '不是合法链接' });
            continue;
        }
        if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
            rejected.push({ input: original, reason: `仅支持 x.com / twitter.com 链接（收到 ${parsed.hostname}）` });
            continue;
        }
        const statusMatch = STATUS_PATTERN.exec(parsed.pathname);
        if (statusMatch?.[1]) {
            const tweetId = statusMatch[1];
            const url = canonicalTweetUrl(tweetId);
            if (!seen.has(url)) {
                seen.add(url);
                accepted.push({ original, url, tweetId });
            }
            continue;
        }
        if (LIST_PATH_PATTERN.test(parsed.pathname)) {
            const url = `https://x.com${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
            if (!seen.has(url)) {
                seen.add(url);
                accepted.push({ original, url });
            }
            continue;
        }
        rejected.push({ input: original, reason: '既不是推文链接也不是可抓取的列表链接' });
    }
    return { accepted, rejected };
}

import { MAX_TAG_LENGTH, MAX_TAGS_PER_TWEET } from '@amber-x/shared';
import type { AuthorSummary, TagCount } from '@amber-x/shared';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, withTransaction } from './index.js';
export function normalizeTag(raw: string): string | null {
    const cleaned = raw
        .replace(/^#+/, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (cleaned.length === 0)
        return null;
    return cleaned.length > MAX_TAG_LENGTH ? cleaned.slice(0, MAX_TAG_LENGTH) : cleaned;
}
export function normalizeTags(input: readonly string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of input) {
        if (typeof item !== 'string')
            continue;
        const tag = normalizeTag(item);
        if (!tag)
            continue;
        const key = tag.toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        result.push(tag);
        if (result.length >= MAX_TAGS_PER_TWEET)
            break;
    }
    return result;
}
export function setTweetTags(tweetId: string, tags: readonly string[], now: number): string[] {
    const normalized = normalizeTags(tags);
    return withTransaction((tx: DatabaseSync) => {
        tx.prepare('DELETE FROM tweet_tags WHERE tweet_id = ?').run(tweetId);
        const insert = tx.prepare('INSERT INTO tweet_tags (tweet_id, tag, created_at) VALUES (?, ?, ?) ' +
            'ON CONFLICT(tweet_id, tag) DO NOTHING');
        normalized.forEach((tag, index) => {
            insert.run(tweetId, tag, now + index);
        });
        return normalized;
    });
}
export function deleteTagsForTweet(tweetId: string): number {
    const result = getDb().prepare('DELETE FROM tweet_tags WHERE tweet_id = ?').run(tweetId);
    return Number(result.changes ?? 0);
}
export function listTagsForTweets(ids: readonly string[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    if (ids.length === 0)
        return map;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = getDb()
        .prepare(`SELECT tweet_id, tag FROM tweet_tags
        WHERE tweet_id IN (${placeholders})
        ORDER BY created_at ASC, tag ASC`)
        .all(...ids) as unknown as Array<{
        tweet_id: string;
        tag: string;
    }>;
    for (const row of rows) {
        const list = map.get(row.tweet_id);
        if (list)
            list.push(row.tag);
        else
            map.set(row.tweet_id, [row.tag]);
    }
    return map;
}
export function listTagCounts(limit = 200): TagCount[] {
    const rows = getDb()
        .prepare(`SELECT tag, COUNT(*) AS count
         FROM tweet_tags
        GROUP BY tag
        ORDER BY count DESC, tag ASC
        LIMIT ?`)
        .all(limit) as unknown as Array<{
        tag: string;
        count: number;
    }>;
    return rows.map((row) => ({ tag: row.tag, count: Number(row.count) }));
}
export function countDistinctTags(): number {
    const row = getDb().prepare('SELECT COUNT(DISTINCT tag) AS total FROM tweet_tags').get() as unknown as {
        total: number;
    } | undefined;
    return Number(row?.total ?? 0);
}
export function listAuthors(limit = 500): AuthorSummary[] {
    const rows = getDb()
        .prepare(`SELECT t.author_handle AS handle,
              (SELECT author_name FROM tweets n
                WHERE n.author_handle = t.author_handle
                ORDER BY n.saved_at DESC LIMIT 1) AS name,
              COUNT(*) AS count,
              SUM(t.is_bookmarked) AS bookmarkCount,
              SUM(t.is_liked) AS likeCount
         FROM tweets t
        GROUP BY t.author_handle
        ORDER BY count DESC, handle ASC
        LIMIT ?`)
        .all(limit) as unknown as Array<{
        handle: string;
        name: string | null;
        count: number;
        bookmarkCount: number | null;
        likeCount: number | null;
    }>;
    return rows.map((row) => ({
        handle: row.handle,
        name: row.name ?? row.handle,
        count: Number(row.count),
        bookmarkCount: Number(row.bookmarkCount ?? 0),
        likeCount: Number(row.likeCount ?? 0),
    }));
}

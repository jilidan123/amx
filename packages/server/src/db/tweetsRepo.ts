import type { ListTweetsResult, MediaItem, TweetDocument, TweetMediaFilter, TweetSortField, TweetSortOrder, TweetSourceFlag, } from '@amber-x/shared';
import { FILTER_CONDITION_MAP, SORT_COLUMN_MAP } from '@amber-x/shared';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, withTransaction } from './index.js';
import { ensureArray, safeParseJson, safeStringify } from '../lib/json.js';
import { listTagsForTweets } from './tagsRepo.js';
interface TweetRow {
    id: string;
    author_handle: string;
    author_name: string;
    author_avatar: string | null;
    content: string;
    created_at: number;
    saved_at: number;
    likes: number;
    retweets: number;
    is_liked: number;
    is_bookmarked: number;
    media_json: string;
}
function rowToDocument(row: TweetRow, tags: string[] = []): TweetDocument {
    const media = ensureArray<MediaItem>(safeParseJson<unknown>(row.media_json, []));
    const doc: TweetDocument = {
        id: row.id,
        authorHandle: row.author_handle,
        authorName: row.author_name,
        content: row.content,
        createdAt: row.created_at,
        savedAt: row.saved_at,
        media: media.filter((item) => item && typeof item.urlPath === 'string' && item.urlPath.length > 0),
        likes: row.likes,
        retweets: row.retweets,
        isLiked: row.is_liked === 1,
        isBookmarked: row.is_bookmarked === 1,
        tags,
    };
    if (row.author_avatar)
        doc.authorAvatar = row.author_avatar;
    return doc;
}
const UPSERT_SQL = `
INSERT INTO tweets (
  id, author_handle, author_name, author_avatar, content,
  created_at, saved_at, likes, retweets, is_liked, is_bookmarked, media_json
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  author_handle  = excluded.author_handle,
  author_name    = excluded.author_name,
  author_avatar  = COALESCE(excluded.author_avatar, tweets.author_avatar),
  content        = CASE WHEN excluded.content <> '' THEN excluded.content ELSE tweets.content END,
  likes          = MAX(tweets.likes, excluded.likes),
  retweets       = MAX(tweets.retweets, excluded.retweets),
  is_liked       = MAX(tweets.is_liked, excluded.is_liked),
  is_bookmarked  = MAX(tweets.is_bookmarked, excluded.is_bookmarked),
  media_json     = CASE WHEN excluded.media_json <> '[]' THEN excluded.media_json ELSE tweets.media_json END
`;
export function upsertTweets(documents: TweetDocument[], savedAt: number): number {
    if (documents.length === 0)
        return 0;
    return withTransaction((tx: DatabaseSync) => {
        const statement = tx.prepare(UPSERT_SQL);
        let affected = 0;
        for (const doc of documents) {
            statement.run(doc.id, doc.authorHandle, doc.authorName, doc.authorAvatar ?? null, doc.content, doc.createdAt, doc.savedAt || savedAt, doc.likes, doc.retweets, doc.isLiked ? 1 : 0, doc.isBookmarked ? 1 : 0, safeStringify(doc.media));
            affected += 1;
        }
        return affected;
    });
}
export interface ListQuery {
    filter: TweetSourceFlag;
    sortBy: TweetSortField;
    order: TweetSortOrder;
    tag?: string;
    author?: string;
    query?: string;
    mediaType?: TweetMediaFilter;
    limit: number;
    offset: number;
}
const MEDIA_TYPE_CONDITION_MAP: Record<Exclude<TweetMediaFilter, 'all'>, string> = {
    image: "EXISTS (SELECT 1 FROM json_each(tweets.media_json) WHERE json_extract(value, '$.type') = 'image')",
    video: "EXISTS (SELECT 1 FROM json_each(tweets.media_json) WHERE json_extract(value, '$.type') IN ('video', 'gif'))",
};
const TWEET_COLUMNS = `id, author_handle, author_name, author_avatar, content, created_at, saved_at,
                       likes, retweets, is_liked, is_bookmarked, media_json`;
function escapeLike(input: string): string {
    return input.replace(/[\\%_]/g, (char) => `\\${char}`);
}
export function listTweets(query: ListQuery): ListTweetsResult {
    const db = getDb();
    const conditions: string[] = [];
    const params: Array<string | number> = [];
    const sourceCondition = FILTER_CONDITION_MAP[query.filter];
    if (sourceCondition)
        conditions.push(sourceCondition);
    if (query.tag) {
        conditions.push('EXISTS (SELECT 1 FROM tweet_tags tt WHERE tt.tweet_id = tweets.id AND tt.tag = ?)');
        params.push(query.tag);
    }
    if (query.author) {
        conditions.push('tweets.author_handle = ? COLLATE NOCASE');
        params.push(query.author);
    }
    if (query.mediaType && query.mediaType !== 'all') {
        conditions.push(MEDIA_TYPE_CONDITION_MAP[query.mediaType]);
    }
    if (query.query) {
        const needle = `%${escapeLike(query.query)}%`;
        conditions.push("(tweets.content LIKE ? ESCAPE '\\' OR tweets.author_handle LIKE ? ESCAPE '\\' OR tweets.author_name LIKE ? ESCAPE '\\')");
        params.push(needle, needle, needle);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const column = SORT_COLUMN_MAP[query.sortBy];
    const direction = query.order === 'asc' ? 'ASC' : 'DESC';
    const rows = db
        .prepare(`SELECT ${TWEET_COLUMNS}
         FROM tweets
         ${where}
         ORDER BY ${column} ${direction}, id ${direction}
         LIMIT ? OFFSET ?`)
        .all(...params, query.limit, query.offset) as unknown as TweetRow[];
    const totalRow = db
        .prepare(`SELECT COUNT(*) AS total FROM tweets ${where}`)
        .get(...params) as unknown as {
        total: number;
    } | undefined;
    const total = Number(totalRow?.total ?? 0);
    const tagsByTweet = listTagsForTweets(rows.map((row) => row.id));
    return {
        items: rows.map((row) => rowToDocument(row, tagsByTweet.get(row.id) ?? [])),
        total,
        hasMore: query.offset + rows.length < total,
    };
}
export function countTweets(): number {
    const db = getDb();
    const row = db.prepare('SELECT COUNT(*) AS total FROM tweets').get() as unknown as {
        total: number;
    } | undefined;
    return Number(row?.total ?? 0);
}
export function getTweetById(id: string): TweetDocument | null {
    const db = getDb();
    const row = db
        .prepare(`SELECT ${TWEET_COLUMNS}
         FROM tweets WHERE id = ?`)
        .get(id) as unknown as TweetRow | undefined;
    if (!row)
        return null;
    return rowToDocument(row, listTagsForTweets([id]).get(id) ?? []);
}
export function deleteTweetRow(id: string): boolean {
    return withTransaction((tx: DatabaseSync) => {
        tx.prepare('DELETE FROM tweet_tags WHERE tweet_id = ?').run(id);
        const result = tx.prepare('DELETE FROM tweets WHERE id = ?').run(id);
        return Number(result.changes ?? 0) > 0;
    });
}

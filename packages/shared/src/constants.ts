import type { TweetMediaFilter, TweetSortField, TweetSortOrder, TweetSourceFlag, SyncTargetType, } from './types.js';
export const SORT_COLUMN_MAP: Record<TweetSortField, string> = {
    savedAt: 'saved_at',
    createdAt: 'created_at',
    likes: 'likes',
};
export const FILTER_CONDITION_MAP: Record<TweetSourceFlag, string | null> = {
    all: null,
    bookmark: 'is_bookmarked = 1',
    like: 'is_liked = 1',
};
export const TWEET_SORT_FIELDS: readonly TweetSortField[] = [
    'savedAt',
    'createdAt',
    'likes',
];
export const TWEET_SOURCE_FLAGS: readonly TweetSourceFlag[] = [
    'all',
    'bookmark',
    'like',
];
export const TWEET_SORT_ORDERS: readonly TweetSortOrder[] = ['desc', 'asc'];
export const TWEET_MEDIA_FILTERS: readonly TweetMediaFilter[] = ['all', 'image', 'video'];
export function isTweetMediaFilter(value: unknown): value is TweetMediaFilter {
    return (typeof value === 'string' && (TWEET_MEDIA_FILTERS as readonly string[]).includes(value));
}
export function isTweetSortOrder(value: unknown): value is TweetSortOrder {
    return (typeof value === 'string' && (TWEET_SORT_ORDERS as readonly string[]).includes(value));
}
export const SYNC_TARGETS: readonly SyncTargetType[] = [
    'bookmark',
    'like',
    'all',
    'urls',
];
export function isTweetSortField(value: unknown): value is TweetSortField {
    return (typeof value === 'string' &&
        (TWEET_SORT_FIELDS as readonly string[]).includes(value));
}
export function isTweetSourceFlag(value: unknown): value is TweetSourceFlag {
    return (typeof value === 'string' &&
        (TWEET_SOURCE_FLAGS as readonly string[]).includes(value));
}
export function isSyncTarget(value: unknown): value is SyncTargetType {
    return (typeof value === 'string' &&
        (SYNC_TARGETS as readonly string[]).includes(value));
}
export const MEDIA_URL_PREFIX = '/media/';

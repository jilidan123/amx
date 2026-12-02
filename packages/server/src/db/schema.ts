export const SCHEMA_STATEMENTS: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS tweets (
    id TEXT PRIMARY KEY,
    author_handle TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_avatar TEXT,
    content TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    saved_at INTEGER NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    retweets INTEGER NOT NULL DEFAULT 0,
    is_liked INTEGER NOT NULL DEFAULT 0,
    is_bookmarked INTEGER NOT NULL DEFAULT 0,
    media_json TEXT NOT NULL DEFAULT '[]'
  )`,
    'CREATE INDEX IF NOT EXISTS idx_tweets_saved_at ON tweets(saved_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_tweets_created_at ON tweets(created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_tweets_likes ON tweets(likes DESC)',
    'CREATE INDEX IF NOT EXISTS idx_tweets_is_liked ON tweets(is_liked, saved_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_tweets_is_bookmarked ON tweets(is_bookmarked, saved_at DESC)',
    `CREATE TABLE IF NOT EXISTS deleted_tweets (
    id TEXT PRIMARY KEY,
    deleted_at INTEGER NOT NULL
  )`,
    'CREATE INDEX IF NOT EXISTS idx_deleted_tweets_deleted_at ON deleted_tweets(deleted_at DESC)',
    `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
    'CREATE INDEX IF NOT EXISTS idx_settings_updated_at ON settings(updated_at DESC)',
    `CREATE TABLE IF NOT EXISTS tweet_tags (
    tweet_id TEXT NOT NULL,
    tag TEXT NOT NULL COLLATE NOCASE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (tweet_id, tag)
  )`,
    'CREATE INDEX IF NOT EXISTS idx_tweet_tags_tag ON tweet_tags(tag, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_tweet_tags_tweet ON tweet_tags(tweet_id, created_at ASC)',
    `CREATE TABLE IF NOT EXISTS sync_runs (
    id TEXT PRIMARY KEY,
    target TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    duration_ms INTEGER,
    upserted_count INTEGER NOT NULL DEFAULT 0,
    downloaded_media_count INTEGER NOT NULL DEFAULT 0,
    warnings_json TEXT NOT NULL DEFAULT '[]',
    errors_json TEXT NOT NULL DEFAULT '[]'
  )`,
    'CREATE INDEX IF NOT EXISTS idx_sync_runs_started_at ON sync_runs(started_at DESC)',
];

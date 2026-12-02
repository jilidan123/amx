export type TweetSourceFlag = 'all' | 'bookmark' | 'like';
export type TweetSortField = 'savedAt' | 'createdAt' | 'likes';
export type TweetSortOrder = 'desc' | 'asc';
export type MediaType = 'image' | 'video' | 'gif';
export type TweetMediaFilter = 'all' | 'image' | 'video';
export interface MediaItem {
    type: MediaType;
    urlPath: string;
    width?: number;
    height?: number;
    index?: number;
    posterPath?: string;
}
export interface TweetDocument {
    id: string;
    authorHandle: string;
    authorName: string;
    authorAvatar?: string;
    content: string;
    createdAt: number;
    savedAt: number;
    media: MediaItem[];
    likes: number;
    retweets: number;
    isLiked: boolean;
    isBookmarked: boolean;
    tags: string[];
}
export type SyncTargetType = 'bookmark' | 'like' | 'all' | 'urls';
export type SyncStatus = 'running' | 'success' | 'partial_error' | 'failed';
export interface SyncRunRecord {
    id: string;
    target: SyncTargetType;
    status: SyncStatus;
    startedAt: number;
    finishedAt?: number;
    durationMs?: number;
    upsertedCount: number;
    downloadedMediaCount: number;
    warnings: string[];
    errors: string[];
}
export interface ListTweetsParams {
    filter?: TweetSourceFlag;
    sortBy?: TweetSortField;
    order?: TweetSortOrder;
    tag?: string;
    author?: string;
    query?: string;
    mediaType?: TweetMediaFilter;
    limit?: number;
    offset?: number;
}
export interface ListTweetsResult {
    items: TweetDocument[];
    total: number;
    hasMore: boolean;
}
export interface SyncProgress {
    label: string;
    batchesDone: number;
    itemsSeen: number;
    batchSize: number;
}
export interface SyncStatusResponse {
    running: boolean;
    current?: {
        runId: string;
        target: SyncTargetType;
        startedAt: number;
        progress?: SyncProgress;
    };
    recent: SyncRunRecord[];
    lastSuccessAt?: number;
    lastError?: string;
}
export interface SyncTriggerResponse {
    runId: string;
    target: SyncTargetType;
    status: SyncStatus;
    acceptedAt: number;
}
export interface HealthResponse {
    status: 'ok';
    uptimeMs: number;
    tweetCount: number;
    syncRunning: boolean;
}
export interface DeleteTweetResult {
    deleted: boolean;
    id: string;
    removedMetadataFiles: number;
    removedMediaFiles: number;
    tombstoneAt: number;
}
export interface DeletedTweetEntry {
    id: string;
    deletedAt: number;
}
export interface DeletedTweetsResponse {
    items: DeletedTweetEntry[];
    total: number;
}
export interface ClearDeletedResult {
    cleared: number;
}
export interface GalleryDlSettings {
    retries: number;
    httpTimeout: number;
    sleepRequest: string;
    sleepItem: string;
    abortAfterSkips: number;
    maxItems: number;
    batchSize: number;
    abortOnRateLimit: boolean;
    targetDelayMinMs: number;
    targetDelayMaxMs: number;
}
export type GalleryDlSettingKey = keyof GalleryDlSettings;
export const GALLERY_DL_SETTING_KEYS: readonly GalleryDlSettingKey[] = [
    'retries',
    'httpTimeout',
    'sleepRequest',
    'sleepItem',
    'abortAfterSkips',
    'maxItems',
    'batchSize',
    'abortOnRateLimit',
    'targetDelayMinMs',
    'targetDelayMaxMs',
];
export interface CookiesStatus {
    configured: boolean;
    updatedAt?: number;
    bytes?: number;
    lineCount?: number;
    authTokenPresent: boolean;
    ct0Present: boolean;
    maskedPreview?: string;
}
export interface AppSettingsResponse {
    galleryDl: GalleryDlSettings;
    cookies: CookiesStatus;
    overriddenKeys: GalleryDlSettingKey[];
    galleryDlBinary: string;
    galleryDlConfigPath: string;
    cookiesPath: string;
    storagePath: string;
}
export interface UpdateSettingsRequest {
    galleryDl?: Partial<GalleryDlSettings>;
}
export interface SaveCookiesRequest {
    content: string;
}
export interface SaveCookiesResponse {
    cookies: CookiesStatus;
}
export interface ParsedSyncUrl {
    original: string;
    url: string;
    tweetId?: string;
}
export interface UrlSyncResponse {
    accepted: number;
    urls: ParsedSyncUrl[];
    rejected: Array<{
        input: string;
        reason: string;
    }>;
    run: SyncTriggerResponse;
}
export const DEFAULT_PAGE_SIZE = 30;
export const MAX_PAGE_SIZE = 100;
export const MAX_TAG_LENGTH = 24;
export const MAX_TAGS_PER_TWEET = 20;
export interface TagCount {
    tag: string;
    count: number;
}
export interface TagsResponse {
    items: TagCount[];
    total: number;
}
export interface AuthorSummary {
    handle: string;
    name: string;
    count: number;
    bookmarkCount: number;
    likeCount: number;
}
export interface AuthorsResponse {
    items: AuthorSummary[];
    total: number;
}
export interface UpdateTweetTagsRequest {
    tags: string[];
}
export interface UpdateTweetTagsResponse {
    id: string;
    tags: string[];
}
export interface BackupManifest {
    app: 'amber-x';
    formatVersion: number;
    exportedAt: string;
    tweets: number;
    storageBytes: number;
    storageFiles: number;
    archiveBytes: number;
    includesCookies: boolean;
}
export interface BackupEntry {
    name: string;
    bytes: number;
    files: number;
    createdAt: number;
}
export interface BackupStatusResponse {
    tarAvailable: boolean;
    syncRunning: boolean;
    backupDir: string;
    current: {
        tweets: number;
        storageBytes: number;
        storageFiles: number;
        dbBytes: number;
        archivePresent: boolean;
        cookiesPresent: boolean;
    };
    snapshots: BackupEntry[];
}
export interface BackupImportResult {
    ok: boolean;
    tweets: number;
    storageBytes: number;
    storageFiles: number;
    restoredCookies: boolean;
    snapshotPath: string;
    exportedAt: string;
    warnings: string[];
}

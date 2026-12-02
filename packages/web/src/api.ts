import type { AppSettingsResponse, AuthorsResponse, BackupImportResult, BackupStatusResponse, CookiesStatus, DeleteTweetResult, GalleryDlSettings, ListTweetsParams, ListTweetsResult, SaveCookiesResponse, SyncStatusResponse, SyncTargetType, SyncTriggerResponse, TagsResponse, UpdateTweetTagsResponse, UrlSyncResponse, } from '@amber-x/shared';
export interface SettingsResponse extends AppSettingsResponse {
    warnings?: string[];
    galleryDlBinaryConfigured?: boolean;
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(path, init);
    if (!response.ok) {
        const detail = await response.text().catch(() => '');
        let message = `${response.status} ${response.statusText}`;
        try {
            const parsed = JSON.parse(detail) as {
                message?: string;
                error?: string;
            };
            if (parsed.message)
                message = parsed.message;
            else if (parsed.error)
                message = parsed.error;
        }
        catch {
            if (detail)
                message = `${message} — ${detail}`;
        }
        throw new Error(message);
    }
    return (await response.json()) as T;
}
function jsonInit(method: string, body: unknown): RequestInit {
    return {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    };
}
export function fetchTweets(params: ListTweetsParams): Promise<ListTweetsResult> {
    const search = new URLSearchParams();
    if (params.filter)
        search.set('filter', params.filter);
    if (params.sortBy)
        search.set('sortBy', params.sortBy);
    if (params.order)
        search.set('order', params.order);
    if (params.tag)
        search.set('tag', params.tag);
    if (params.author)
        search.set('author', params.author);
    if (params.query)
        search.set('q', params.query);
    if (params.mediaType && params.mediaType !== 'all')
        search.set('media', params.mediaType);
    if (typeof params.limit === 'number')
        search.set('limit', String(params.limit));
    if (typeof params.offset === 'number')
        search.set('offset', String(params.offset));
    return request<ListTweetsResult>(`/api/tweets?${search.toString()}`);
}
export function fetchTags(): Promise<TagsResponse> {
    return request<TagsResponse>('/api/tags');
}
export function fetchAuthors(): Promise<AuthorsResponse> {
    return request<AuthorsResponse>('/api/authors');
}
export function updateTweetTags(id: string, tags: string[]): Promise<UpdateTweetTagsResponse> {
    return request<UpdateTweetTagsResponse>(`/api/tweets/${id}/tags`, jsonInit('PUT', { tags }));
}
export function removeTweetTag(id: string, tag: string): Promise<UpdateTweetTagsResponse> {
    return request<UpdateTweetTagsResponse>(`/api/tweets/${id}/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' });
}
export function triggerSync(target: SyncTargetType = 'all'): Promise<SyncTriggerResponse> {
    return request<SyncTriggerResponse>('/api/sync', jsonInit('POST', { target }));
}
export function fetchSyncStatus(): Promise<SyncStatusResponse> {
    return request<SyncStatusResponse>('/api/sync/status');
}
export function syncUrls(urls: string): Promise<UrlSyncResponse> {
    return request<UrlSyncResponse>('/api/sync/urls', jsonInit('POST', { urls }));
}
export function deleteTweet(id: string): Promise<DeleteTweetResult> {
    return request<DeleteTweetResult>(`/api/tweets/${id}`, { method: 'DELETE' });
}
export function fetchSettings(): Promise<SettingsResponse> {
    return request<SettingsResponse>('/api/settings');
}
export function updateSettings(patch: Partial<GalleryDlSettings>): Promise<SettingsResponse> {
    return request<SettingsResponse>('/api/settings', jsonInit('PUT', { galleryDl: patch }));
}
export function resetSettings(): Promise<SettingsResponse> {
    return request<SettingsResponse>('/api/settings/reset', { method: 'POST' });
}
export function saveCookies(content: string): Promise<SaveCookiesResponse> {
    return request<SaveCookiesResponse>('/api/settings/cookies', jsonInit('PUT', { content }));
}
export function clearCookies(): Promise<{
    cookies: CookiesStatus;
}> {
    return request<{
        cookies: CookiesStatus;
    }>('/api/settings/cookies', { method: 'DELETE' });
}
export function fetchBackupStatus(): Promise<BackupStatusResponse> {
    return request<BackupStatusResponse>('/api/backup/status');
}
export async function exportBackup(includeCookies: boolean): Promise<{
    blob: Blob;
    fileName: string;
}> {
    const response = await fetch(`/api/backup/export?cookies=${includeCookies ? '1' : '0'}`);
    if (!response.ok) {
        const detail = await response.text().catch(() => '');
        let message = `${response.status} ${response.statusText}`;
        try {
            const parsed = JSON.parse(detail) as {
                message?: string;
            };
            if (parsed.message)
                message = parsed.message;
        }
        catch {
            if (detail)
                message = detail;
        }
        throw new Error(message);
    }
    const disposition = response.headers.get('content-disposition') ?? '';
    const matched = /filename="?([^";]+)"?/.exec(disposition);
    return {
        blob: await response.blob(),
        fileName: matched?.[1] ?? 'amber-x-backup.tar.gz',
    };
}
export function importBackup(file: File, restoreCookies: boolean): Promise<BackupImportResult> {
    return request<BackupImportResult>(`/api/backup/import?cookies=${restoreCookies ? '1' : '0'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/gzip' },
        body: file,
    });
}
export function deleteBackupSnapshot(name: string): Promise<{
    ok: boolean;
}> {
    return request<{
        ok: boolean;
    }>(`/api/backup/snapshots/${encodeURIComponent(name)}`, {
        method: 'DELETE',
    });
}

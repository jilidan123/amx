<script setup lang="ts">
import type { AuthorSummary, MediaItem, SyncTargetType, TagCount, TweetDocument, TweetMediaFilter, TweetSortField, TweetSortOrder, TweetSourceFlag, } from '@amber-x/shared';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Lightbox from './components/Lightbox.vue';
import SettingsView from './components/SettingsView.vue';
import TweetCard from './components/TweetCard.vue';
import { deleteTweet, fetchAuthors, fetchSyncStatus, fetchTags, fetchTweets, triggerSync, updateTweetTags, } from './api';
import { formatAbsolute, formatRelative } from './utils/format';
const PAGE_SIZE = 30;
type AppView = 'feed' | 'account' | 'settings';
const view = ref<AppView>('feed');
const items = ref<TweetDocument[]>([]);
const total = ref(0);
const hasMore = ref(false);
const loading = ref(false);
const error = ref<string | null>(null);
const filter = ref<TweetSourceFlag>('all');
const sortBy = ref<TweetSortField>('savedAt');
const order = ref<TweetSortOrder>('desc');
const activeTag = ref<string | null>(null);
const activeAuthor = ref<string | null>(null);
const mediaType = ref<TweetMediaFilter>('all');
const searchInput = ref('');
const activeSearch = ref('');
let searchTimer: number | null = null;
const tagOptions = ref<TagCount[]>([]);
const authorOptions = ref<AuthorSummary[]>([]);
const syncStatus = ref<Awaited<ReturnType<typeof fetchSyncStatus>> | null>(null);
const syncing = ref(false);
const lightbox = ref<{
    media: MediaItem[];
    index: number;
    caption: string;
} | null>(null);
const pendingDelete = ref<TweetDocument | null>(null);
const deleting = ref(false);
const notice = ref<string | null>(null);
let noticeTimer: number | null = null;
const sentinel = ref<HTMLElement | null>(null);
const searchBox = ref<HTMLInputElement | null>(null);
let observer: IntersectionObserver | null = null;
let pollTimer: number | null = null;
let wasRunning = false;
const filterTabs: Array<{
    value: TweetSourceFlag;
    label: string;
}> = [
    { value: 'all', label: '全部' },
    { value: 'bookmark', label: '书签' },
    { value: 'like', label: '喜爱' },
];
const sortOptions: Array<{
    value: TweetSortField;
    label: string;
}> = [
    { value: 'savedAt', label: '收藏时间' },
    { value: 'createdAt', label: '发布时间' },
    { value: 'likes', label: '点赞热度' },
];
const mediaTabs: Array<{
    value: TweetMediaFilter;
    label: string;
}> = [
    { value: 'all', label: '全部' },
    { value: 'image', label: '图片' },
    { value: 'video', label: '视频' },
];
const hasActiveFilter = computed(() => activeTag.value !== null ||
    activeAuthor.value !== null ||
    activeSearch.value.length > 0 ||
    mediaType.value !== 'all' ||
    filter.value !== 'all');
const activeFilterText = computed(() => {
    const parts: string[] = [];
    if (filter.value === 'bookmark')
        parts.push('书签');
    if (filter.value === 'like')
        parts.push('喜爱');
    if (mediaType.value === 'image')
        parts.push('只看图片');
    if (mediaType.value === 'video')
        parts.push('只看视频');
    if (activeAuthor.value)
        parts.push(`@${activeAuthor.value}`);
    if (activeTag.value)
        parts.push(`#${activeTag.value}`);
    if (activeSearch.value)
        parts.push(`“${activeSearch.value}”`);
    return parts.join(' · ');
});
function onSearchInput(): void {
    if (searchTimer !== null)
        window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
        searchTimer = null;
        commitSearch();
    }, 250);
}
function commitSearch(): void {
    const next = searchInput.value.trim();
    if (next === activeSearch.value)
        return;
    activeSearch.value = next;
}
function clearSearch(): void {
    if (searchTimer !== null) {
        window.clearTimeout(searchTimer);
        searchTimer = null;
    }
    searchInput.value = '';
    activeSearch.value = '';
}
function toggleOrder(): void {
    order.value = order.value === 'desc' ? 'asc' : 'desc';
}
async function refreshFacets(): Promise<void> {
    try {
        const [tags, authors] = await Promise.all([fetchTags(), fetchAuthors()]);
        tagOptions.value = tags.items;
        authorOptions.value = authors.items;
    }
    catch {
    }
}
function clearFilters(): void {
    filter.value = 'all';
    activeTag.value = null;
    activeAuthor.value = null;
    mediaType.value = 'all';
    clearSearch();
}
const isEmpty = computed(() => !loading.value && items.value.length === 0);
const lastSuccessText = computed(() => {
    const ts = syncStatus.value?.lastSuccessAt;
    return ts ? `${formatRelative(ts)}（${formatAbsolute(ts)}）` : '尚未成功同步';
});
const progressText = computed(() => {
    const progress = syncStatus.value?.current?.progress;
    if (!progress)
        return '';
    return `${progress.label} 第 ${progress.batchesDone} 批 · 已处理 ${progress.itemsSeen} 条 · 每批 ${progress.batchSize} 条`;
});
async function load(reset: boolean): Promise<void> {
    if (loading.value)
        return;
    loading.value = true;
    error.value = null;
    try {
        const offset = reset ? 0 : items.value.length;
        const result = await fetchTweets({
            filter: filter.value,
            sortBy: sortBy.value,
            order: order.value,
            tag: activeTag.value ?? undefined,
            author: activeAuthor.value ?? undefined,
            query: activeSearch.value || undefined,
            mediaType: mediaType.value,
            limit: PAGE_SIZE,
            offset,
        });
        if (reset) {
            items.value = result.items;
        }
        else {
            const seen = new Set(items.value.map((item) => item.id));
            items.value = [...items.value, ...result.items.filter((item) => !seen.has(item.id))];
        }
        total.value = result.total;
        hasMore.value = result.hasMore;
    }
    catch (cause) {
        error.value = `列表加载失败：${(cause as Error).message}`;
    }
    finally {
        loading.value = false;
    }
}
function schedulePoll(): void {
    if (pollTimer !== null)
        return;
    pollTimer = window.setTimeout(() => {
        pollTimer = null;
        void refreshSyncStatus();
    }, 1500);
}
async function refreshSyncStatus(): Promise<void> {
    try {
        const status = await fetchSyncStatus();
        syncStatus.value = status;
        if (status.running) {
            syncing.value = true;
            schedulePoll();
        }
        else {
            syncing.value = false;
            if (wasRunning)
                await load(true);
        }
        wasRunning = status.running;
    }
    catch (cause) {
        error.value = `同步状态获取失败：${(cause as Error).message}`;
    }
}
async function startSync(target: SyncTargetType = 'all'): Promise<void> {
    if (syncing.value)
        return;
    error.value = null;
    syncing.value = true;
    wasRunning = true;
    try {
        await triggerSync(target);
        schedulePoll();
    }
    catch (cause) {
        syncing.value = false;
        wasRunning = false;
        error.value = `同步触发失败：${(cause as Error).message}`;
    }
}
function openLightbox(payload: {
    tweet: TweetDocument;
    index: number;
}): void {
    lightbox.value = {
        media: payload.tweet.media,
        index: payload.index,
        caption: payload.tweet.content.slice(0, 240),
    };
}
function navigateLightbox(delta: number): void {
    if (!lightbox.value)
        return;
    const length = lightbox.value.media.length;
    lightbox.value = {
        ...lightbox.value,
        index: (lightbox.value.index + delta + length) % length,
    };
}
watch([filter, sortBy, order, activeTag, activeAuthor, activeSearch, mediaType], () => {
    void load(true);
});
async function handleUpdateTags(payload: {
    tweet: TweetDocument;
    tags: string[];
}): Promise<void> {
    const previous = items.value;
    items.value = items.value.map((item) => item.id === payload.tweet.id ? { ...item, tags: payload.tags } : item);
    try {
        const result = await updateTweetTags(payload.tweet.id, payload.tags);
        items.value = items.value.map((item) => item.id === payload.tweet.id ? { ...item, tags: result.tags } : item);
        await refreshFacets();
    }
    catch (cause) {
        items.value = previous;
        error.value = `标签保存失败：${(cause as Error).message}`;
    }
}
function showNotice(text: string): void {
    notice.value = text;
    if (noticeTimer !== null)
        window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
        notice.value = null;
        noticeTimer = null;
    }, 5000);
}
function askDelete(tweet: TweetDocument): void {
    if (deleting.value)
        return;
    pendingDelete.value = tweet;
}
function cancelDelete(): void {
    if (deleting.value)
        return;
    pendingDelete.value = null;
}
async function confirmDelete(): Promise<void> {
    const target = pendingDelete.value;
    if (!target || deleting.value)
        return;
    deleting.value = true;
    try {
        const result = await deleteTweet(target.id);
        items.value = items.value.filter((item) => item.id !== target.id);
        total.value = Math.max(0, total.value - 1);
        pendingDelete.value = null;
        await refreshFacets();
        showNotice(`已删除 @${target.authorHandle} 的推文（媒体 ${result.removedMediaFiles} 个 / 元数据 ${result.removedMetadataFiles} 个），同步不会再抓回`);
    }
    catch (cause) {
        error.value = `删除失败：${(cause as Error).message}`;
    }
    finally {
        deleting.value = false;
    }
}
function openView(next: Exclude<AppView, 'feed'>): void {
    view.value = next;
    pendingDelete.value = null;
}
function openAccount(): void {
    openView('account');
}
function openSettings(): void {
    openView('settings');
}
function handleSyncStarted(payload: {
    count: number;
}): void {
    syncing.value = true;
    wasRunning = true;
    showNotice(`已提交 ${payload.count} 条链接，抓取完成后时间线会自动刷新`);
    schedulePoll();
}
function handleCookiesChanged(): void {
    void refreshSyncStatus();
}
function handleDataImported(): void {
    items.value = [];
    total.value = 0;
    hasMore.value = false;
    void load(true);
    void refreshSyncStatus();
    void refreshFacets();
    showNotice('数据已导入，时间线已重新加载');
}
onMounted(() => {
    void load(true);
    void refreshSyncStatus();
    void refreshFacets();
    window.addEventListener('keydown', onGlobalKeydown);
    observer = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && hasMore.value && !loading.value)
            void load(false);
    }, { rootMargin: '320px 0px' });
    if (sentinel.value)
        observer.observe(sentinel.value);
});
watch(view, async (next) => {
    if (next !== 'feed')
        return;
    await nextTick();
    observer?.disconnect();
    if (sentinel.value)
        observer?.observe(sentinel.value);
});
onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    window.removeEventListener('keydown', onGlobalKeydown);
    if (pollTimer !== null)
        window.clearTimeout(pollTimer);
    if (noticeTimer !== null)
        window.clearTimeout(noticeTimer);
    if (searchTimer !== null)
        window.clearTimeout(searchTimer);
});
function onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey)
        return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || target?.isContentEditable)
        return;
    if (view.value !== 'feed')
        return;
    event.preventDefault();
    searchBox.value?.focus();
}
</script>

<template>
  <div class="min-h-full pb-16">
    
    <header class="sticky top-0 z-30 border-b border-x-border bg-x-black/85 backdrop-blur-md">
      <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <div class="flex items-baseline gap-2">
          <h1 class="text-xl font-extrabold tracking-tight text-x-text">amber-x</h1>
          <span class="text-[12px] text-x-muted">本地推文归档</span>
        </div>

        




        <nav class="flex items-center gap-0.5 rounded-full border border-x-border p-0.5">
          <button
            type="button"
            class="rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors"
            :class="view === 'feed' ? 'bg-x-text text-black' : 'text-x-muted hover:bg-white/5 hover:text-x-text'"
            @click="view = 'feed'"
          >
            时间线
          </button>
          <span
            v-if="view !== 'feed'"
            class="rounded-full bg-x-text px-3 py-1.5 text-[13px] font-medium text-black"
          >
            {{ view === 'account' ? '账号' : '设置' }}
          </span>
        </nav>

        <div class="ml-auto flex items-center gap-3">
          



          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors"
            :class="view === 'account' ? 'border-x-accent/60 bg-x-accent/15 text-x-accent' : 'border-x-border text-x-muted hover:bg-white/5 hover:text-x-text'"
            @click="openAccount"
          >
            <svg viewBox="0 0 24 24" class="h-4 w-4 fill-current" aria-hidden="true">
              <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z" />
            </svg>
            <span class="hidden sm:inline">账号</span>
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors"
            :class="view === 'settings' ? 'border-x-accent/60 bg-x-accent/15 text-x-accent' : 'border-x-border text-x-muted hover:bg-white/5 hover:text-x-text'"
            @click="openSettings"
          >
            <svg viewBox="0 0 24 24" class="h-4 w-4 fill-current" aria-hidden="true">
              <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm9 4a9 9 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a9 9 0 0 0-2.2-1.3L15.9 3h-3.8l-.4 2.4a9 9 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a9 9 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a9 9 0 0 0 2.2 1.3l.4 2.4h3.8l.4-2.4a9 9 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.07-.43.1-.86.1-1.3z" />
            </svg>
            <span class="hidden sm:inline">设置</span>
          </button>
          <span class="hidden text-[12px] text-x-muted lg:inline">
            上次成功同步：{{ lastSuccessText }}
          </span>
          
          <button
            v-if="view === 'feed'"
            type="button"
            class="inline-flex items-center gap-2 rounded-full bg-x-accent px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-x-accent-soft disabled:cursor-not-allowed disabled:opacity-55"
            :disabled="syncing"
            @click="startSync('all')"
          >
            
            <svg
              viewBox="0 0 24 24"
              class="h-4 w-4 fill-current"
              :class="syncing ? 'animate-spin' : ''"
              aria-hidden="true"
            >
              <path
                d="M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"
              />
            </svg>
            {{ syncing ? '同步中…' : '立即同步' }}
          </button>
        </div>
      </div>
    </header>

    
    <main v-if="view === 'feed'" class="mx-auto max-w-7xl px-4 sm:px-6">
      <div class="border-b border-x-border/70 py-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="relative min-w-[200px] flex-1 sm:max-w-sm">
            <svg
              viewBox="0 0 24 24"
              class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 fill-current text-x-muted"
              aria-hidden="true"
            >
              <path
                d="M10 2a8 8 0 105.293 14.293l4.707 4.707 1.414-1.414-4.707-4.707A8 8 0 0010 2zm0 2a6 6 0 110 12 6 6 0 010-12z"
              />
            </svg>
            




            <input
              ref="searchBox"
              v-model="searchInput"
              type="search"
              placeholder="搜索正文 / 作者，按 / 聚焦"
              class="w-full rounded-full border border-x-border bg-x-black py-1.5 pl-9 pr-9 text-[13px] text-x-text placeholder:text-x-muted/70 outline-none transition-colors focus:border-x-accent"
              @input="onSearchInput"
              @keydown.enter.prevent="commitSearch"
              @keydown.esc="clearSearch"
            />
            
            <button
              v-if="searchInput.length > 0"
              type="button"
              class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-x-muted transition-colors hover:text-x-like"
              title="清空搜索"
              @click="clearSearch"
            >
              <svg viewBox="0 0 24 24" class="h-3 w-3 fill-current" aria-hidden="true">
                <path d="M18.3 5.7L12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3z" />
              </svg>
            </button>
          </div>

          <div class="flex rounded-full border border-x-border p-0.5">
            



            <button
              v-for="tab in filterTabs"
              :key="tab.value"
              type="button"
              class="rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors"
              :class="
                filter === tab.value
                  ? 'bg-x-text text-black'
                  : 'text-x-muted hover:bg-white/5 hover:text-x-text'
              "
              @click="filter = tab.value"
            >
              {{ tab.label }}
            </button>
          </div>

          <label class="inline-flex items-center gap-2 text-[13px] text-x-muted">
            排序
            
            <select
              v-model="sortBy"
              class="rounded-full border border-x-border bg-x-black px-3 py-1.5 text-[13px] text-x-text outline-none focus:border-x-accent"
            >
              
              <option v-for="option in sortOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </label>

          
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border border-x-border px-3 py-1.5 text-[13px] font-medium text-x-text transition-colors hover:border-x-accent/60 hover:text-x-accent"
            :title="order === 'desc' ? '当前：新→旧，点击切换为正序' : '当前：旧→新，点击切换为逆序'"
            @click="toggleOrder"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-3.5 w-3.5 fill-current transition-transform duration-200"
              :class="order === 'asc' ? 'rotate-180' : ''"
              aria-hidden="true"
            >
              <path d="M12 3l6 7h-4v8h-4V10H6l6-7z" />
            </svg>
            {{ order === 'desc' ? '逆序 新→旧' : '正序 旧→新' }}
          </button>

          <label class="inline-flex items-center gap-2 text-[13px] text-x-muted">
            作者
            



            <select
              v-model="activeAuthor"
              class="max-w-[190px] rounded-full border border-x-border bg-x-black px-3 py-1.5 text-[13px] text-x-text outline-none focus:border-x-accent"
            >
              <option :value="null">全部作者</option>
              <option v-for="author in authorOptions" :key="author.handle" :value="author.handle">
                {{ author.name }} @{{ author.handle }}（{{ author.count }}）
              </option>
            </select>
          </label>

          <div class="flex rounded-full border border-x-border p-0.5">
            
            <button
              v-for="tab in mediaTabs"
              :key="tab.value"
              type="button"
              class="rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors"
              :class="
                mediaType === tab.value
                  ? 'bg-x-accent/15 text-x-accent'
                  : 'text-x-muted hover:bg-white/5 hover:text-x-text'
              "
              :title="
                tab.value === 'video'
                  ? '只显示含视频（含动图）的推文'
                  : tab.value === 'image'
                    ? '只显示含图片的推文'
                    : '不限制媒体类型'
              "
              @click="mediaType = tab.value"
            >
              {{ tab.label }}
            </button>
          </div>

          <span class="ml-auto text-[12px] text-x-muted">共 {{ total }} 条</span>
        </div>

        <div class="mt-2.5 flex items-center gap-2">
          <span class="shrink-0 text-[12px] text-x-muted">标签</span>
          <div class="flex flex-1 items-center gap-1.5 overflow-x-auto pb-1">
            
            <button
              type="button"
              class="shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors"
              :class="
                activeTag === null
                  ? 'border-transparent bg-x-text text-black'
                  : 'border-x-border text-x-muted hover:border-x-accent/50 hover:text-x-text'
              "
              @click="activeTag = null"
            >
              全部
            </button>
            
            <button
              v-for="tag in tagOptions"
              :key="tag.tag"
              type="button"
              class="shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors"
              :class="
                activeTag === tag.tag
                  ? 'border-transparent bg-x-accent text-black'
                  : 'border-x-border text-x-muted hover:border-x-accent/50 hover:text-x-text'
              "
              @click="activeTag = activeTag === tag.tag ? null : tag.tag"
            >
              #{{ tag.tag }}
              <span class="ml-0.5 text-[11px] opacity-70">{{ tag.count }}</span>
            </button>
            <span v-if="tagOptions.length === 0" class="text-[12px] text-x-muted">
              还没有标签，在卡片底部点「加标签」即可创建
            </span>
          </div>
          
          <button
            v-if="hasActiveFilter"
            type="button"
            class="shrink-0 rounded-full border border-x-border px-2.5 py-1 text-[12px] text-x-muted transition-colors hover:border-x-like/60 hover:text-x-like"
            @click="clearFilters"
          >
            清除筛选
          </button>
        </div>

        <p v-if="hasActiveFilter" class="mt-2 text-[12px] text-x-muted">
          当前筛选：<span class="font-medium text-x-accent">{{ activeFilterText }}</span>
        </p>
      </div>

      
      <div
        v-if="syncStatus?.lastError"
        class="mt-3 rounded-xl border border-x-like/40 bg-x-like/10 px-3.5 py-2.5 text-[13px] leading-relaxed text-x-like"
      >
        <strong class="font-semibold">同步异常：</strong>{{ syncStatus.lastError }}
      </div>

      
      <div
        v-if="syncing && progressText"
        class="mt-3 rounded-xl border border-x-accent/30 bg-x-surface px-3.5 py-2.5 text-[13px] text-x-accent"
      >
        分批同步中：{{ progressText }}（每批抓完立即入库，中途失败不会丢掉已完成的部分）
      </div>

      
      <div
        v-if="error"
        class="mt-3 rounded-xl border border-x-border bg-x-surface px-3.5 py-2.5 text-[13px] text-x-text"
      >
        {{ error }}
      </div>

      
      <div
        v-if="notice"
        class="mt-3 rounded-xl border border-x-accent/40 bg-x-accent/10 px-3.5 py-2.5 text-[13px] text-x-accent"
      >
        {{ notice }}
      </div>

      
      <div v-if="isEmpty" class="flex flex-col items-center justify-center py-24 text-center">
        <p class="text-[15px] font-semibold text-x-text">
          {{ hasActiveFilter ? '没有符合条件的推文' : '这里还没有推文' }}
        </p>
        <p class="mt-1.5 max-w-md text-[13px] leading-relaxed text-x-muted">
          <template v-if="hasActiveFilter">
            当前筛选：<span class="text-x-accent">{{ activeFilterText }}</span
            >。<button
              type="button"
              class="underline decoration-dotted underline-offset-2 hover:text-x-text"
              @click="clearFilters"
            >
              清除筛选
            </button>
            后再看看。
          </template>
          <template v-else>
            请先在宿主机挂载的 <code class="text-x-accent">config/cookies.txt</code> 中放置有效的
            X Cookie，然后点击右上角「立即同步」触发首次增量归档。
          </template>
        </p>
      </div>

      




      <div class="masonry mt-4 columns-1 sm:columns-2 xl:columns-3 2xl:columns-4">
        <TweetCard
          v-for="tweet in items"
          :key="tweet.id"
          :tweet="tweet"
          :tag-suggestions="tagOptions.map((tag) => tag.tag)"
          @open-media="openLightbox"
          @request-delete="askDelete"
          @update-tags="handleUpdateTags"
        />
      </div>

      
      <div ref="sentinel" class="flex justify-center py-8 text-[13px] text-x-muted">
        <span v-if="loading">加载中…</span>
        <span v-else-if="hasMore">向下滚动加载更多</span>
        <span v-else-if="items.length > 0">已到达末尾</span>
      </div>
    </main>

    




    <SettingsView
      v-else
      :key="view"
      :section="view === 'account' ? 'account' : 'settings'"
      @sync-started="handleSyncStarted"
      @cookies-changed="handleCookiesChanged"
      @data-imported="handleDataImported"
    />

    
    <div
      v-if="pendingDelete"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      @click.self="cancelDelete"
    >
      <div class="w-full max-w-md rounded-2xl border border-x-border bg-[#0b0c0e] p-5 shadow-2xl">
        <h2 class="text-[16px] font-bold text-x-text">删除这条推文？</h2>
        <p class="mt-2 text-[13px] leading-relaxed text-x-muted">
          将从数据库与
          <code class="text-x-accent">storage/</code>
          中一并删除该推文的媒体和元数据，并写入墓碑记录——之后的同步不会再把它抓回来。此操作不可撤销。
        </p>
        
        <p
          class="mt-3 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-x-border/70 bg-x-surface px-3 py-2 text-[13px] leading-relaxed text-x-text/90"
        >
          <span class="text-x-muted">@{{ pendingDelete.authorHandle }}：</span>{{ (pendingDelete.content || '（无正文）').slice(0, 200) }}
        </p>
        <div class="mt-4 flex justify-end gap-2">
          
          <button
            type="button"
            class="rounded-full border border-x-border px-4 py-2 text-sm font-medium text-x-text transition-colors hover:bg-white/5 disabled:opacity-55"
            :disabled="deleting"
            @click="cancelDelete"
          >
            取消
          </button>
          <button
            type="button"
            class="rounded-full bg-x-like px-4 py-2 text-sm font-semibold text-black transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55"
            :disabled="deleting"
            @click="confirmDelete"
          >
            {{ deleting ? '删除中…' : '确认删除' }}
          </button>
        </div>
      </div>
    </div>

    



    <Lightbox
      v-if="lightbox"
      :media="lightbox.media"
      :index="lightbox.index"
      :caption="lightbox.caption"
      @close="lightbox = null"
      @navigate="navigateLightbox"
    />
  </div>
</template>

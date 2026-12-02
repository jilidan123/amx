<script setup lang="ts">
import { computed, ref } from 'vue';
import type { TweetDocument } from '@amber-x/shared';
import { MAX_TAGS_PER_TWEET, MAX_TAG_LENGTH } from '@amber-x/shared';
import MediaGrid from './MediaGrid.vue';
import { avatarTint, formatAbsolute, formatCount, formatRelative, initialOf } from '../utils/format';
const props = withDefaults(defineProps<{
    tweet: TweetDocument;
    tagSuggestions?: string[];
}>(), { tagSuggestions: () => [] });
const emit = defineEmits<{
    openMedia: [
        payload: {
            tweet: TweetDocument;
            index: number;
        }
    ];
    requestDelete: [
        tweet: TweetDocument
    ];
    updateTags: [
        payload: {
            tweet: TweetDocument;
            tags: string[];
        }
    ];
}>();
const tagEditorOpen = ref(false);
const tagDraft = ref('');
const suggestions = computed(() => {
    const owned = new Set(props.tweet.tags.map((tag) => tag.toLowerCase()));
    return props.tagSuggestions.filter((tag) => !owned.has(tag.toLowerCase())).slice(0, 12);
});
const canAddMore = computed(() => props.tweet.tags.length < MAX_TAGS_PER_TWEET);
function onOpen(index: number): void {
    emit('openMedia', { tweet: props.tweet, index });
}
function onDelete(): void {
    emit('requestDelete', props.tweet);
}
function toggleEditor(): void {
    tagEditorOpen.value = !tagEditorOpen.value;
    if (!tagEditorOpen.value)
        tagDraft.value = '';
}
function commitDraft(): void {
    const raw = tagDraft.value
        .split(/[,，、\n]+/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    if (raw.length === 0)
        return;
    const next = [...props.tweet.tags];
    const seen = new Set(next.map((tag) => tag.toLowerCase()));
    for (const item of raw) {
        const cleaned = item.replace(/^#+/, '').replace(/\s+/g, ' ').trim();
        if (!cleaned)
            continue;
        const tag = cleaned.slice(0, MAX_TAG_LENGTH);
        if (seen.has(tag.toLowerCase()))
            continue;
        if (next.length >= MAX_TAGS_PER_TWEET)
            break;
        seen.add(tag.toLowerCase());
        next.push(tag);
    }
    tagDraft.value = '';
    if (next.length !== props.tweet.tags.length) {
        emit('updateTags', { tweet: props.tweet, tags: next });
    }
}
function addSuggestion(tag: string): void {
    const seen = new Set(props.tweet.tags.map((item) => item.toLowerCase()));
    if (seen.has(tag.toLowerCase()) || props.tweet.tags.length >= MAX_TAGS_PER_TWEET)
        return;
    emit('updateTags', { tweet: props.tweet, tags: [...props.tweet.tags, tag] });
}
function removeTag(tag: string): void {
    emit('updateTags', {
        tweet: props.tweet,
        tags: props.tweet.tags.filter((item) => item.toLowerCase() !== tag.toLowerCase()),
    });
}
</script>

<template>
  
  <article
    class="rounded-2xl border border-x-border bg-x-black/95 p-3.5 transition-colors duration-200 hover:border-x-border/80 hover:bg-[#08090a]"
  >
    <header class="flex items-start gap-3">
      




      <img
        v-if="tweet.authorAvatar"
        :src="tweet.authorAvatar"
        :alt="tweet.authorName"
        class="h-10 w-10 shrink-0 rounded-full object-cover"
        loading="lazy"
      />
      <div
        v-else
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white/90"
        :style="{ backgroundColor: avatarTint(tweet.authorHandle) }"
        aria-hidden="true"
      >
        {{ initialOf(tweet.authorName) }}
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span class="truncate text-[15px] font-bold leading-tight text-x-text">
            {{ tweet.authorName }}
          </span>
          <span class="truncate text-[13px] text-x-muted">@{{ tweet.authorHandle }}</span>
          <span class="text-x-muted">·</span>
          




          <time
            class="shrink-0 text-[13px] text-x-muted"
            :datetime="new Date(tweet.createdAt).toISOString()"
            :title="formatAbsolute(tweet.createdAt)"
          >
            {{ formatRelative(tweet.createdAt) }}
          </time>
        </div>
        
        <div class="mt-1 flex flex-wrap items-center gap-1.5">
          <span
            v-if="tweet.isBookmarked"
            class="inline-flex items-center gap-1 rounded-full bg-x-bookmark/15 px-2 py-0.5 text-[11px] font-medium text-x-bookmark"
          >
            <svg viewBox="0 0 24 24" class="h-3 w-3 fill-current" aria-hidden="true">
              <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" />
            </svg>
            书签
          </span>
          <span
            v-if="tweet.isLiked"
            class="inline-flex items-center gap-1 rounded-full bg-x-like/15 px-2 py-0.5 text-[11px] font-medium text-x-like"
          >
            <svg viewBox="0 0 24 24" class="h-3 w-3 fill-current" aria-hidden="true">
              <path
                d="M12 21s-7.5-4.6-9.4-9A5.4 5.4 0 0 1 12 6.2 5.4 5.4 0 0 1 21.4 12c-1.9 4.4-9.4 9-9.4 9z"
              />
            </svg>
            喜爱
          </span>
        </div>
      </div>
    </header>

    



    <p v-if="tweet.content" class="mt-2.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-x-text">
      {{ tweet.content }}
    </p>

    




    <div class="mt-2 flex flex-wrap items-center gap-1.5">
      <span
        v-for="tag in tweet.tags"
        :key="tag"
        class="inline-flex items-center gap-1 rounded-full bg-x-accent/12 px-2 py-0.5 text-[11px] font-medium text-x-accent"
      >
        #{{ tag }}
        <button
          type="button"
          class="text-x-accent/60 transition-colors hover:text-x-like"
          :title="`移除标签「${tag}」`"
          @click="removeTag(tag)"
        >
          <svg viewBox="0 0 24 24" class="h-2.5 w-2.5 fill-current" aria-hidden="true">
            <path d="M18.3 5.7L12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3z" />
          </svg>
        </button>
      </span>

      <button
        v-if="canAddMore"
        type="button"
        class="inline-flex items-center gap-1 rounded-full border border-dashed border-x-border px-2 py-0.5 text-[11px] text-x-muted transition-colors hover:border-x-accent/60 hover:text-x-accent"
        :title="'给这条推文加标签，方便之后筛选'"
        @click="toggleEditor"
      >
        <svg viewBox="0 0 24 24" class="h-2.5 w-2.5 fill-current" aria-hidden="true">
          <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5z" />
        </svg>
        {{ tagEditorOpen ? '收起' : '加标签' }}
      </button>
    </div>

    
    <div v-if="tagEditorOpen" class="mt-2 rounded-xl border border-x-border/70 bg-x-surface/60 p-2">
      <div class="flex items-center gap-1.5">
        




        <input
          v-model="tagDraft"
          type="text"
          :maxlength="MAX_TAG_LENGTH * 6"
          placeholder="输入标签，回车保存（可用逗号一次加多个）"
          class="min-w-0 flex-1 rounded-lg border border-x-border bg-x-black px-2.5 py-1.5 text-[12px] text-x-text placeholder:text-x-muted/70 outline-none focus:border-x-accent"
          @keydown.enter.prevent="commitDraft"
          @keydown.esc="toggleEditor"
        />
        <button
          type="button"
          class="shrink-0 rounded-lg bg-x-accent px-2.5 py-1.5 text-[12px] font-semibold text-black transition-colors hover:bg-x-accent-soft"
          @click="commitDraft"
        >
          加上
        </button>
      </div>

      <div v-if="suggestions.length > 0" class="mt-1.5 flex flex-wrap gap-1">
        
        <button
          v-for="suggestion in suggestions"
          :key="suggestion"
          type="button"
          class="rounded-full border border-x-border px-2 py-0.5 text-[11px] text-x-muted transition-colors hover:border-x-accent/60 hover:text-x-accent"
          @click="addSuggestion(suggestion)"
        >
          #{{ suggestion }}
        </button>
      </div>
    </div>

    
    <MediaGrid v-if="tweet.media.length > 0" :media="tweet.media" @open="onOpen" />

    
    <footer class="mt-3 flex items-center justify-between border-t border-x-border/60 pt-2.5 text-[13px] text-x-muted">
      <span class="inline-flex items-center gap-1.5" :title="`${tweet.likes} 次点赞`">
        <svg viewBox="0 0 24 24" class="h-4 w-4 fill-current" aria-hidden="true">
          <path
            d="M12 21s-7.5-4.6-9.4-9A5.4 5.4 0 0 1 12 6.2 5.4 5.4 0 0 1 21.4 12c-1.9 4.4-9.4 9-9.4 9z"
          />
        </svg>
        {{ formatCount(tweet.likes) }}
      </span>
      <span class="inline-flex items-center gap-1.5" :title="`${tweet.retweets} 次转推`">
        <svg viewBox="0 0 24 24" class="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M7 7h10l-3-3 1.4-1.4L20 7l-4.6 4.4L14 10l3-3H8v6H6V7h1zm10 10H7l3 3-1.4 1.4L4 17l4.6-4.4L10 14l-3 3h9v-6h2v6h-1z" />
        </svg>
        {{ formatCount(tweet.retweets) }}
      </span>
      <div class="flex items-center gap-3">
        <a
          :href="`https://x.com/${tweet.authorHandle}`"
          target="_blank"
          rel="noreferrer noopener"
          class="text-[12px] text-x-muted transition-colors hover:text-x-accent"
        >
          查看作者
        </a>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] text-x-muted transition-colors hover:bg-x-like/10 hover:text-x-like"
          title="删除这条推文（同时清理本地媒体与元数据）"
          @click="onDelete"
        >
          <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 fill-current" aria-hidden="true">
            <path
              d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 9zm4 2v9h2v-9h-2zm4 0v9h2v-9h-2z"
            />
          </svg>
          删除
        </button>
      </div>
    </footer>
  </article>
</template>

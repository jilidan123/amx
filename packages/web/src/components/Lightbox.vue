<script setup lang="ts">
import type { MediaItem } from '@amber-x/shared';
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
const props = defineProps<{
    media: MediaItem[];
    index: number | null;
    caption?: string;
}>();
const emit = defineEmits<{
    close: [
    ];
    navigate: [
        delta: number
    ];
}>();
const isOpen = computed(() => props.index !== null && props.media.length > 0);
const current = computed<MediaItem | null>(() => {
    if (props.index === null)
        return null;
    return props.media[props.index] ?? null;
});
const hasMultiple = computed(() => props.media.length > 1);
function close(): void {
    emit('close');
}
function navigate(delta: number): void {
    if (!hasMultiple.value)
        return;
    emit('navigate', delta);
}
function onKeydown(event: KeyboardEvent): void {
    if (!isOpen.value)
        return;
    if (event.key === 'Escape') {
        event.preventDefault();
        close();
    }
    else if (event.key === 'ArrowRight') {
        event.preventDefault();
        navigate(1);
    }
    else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        navigate(-1);
    }
}
onMounted(() => {
    window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
});
watch(isOpen, (open) => {
    document.body.style.overflow = open ? 'hidden' : '';
}, { immediate: true });
onBeforeUnmount(() => {
    document.body.style.overflow = '';
});
</script>

<template>
  
  <Teleport to="body">
    <Transition name="fade">
      
      <div
        v-if="isOpen && current"
        class="fixed inset-0 z-50 flex flex-col bg-black/94 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        @click.self="close"
      >
        <div class="flex items-center justify-between px-4 py-3 text-x-text">
          
          <span class="text-sm text-x-muted">
            <template v-if="hasMultiple">{{ (index ?? 0) + 1 }} / {{ media.length }}</template>
          </span>
          <button
            type="button"
            class="rounded-full p-2 transition-colors hover:bg-white/10"
            aria-label="关闭"
            @click="close"
          >
            <svg viewBox="0 0 24 24" class="h-5 w-5 fill-current" aria-hidden="true">
              <path
                d="M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3z"
              />
            </svg>
          </button>
        </div>

        
        <div class="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-6">
          <button
            v-if="hasMultiple"
            type="button"
            class="absolute left-2 z-10 rounded-full bg-black/55 p-2 text-x-text transition-colors hover:bg-black/80"
            aria-label="上一个"
            @click="navigate(-1)"
          >
            <svg viewBox="0 0 24 24" class="h-5 w-5 fill-current" aria-hidden="true">
              <path d="M15.4 4.6 8 12l7.4 7.4 1.4-1.4L10.8 12l6-6z" />
            </svg>
          </button>

          
          <video
            v-if="current.type === 'video'"
            :key="current.urlPath"
            :src="current.urlPath"
            class="max-h-full max-w-full rounded-xl"
            controls
            autoplay
            playsinline
          />
          
          <img
            v-else
            :key="current.urlPath"
            :src="current.urlPath"
            :alt="caption ?? '媒体预览'"
            class="max-h-full max-w-full rounded-xl object-contain"
          />

          <button
            v-if="hasMultiple"
            type="button"
            class="absolute right-2 z-10 rounded-full bg-black/55 p-2 text-x-text transition-colors hover:bg-black/80"
            aria-label="下一个"
            @click="navigate(1)"
          >
            <svg viewBox="0 0 24 24" class="h-5 w-5 fill-current" aria-hidden="true">
              <path d="M8.6 4.6 16 12l-7.4 7.4-1.4-1.4L13.2 12l-6-6z" />
            </svg>
          </button>
        </div>

        
        <p v-if="caption" class="mx-auto max-w-3xl px-6 pb-6 text-center text-sm leading-relaxed text-x-muted">
          {{ caption }}
        </p>
      </div>
    </Transition>
  </Teleport>
</template>

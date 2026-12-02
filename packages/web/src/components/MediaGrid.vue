<script setup lang="ts">
import type { MediaItem } from '@amber-x/shared';
import { computed } from 'vue';
const props = defineProps<{
    media: MediaItem[];
}>();
const emit = defineEmits<{
    open: [
        index: number
    ];
}>();
const count = computed(() => props.media.length);
const containerClass = computed(() => {
    if (count.value <= 1)
        return 'grid grid-cols-1';
    if (count.value === 3)
        return 'grid grid-cols-2 gap-0.5';
    return 'grid grid-cols-2 gap-0.5';
});
function ratio(item: MediaItem): string {
    const width = item.width ?? 16;
    const height = item.height ?? 9;
    if (width <= 0 || height <= 0)
        return '16 / 9';
    return `${width} / ${height}`;
}
function cellClass(index: number): string {
    if (count.value === 3 && index === 0)
        return 'col-span-2';
    return '';
}
function isVideo(item: MediaItem): boolean {
    return item.type === 'video';
}
</script>

<template>
  
  <div class="mt-3 overflow-hidden rounded-2xl border border-x-border/70" :class="containerClass">
    
    <button
      v-for="(item, index) in media"
      :key="item.urlPath"
      type="button"
      class="group relative block w-full cursor-zoom-in overflow-hidden bg-x-surface"
      :class="cellClass(index)"
      :style="{ aspectRatio: ratio(item) }"
      :aria-label="`查看第 ${index + 1} 个媒体`"
      @click="emit('open', index)"
    >
      



      <video
        v-if="isVideo(item)"
        :src="item.urlPath"
        class="h-full w-full object-cover"
        muted
        playsinline
        preload="metadata"
      />
      
      <img
        v-else
        :src="item.urlPath"
        :alt="`媒体 ${index + 1}`"
        loading="lazy"
        decoding="async"
        class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
      />

      
      <span
        v-if="isVideo(item)"
        class="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 ring-1 ring-white/25">
          <svg viewBox="0 0 24 24" class="ml-0.5 h-6 w-6 fill-white" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
      </span>

      
      <span
        v-if="count > 1"
        class="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium text-x-text"
      >
        {{ index + 1 }}/{{ count }}
      </span>
    </button>
  </div>
</template>

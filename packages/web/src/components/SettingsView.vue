<script setup lang="ts">
import type { AppSettingsResponse, BackupImportResult, BackupStatusResponse, GalleryDlSettings, } from '@amber-x/shared';
import { computed, onMounted, reactive, ref } from 'vue';
import { clearCookies, deleteBackupSnapshot, exportBackup, fetchBackupStatus, fetchSettings, importBackup, resetSettings, saveCookies, syncUrls, updateSettings, } from '../api';
import { formatAbsolute } from '../utils/format';
const emit = defineEmits<{
    (event: 'sync-started', payload: {
        count: number;
    }): void;
    (event: 'cookies-changed'): void;
    (event: 'data-imported'): void;
}>();
const props = withDefaults(defineProps<{
    section?: 'account' | 'settings';
}>(), {
    section: 'settings',
});
const EMPTY_SETTINGS: GalleryDlSettings = {
    retries: 4,
    httpTimeout: 45,
    sleepRequest: '3.0-7.0',
    sleepItem: '1.0-2.5',
    abortAfterSkips: 50,
    maxItems: 0,
    batchSize: 20,
    abortOnRateLimit: true,
    targetDelayMinMs: 8000,
    targetDelayMaxMs: 20000,
};
const settings = ref<AppSettingsResponse | null>(null);
const form = reactive<GalleryDlSettings>({ ...EMPTY_SETTINGS });
const overridden = ref<string[]>([]);
const loading = ref(true);
const savingParams = ref(false);
const cookieBusy = ref(false);
const urlBusy = ref(false);
const error = ref<string | null>(null);
const message = ref<string | null>(null);
const cookieText = ref('');
const urlInput = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
const backup = ref<BackupStatusResponse | null>(null);
const backupBusy = ref<'export' | 'import' | null>(null);
const backupNotice = ref<string | null>(null);
const backupError = ref<string | null>(null);
const includeCookiesOnExport = ref(true);
const restoreCookiesOnImport = ref(false);
const importInput = ref<HTMLInputElement | null>(null);
const pendingImport = ref<File | null>(null);
const importResult = ref<BackupImportResult | null>(null);
function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0)
        return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
const backupSummary = computed(() => {
    const current = backup.value?.current;
    if (!current)
        return '';
    const parts = [
        `${current.tweets} 条推文`,
        `${formatBytes(current.storageBytes)} / ${current.storageFiles} 个媒体文件`,
        `DB ${formatBytes(current.dbBytes)}`,
    ];
    parts.push(current.archivePresent ? '归档已有' : '归档缺失');
    parts.push(current.cookiesPresent ? 'Cookie 已有' : 'Cookie 缺失');
    return parts.join(' · ');
});
const snapshotList = computed(() => backup.value?.snapshots ?? []);
const importBlocked = computed(() => !backup.value?.tarAvailable || backup.value?.syncRunning === true || backupBusy.value !== null);
async function loadBackup(): Promise<void> {
    try {
        backup.value = await fetchBackupStatus();
    }
    catch (cause) {
        backupError.value = `读取备份状态失败：${(cause as Error).message}`;
    }
}
function triggerDownload(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function startExport(): Promise<void> {
    if (backupBusy.value)
        return;
    backupBusy.value = 'export';
    backupNotice.value = null;
    backupError.value = null;
    try {
        const { blob, fileName } = await exportBackup(includeCookiesOnExport.value);
        triggerDownload(blob, fileName);
        backupNotice.value = `已生成 ${fileName}（${formatBytes(blob.size)}）并开始下载。`;
        await loadBackup();
    }
    catch (cause) {
        backupError.value = `导出失败：${(cause as Error).message}`;
    }
    finally {
        backupBusy.value = null;
    }
}
function pickImportFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    pendingImport.value = file;
    backupNotice.value = file
        ? `已选择 ${file.name}（${formatBytes(file.size)}），确认后点「导入并覆盖」。`
        : null;
    importResult.value = null;
    backupError.value = null;
}
async function confirmImport(): Promise<void> {
    const file = pendingImport.value;
    if (!file || backupBusy.value)
        return;
    backupBusy.value = 'import';
    backupNotice.value = null;
    backupError.value = null;
    try {
        const result = await importBackup(file, restoreCookiesOnImport.value);
        importResult.value = result;
        backupNotice.value = `导入完成：${result.tweets} 条推文、${result.storageFiles} 个媒体文件${result.restoredCookies ? '，Cookie 已恢复' : ''}。旧数据已备份到 ${result.snapshotPath}`;
        if (result.warnings.length > 0) {
            backupError.value = `注意：${result.warnings.join('；')}`;
        }
        pendingImport.value = null;
        if (importInput.value)
            importInput.value.value = '';
        emit('data-imported');
        emit('cookies-changed');
        await Promise.all([load(), loadBackup()]);
    }
    catch (cause) {
        backupError.value = `导入失败：${(cause as Error).message}`;
    }
    finally {
        backupBusy.value = null;
    }
}
async function removeSnapshot(name: string): Promise<void> {
    if (backupBusy.value)
        return;
    backupBusy.value = 'import';
    backupError.value = null;
    try {
        await deleteBackupSnapshot(name);
        backupNotice.value = `已删除快照 ${name}`;
        await loadBackup();
    }
    catch (cause) {
        backupError.value = `删除快照失败：${(cause as Error).message}`;
    }
    finally {
        backupBusy.value = null;
    }
}
const cookies = computed(() => settings.value?.cookies ?? null);
const cookieStatusText = computed(() => {
    const status = cookies.value;
    if (!status?.configured)
        return '未配置';
    const updated = status.updatedAt ? formatAbsolute(status.updatedAt) : '未知';
    return `已配置 · ${Math.max(1, Math.round((status.bytes ?? 0) / 102.4) / 10)} KB · 更新于 ${updated}`;
});
const cookieHealthText = computed(() => {
    const status = cookies.value;
    if (!status?.configured)
        return '缺少 Cookie 时 gallery-dl 只能抓公开内容，书签与喜爱列表会直接失败。';
    const missing: string[] = [];
    if (!status.authTokenPresent)
        missing.push('auth_token');
    if (!status.ct0Present)
        missing.push('ct0');
    return missing.length === 0
        ? `必需字段齐全（${status.maskedPreview ?? ''}）`
        : `缺少关键字段：${missing.join('、')}，请重新粘贴`;
});
const urlStats = computed(() => {
    const lines = urlInput.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    return { count: lines.length, chars: urlInput.value.length };
});
const isOverridden = (key: string): boolean => overridden.value.includes(key);
function setMessage(text: string | null): void {
    message.value = text;
    error.value = null;
}
function applySettings(next: AppSettingsResponse, warnings?: string[]): void {
    settings.value = next;
    Object.assign(form, next.galleryDl);
    overridden.value = next.overriddenKeys;
    if (warnings && warnings.length > 0) {
        error.value = `部分参数未生效：${warnings.join('；')}`;
    }
}
async function load(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
        const response = await fetchSettings();
        applySettings(response);
    }
    catch (cause) {
        error.value = `读取设置失败：${(cause as Error).message}`;
    }
    finally {
        loading.value = false;
    }
}
async function saveParams(): Promise<void> {
    if (savingParams.value)
        return;
    savingParams.value = true;
    setMessage(null);
    try {
        const response = await updateSettings({ ...form });
        applySettings(response, response.warnings);
        if (!response.warnings || response.warnings.length === 0) {
            setMessage('gallery-dl 参数已保存，下一次同步立即生效。');
        }
    }
    catch (cause) {
        error.value = `保存失败：${(cause as Error).message}`;
    }
    finally {
        savingParams.value = false;
    }
}
async function restoreDefaults(): Promise<void> {
    if (savingParams.value)
        return;
    savingParams.value = true;
    setMessage(null);
    try {
        const response = await resetSettings();
        applySettings(response);
        setMessage('已恢复为环境变量默认值。');
    }
    catch (cause) {
        error.value = `重置失败：${(cause as Error).message}`;
    }
    finally {
        savingParams.value = false;
    }
}
async function submitCookies(): Promise<void> {
    if (cookieBusy.value)
        return;
    const text = cookieText.value.trim();
    if (text.length === 0) {
        error.value = '请先粘贴 Cookie 内容';
        return;
    }
    cookieBusy.value = true;
    setMessage(null);
    try {
        const response = await saveCookies(text);
        settings.value = settings.value
            ? { ...settings.value, cookies: response.cookies }
            : settings.value;
        cookieText.value = '';
        if (fileInput.value)
            fileInput.value.value = '';
        emit('cookies-changed');
        setMessage('Cookie 已保存到 config/cookies.txt（已转为 Netscape 格式）。');
    }
    catch (cause) {
        error.value = `保存 Cookie 失败：${(cause as Error).message}`;
    }
    finally {
        cookieBusy.value = false;
    }
}
async function removeCookies(): Promise<void> {
    if (cookieBusy.value)
        return;
    cookieBusy.value = true;
    setMessage(null);
    try {
        const response = await clearCookies();
        settings.value = settings.value
            ? { ...settings.value, cookies: response.cookies }
            : settings.value;
        emit('cookies-changed');
        setMessage('已删除本地 Cookie 文件。');
    }
    catch (cause) {
        error.value = `删除 Cookie 失败：${(cause as Error).message}`;
    }
    finally {
        cookieBusy.value = false;
    }
}
async function onPickFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file)
        return;
    try {
        cookieText.value = await file.text();
        setMessage(`已读取 ${file.name}（${Math.max(1, Math.round(file.size / 102.4) / 10)} KB），确认无误后点「保存 Cookie」。`);
    }
    catch (cause) {
        error.value = `读取文件失败：${(cause as Error).message}`;
    }
}
async function submitUrls(): Promise<void> {
    if (urlBusy.value)
        return;
    if (urlStats.value.count === 0) {
        error.value = '请输入至少一条链接（每行一条，回车分隔）';
        return;
    }
    urlBusy.value = true;
    setMessage(null);
    try {
        const response = await syncUrls(urlInput.value);
        const rejected = response.rejected.length;
        setMessage(`已开始抓取 ${response.accepted} 条链接${rejected > 0 ? `，忽略 ${rejected} 条非法输入` : ''}；完成后回到「时间线」查看。`);
        if (rejected > 0 && response.rejected[0]) {
            error.value = `忽略：${response.rejected.map((item) => item.input).slice(0, 3).join('、')}`;
        }
        emit('sync-started', { count: response.accepted });
    }
    catch (cause) {
        error.value = `按链接同步失败：${(cause as Error).message}`;
    }
    finally {
        urlBusy.value = false;
    }
}
onMounted(() => {
    void load();
    void loadBackup();
});
</script>

<template>
  <section class="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6">
    
    <div
      v-if="error"
      class="rounded-xl border border-x-like/40 bg-x-like/10 px-3.5 py-2.5 text-[13px] leading-relaxed text-x-like"
    >
      {{ error }}
    </div>
    <div
      v-if="message"
      class="rounded-xl border border-x-accent/40 bg-x-accent/10 px-3.5 py-2.5 text-[13px] leading-relaxed text-x-accent"
    >
      {{ message }}
    </div>

    
    <article v-if="props.section === 'account'" class="rounded-2xl border border-x-border bg-x-surface/60 p-5">
      <header class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[16px] font-bold text-x-text">账号（X Cookie）</h2>
        <span class="text-[12px] text-x-muted">{{ cookieStatusText }}</span>
      </header>

      <p class="mt-2 text-[13px] leading-relaxed text-x-muted">
        粘贴浏览器导出的
        <code class="text-x-accent">cookies.txt</code>
        （Netscape 格式）、<code class="text-x-accent">auth_token=…; ct0=…</code>
        头串，或 Cookie 插件的 JSON 导出，服务端会自动转成 gallery-dl 认的格式。
      </p>
      <p class="mt-1 text-[12px]" :class="cookies?.configured ? 'text-x-muted' : 'text-x-like'">
        {{ cookieHealthText }}
      </p>

      
      <textarea
        v-model="cookieText"
        rows="6"
        spellcheck="false"
        class="mt-3 w-full resize-y rounded-xl border border-x-border bg-x-black px-3 py-2.5 font-mono text-[12px] leading-relaxed text-x-text outline-none focus:border-x-accent"
        placeholder="# Netscape HTTP Cookie File&#10;.x.com&#9;TRUE&#9;/&#9;TRUE&#9;0&#9;auth_token&#9;…&#10;.x.com&#9;TRUE&#9;/&#9;TRUE&#9;0&#9;ct0&#9;…"
      />

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="rounded-full bg-x-accent px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-x-accent-soft disabled:cursor-not-allowed disabled:opacity-55"
          :disabled="cookieBusy"
          @click="submitCookies"
        >
          {{ cookieBusy ? '保存中…' : '保存 Cookie' }}
        </button>

        
        <button
          type="button"
          class="rounded-full border border-x-border px-4 py-2 text-sm font-medium text-x-text transition-colors hover:bg-white/5"
          @click="fileInput?.click()"
        >
          从文件读取
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".txt,.json,text/plain,application/json"
          class="hidden"
          @change="onPickFile"
        />

        <button
          type="button"
          class="ml-auto rounded-full border border-x-border px-4 py-2 text-sm font-medium text-x-muted transition-colors hover:border-x-like hover:text-x-like disabled:opacity-55"
          :disabled="cookieBusy || !cookies?.configured"
          @click="removeCookies"
        >
          清空 Cookie
        </button>
      </div>

      <p class="mt-2 text-[11.5px] leading-relaxed text-x-muted/80">
        文件路径：<code class="text-x-muted">{{ settings?.cookiesPath ?? '—' }}</code>
      </p>
    </article>

    
    <article v-if="props.section === 'settings'" class="rounded-2xl border border-x-border bg-x-surface/60 p-5">
      <header class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[16px] font-bold text-x-text">gallery-dl 参数</h2>
        <span class="text-[12px] text-x-muted">
          {{ overridden.length > 0 ? `已自定义 ${overridden.length} 项` : '全部使用环境变量默认值' }}
        </span>
      </header>
      <p class="mt-2 text-[13px] leading-relaxed text-x-muted">
        保存后立即作用于下一次同步。数值越大越慢但越安全：X 的风控主要看请求频率，抓得越急越容易触发 429。
      </p>

      <div v-if="loading" class="mt-4 text-[13px] text-x-muted">读取中…</div>

      



      <div v-else class="mt-4 grid gap-4 sm:grid-cols-2">
        
        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            重试次数
            <span v-if="isOverridden('retries')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.retries"
            type="number"
            min="0"
            max="20"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">0-20，默认 4</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            HTTP 超时（秒）
            <span v-if="isOverridden('httpTimeout')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.httpTimeout"
            type="number"
            min="5"
            max="300"
            step="1"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">5-300，默认 45</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            请求间隔
            <span v-if="isOverridden('sleepRequest')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model="form.sleepRequest"
            type="text"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
            placeholder="3.0-7.0"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">秒，可写区间形成随机抖动</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            文件间隔
            <span v-if="isOverridden('sleepItem')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model="form.sleepItem"
            type="text"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
            placeholder="1.0-2.5"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">每个文件下载前的等待</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            连续跳过上限
            <span v-if="isOverridden('abortAfterSkips')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.abortAfterSkips"
            type="number"
            min="0"
            max="10000"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">0 = 不提前结束，默认 50</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            单次条数上限
            <span v-if="isOverridden('maxItems')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.maxItems"
            type="number"
            min="0"
            max="100000"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">0 = 不限（首次全量建议设 200）</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            每批条数（分批同步）
            <span v-if="isOverridden('batchSize')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.batchSize"
            type="number"
            min="1"
            max="500"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">
            默认 20；每批抓完立即入库，某一批失败不会丢掉已完成的部分
          </span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            来源间冷却下限（毫秒）
            <span v-if="isOverridden('targetDelayMinMs')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.targetDelayMinMs"
            type="number"
            min="0"
            max="600000"
            step="500"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">书签与喜爱列表之间的随机等待</span>
        </label>

        <label class="block">
          <span class="text-[12.5px] text-x-muted">
            来源间冷却上限（毫秒）
            <span v-if="isOverridden('targetDelayMaxMs')" class="text-x-accent">·已改</span>
          </span>
          <input
            v-model.number="form.targetDelayMaxMs"
            type="number"
            min="0"
            max="600000"
            step="500"
            class="mt-1 w-full rounded-lg border border-x-border bg-x-black px-3 py-2 text-[13px] text-x-text outline-none focus:border-x-accent"
          />
          <span class="mt-1 block text-[11.5px] text-x-muted/80">默认 8000-20000</span>
        </label>

        <label class="flex items-center gap-2 sm:col-span-2">
          <input
            v-model="form.abortOnRateLimit"
            type="checkbox"
            class="h-4 w-4 rounded border-x-border bg-x-black accent-x-accent"
          />
          <span class="text-[13px] text-x-text">命中 429 时立刻中止本轮（推荐开启）</span>
        </label>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="rounded-full bg-x-accent px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-x-accent-soft disabled:cursor-not-allowed disabled:opacity-55"
          :disabled="savingParams || loading"
          @click="saveParams"
        >
          {{ savingParams ? '保存中…' : '保存参数' }}
        </button>
        <button
          type="button"
          class="rounded-full border border-x-border px-4 py-2 text-sm font-medium text-x-text transition-colors hover:bg-white/5 disabled:opacity-55"
          :disabled="savingParams || loading"
          @click="restoreDefaults"
        >
          恢复默认
        </button>
        <span class="ml-auto text-[11.5px] text-x-muted/80">
          可执行文件：<code class="text-x-muted">{{ settings?.galleryDlBinary ?? '—' }}</code>
        </span>
      </div>
    </article>

    
    <article v-if="props.section === 'settings'" class="rounded-2xl border border-x-border bg-x-surface/60 p-5">
      <header class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[16px] font-bold text-x-text">按链接同步</h2>
        <span class="text-[12px] text-x-muted">{{ urlStats.count }} 条链接</span>
      </header>
      <p class="mt-2 text-[13px] leading-relaxed text-x-muted">
        每行一条（回车分隔），支持完整推文链接、纯推文 ID、书签页 / 用户时间线等列表链接。单次最多 50 条。
      </p>

      
      <textarea
        v-model="urlInput"
        rows="5"
        spellcheck="false"
        class="mt-3 w-full resize-y rounded-xl border border-x-border bg-x-black px-3 py-2.5 font-mono text-[12px] leading-relaxed text-x-text outline-none focus:border-x-accent"
        placeholder="https://x.com/ura_zasa/status/2071913080104059352&#10;2071913080104059352&#10;https://x.com/i/bookmarks"
      />

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="rounded-full bg-x-accent px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-x-accent-soft disabled:cursor-not-allowed disabled:opacity-55"
          :disabled="urlBusy"
          @click="submitUrls"
        >
          {{ urlBusy ? '提交中…' : '开始抓取' }}
        </button>
        <span class="text-[11.5px] text-x-muted/80">抓取在后台执行，可在「时间线」查看结果</span>
      </div>
    </article>

    
    <article v-if="props.section === 'settings'" class="rounded-2xl border border-x-border bg-x-surface/60 p-5">
      <header class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[16px] font-bold text-x-text">数据备份与迁移</h2>
        <span class="text-[12px] text-x-muted">{{ backupSummary }}</span>
      </header>
      <p class="mt-2 text-[13px] leading-relaxed text-x-muted">
        导出一个 <code class="text-x-text">tar.gz</code>：内含数据库、媒体与元数据、gallery-dl 下载归档与配置。
        换机器或迁到 docker 时，在新环境解包到项目根目录（容器里即挂载的 <code class="text-x-text">/app</code>）即可原样恢复。
      </p>

      <div
        v-if="backup?.syncRunning"
        class="mt-3 rounded-xl border border-x-like/40 bg-x-like/10 px-3.5 py-2.5 text-[12.5px] text-x-like"
      >
        同步任务正在运行：等它结束再导入 / 导出，避免拿到写了一半的数据。
      </div>
      <div
        v-else-if="backup && !backup.tarAvailable"
        class="mt-3 rounded-xl border border-x-like/40 bg-x-like/10 px-3.5 py-2.5 text-[12.5px] text-x-like"
      >
        系统缺少 <code>tar</code> 命令（Windows 需 10+，Linux 需 tar 包），备份功能不可用。
      </div>

      <div
        v-if="backupNotice"
        class="mt-3 rounded-xl border border-x-accent/40 bg-x-accent/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-x-accent"
      >
        {{ backupNotice }}
      </div>
      <div
        v-if="backupError"
        class="mt-3 rounded-xl border border-x-like/40 bg-x-like/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-x-like"
      >
        {{ backupError }}
      </div>

      
      <div class="mt-4 rounded-xl border border-x-border/70 bg-x-black/40 p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p class="text-[13.5px] font-semibold text-x-text">导出</p>
            <p class="mt-1 text-[12px] text-x-muted">
              包含数据库快照、<code>storage/</code> 全部媒体、下载归档、
              <code>gallery-dl.conf</code>{{ includeCookiesOnExport ? ' 与 Cookie' : '' }}。
            </p>
          </div>
          
          <button
            type="button"
            class="rounded-full bg-x-accent px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-x-accent-soft disabled:cursor-not-allowed disabled:opacity-55"
            :disabled="importBlocked"
            @click="startExport"
          >
            {{ backupBusy === 'export' ? '打包中…' : '导出备份包' }}
          </button>
        </div>
        <label class="mt-3 inline-flex items-center gap-2 text-[12.5px] text-x-muted">
          <input v-model="includeCookiesOnExport" type="checkbox" class="accent-x-accent" />
          包含 Cookie（<code>config/cookies.txt</code>，迁移后无需重新登录）
        </label>
        <p class="mt-2 text-[11.5px] leading-relaxed text-x-muted/80">
          包内文件：<code>manifest.json</code> · <code>data/amber-x.sqlite</code> ·
          <code>data/gallery-dl-archive.sqlite3</code> · <code>storage/…</code> ·
          <code>config/gallery-dl.conf</code>。媒体用硬链接打包，不会复制一份占双倍空间。
        </p>
      </div>

      
      <div class="mt-3 rounded-xl border border-x-border/70 bg-x-black/40 p-4">
        <p class="text-[13.5px] font-semibold text-x-text">导入</p>
        <p class="mt-1 text-[12px] leading-relaxed text-x-muted">
          覆盖当前数据库与 <code>storage/</code>。执行前会先把现有数据整份挪到
          <code>data/backups/pre-import-*</code>，出问题可以手动换回来。
        </p>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <input
            ref="importInput"
            type="file"
            accept=".gz,.tgz,.tar.gz,application/gzip,application/octet-stream"
            class="max-w-[260px] text-[12px] text-x-muted file:mr-3 file:rounded-full file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-[12px] file:font-medium file:text-x-text hover:file:bg-white/15"
            @change="pickImportFile"
          />
          <label class="inline-flex items-center gap-2 text-[12.5px] text-x-muted">
            <input v-model="restoreCookiesOnImport" type="checkbox" class="accent-x-accent" />
            同时恢复 Cookie
          </label>
          <button
            type="button"
            class="rounded-full border border-x-like/60 px-4 py-2 text-sm font-semibold text-x-like transition-colors hover:bg-x-like/10 disabled:cursor-not-allowed disabled:opacity-55"
            :disabled="importBlocked || !pendingImport"
            @click="confirmImport"
          >
            {{ backupBusy === 'import' ? '导入中…' : '导入并覆盖' }}
          </button>
          <span class="text-[11.5px] text-x-muted/80">
            {{ pendingImport ? `待导入：${pendingImport.name}` : '先选择 .tar.gz 备份包' }}
          </span>
        </div>

        <div v-if="importResult" class="mt-3 rounded-lg border border-x-border/60 bg-white/5 p-3 text-[12px] leading-relaxed text-x-muted">
          导出时间：{{ importResult.exportedAt || '未知' }} · 推文 {{ importResult.tweets }} 条 ·
          媒体 {{ importResult.storageFiles }} 个（{{ formatBytes(importResult.storageBytes) }}）·
          快照：<code class="text-x-text">{{ importResult.snapshotPath }}</code>
        </div>
      </div>

      
      <div v-if="snapshotList.length > 0" class="mt-3 rounded-xl border border-x-border/70 bg-x-black/40 p-4">
        <div class="flex items-baseline justify-between gap-2">
          <p class="text-[13.5px] font-semibold text-x-text">导入前快照</p>
          <span class="text-[11.5px] text-x-muted/80">
            保留最近 {{ backup?.snapshots.length ?? 0 }} 份 · 目录 {{ backup?.backupDir ?? '' }}
          </span>
        </div>
        



        <ul class="mt-2 space-y-2">
          <li
            v-for="snapshot in snapshotList"
            :key="snapshot.name"
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-x-border/60 bg-white/5 px-3 py-2"
          >
            <span class="text-[12.5px] text-x-text">{{ snapshot.name }}</span>
            <span class="text-[11.5px] text-x-muted">
              {{ formatBytes(snapshot.bytes) }} · {{ snapshot.files }} 个文件 ·
              {{ formatAbsolute(snapshot.createdAt) }}
            </span>
            <button
              type="button"
              class="rounded-full border border-x-border px-3 py-1 text-[11.5px] text-x-muted transition-colors hover:border-x-like/60 hover:text-x-like disabled:opacity-50"
              :disabled="backupBusy !== null"
              @click="removeSnapshot(snapshot.name)"
            >
              删除
            </button>
          </li>
        </ul>
      </div>
    </article>
  </section>
</template>


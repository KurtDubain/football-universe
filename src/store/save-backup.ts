import { requireCustomContent } from '../edition/policy';
import { compressedStorage, replaceCompressedStorageItem } from './compressed-storage';
import { getLatestSaveEnvelope, parseCurrentSave } from './save-schema';

export function exportCurrentSave(storageKey: string): string {
  const raw = compressedStorage.getItem(storageKey) as string | null;
  if (!raw) throw new Error('当前没有可导出的存档');
  return JSON.stringify(parseCurrentSave(raw), null, 2);
}

/**
 * 导出这一页内存里的存档。写入被另一个标签页拒绝、或因配额满而失败时，磁盘上
 * 那份是旧的，只有这里拿得到玩家此刻的进度。
 */
export function exportInMemorySave(): string {
  const envelope = getLatestSaveEnvelope();
  const state = envelope && typeof envelope === 'object'
    ? (envelope as { state?: { initialized?: boolean } }).state
    : undefined;
  if (!state || state.initialized !== true) throw new Error('当前没有可导出的存档');
  return JSON.stringify(envelope, null, 2);
}

export function importCurrentSave(storageKey: string, text: string): void {
  requireCustomContent();
  const save = parseCurrentSave(text);
  replaceCompressedStorageItem(storageKey, JSON.stringify(save));
}

/** 触发一次本地下载。立刻释放临时链接会让 Firefox / Safari 还没开始读就失去数据源。 */
export function downloadSaveFile(data: string, filename: string): void {
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

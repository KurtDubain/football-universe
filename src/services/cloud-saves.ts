import { APP_VERSION } from '../version';
import { editionStorageKey } from '../edition/policy';
import { compressedStorage } from '../store/compressed-storage';
import { SAVE_SCHEMA_VERSION, SAVE_STORAGE_KEY, parseCurrentSave } from '../store/save-schema';

/**
 * 云存档客户端：只做「手动上传 / 手动下载」。
 *
 * 服务端是一个只存文件的柜子（server/cloud-saves.mjs），这里负责把设置页
 * 已经有的导出 / 导入能力接到它上面。存档内容原样上传、原样取回，结构校验
 * 仍然由 `importCurrentSave` 里的存档闸门负责，所以云端存了什么版本都能被
 * 正确地拒绝或接受。
 *
 * 传输量是这个功能唯一的瓶颈（14 季存档的 pretty JSON 有 17 MB）：服务端支持
 * gzip 时上传体先在浏览器里压好再发，下载由服务端按 Accept-Encoding 发 gzip，
 * 浏览器自动解开。进度与取消走 XHR 上传事件与 fetch 的字节流。
 *
 * 令牌只存在浏览器本地，不进构建产物，也不写进仓库。
 */

const CONFIG_KEY = editionStorageKey('football-universe-cloud-saves');
export const DEFAULT_CLOUD_SAVE_BASE_URL = '/api';
const DEFAULT_BASE_URL = DEFAULT_CLOUD_SAVE_BASE_URL;
const MAX_NAME_LENGTH = 80;
const SAVE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface CloudSaveConfig {
  baseUrl: string;
  token: string;
}

export interface CloudSaveSummary {
  id: string;
  name: string;
  season: number;
  appVersion: string;
  schemaVersion: number;
  savedAt: string;
  bytes: number;
  sha256: string;
}

export interface CloudSaveList {
  saves: CloudSaveSummary[];
  /** 服务端是否接受 gzip 上传；老服务端没有 capabilities 字段，按不支持处理。 */
  gzip: boolean;
}

export type CloudSavePhase = 'pack' | 'upload' | 'download' | 'write';

export interface CloudSaveProgress {
  phase: CloudSavePhase;
  loaded: number;
  /** 0 表示未知（打包、写入本机这类没有字节数的阶段）。 */
  total: number;
}

export interface CloudSaveTransfer {
  onProgress?: (progress: CloudSaveProgress) => void;
  signal?: AbortSignal;
}

export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : DEFAULT_BASE_URL;
}

export function isValidCloudSaveId(id: string): boolean {
  return SAVE_ID_PATTERN.test(id);
}

export function readCloudSaveConfig(): CloudSaveConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CloudSaveConfig>;
    if (typeof parsed.baseUrl !== 'string' || typeof parsed.token !== 'string') return null;
    if (parsed.token.trim().length === 0) return null;
    return { baseUrl: normalizeBaseUrl(parsed.baseUrl), token: parsed.token.trim() };
  } catch {
    return null;
  }
}

export function writeCloudSaveConfig(config: CloudSaveConfig): void {
  const normalized: CloudSaveConfig = {
    baseUrl: normalizeBaseUrl(config.baseUrl),
    token: config.token.trim(),
  };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(normalized));
}

export function clearCloudSaveConfig(): void {
  localStorage.removeItem(CONFIG_KEY);
}

function newSaveId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${random}`;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

function abortError(): Error {
  if (typeof DOMException === 'function') return new DOMException('已取消', 'AbortError');
  const error = new Error('已取消');
  error.name = 'AbortError';
  return error;
}

function describeFailureStatus(status: number, bodyText: string): string {
  if (status === 401) return '令牌无效或已失效';
  if (status === 404) return '云端没有这份存档';
  if (status === 413) return '存档超出云端大小上限';
  if (status === 409) return '云端存档数量已达上限';
  try {
    const body = JSON.parse(bodyText) as { error?: unknown };
    if (typeof body.error === 'string' && body.error.length > 0) return body.error;
  } catch {
    // 没有 JSON 报错体时退回状态码。
  }
  return `云端返回 ${status}`;
}

async function describeFailure(response: Response): Promise<string> {
  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch {
    // 读不到报错体时退回状态码。
  }
  return describeFailureStatus(response.status, bodyText);
}

async function request(
  config: CloudSaveConfig,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${normalizeBaseUrl(config.baseUrl)}${path}`, {
      ...init,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${config.token}`, ...(init.headers ?? {}) },
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error('无法连接云存档服务，请检查地址与网络');
  }
  if (!response.ok) throw new Error(await describeFailure(response));
  return response;
}

export async function listCloudSaves(config: CloudSaveConfig): Promise<CloudSaveList> {
  const response = await request(config, '/saves');
  const body = await response.json() as { saves?: unknown; capabilities?: { gzip?: unknown } };
  const saves = Array.isArray(body.saves) ? body.saves as CloudSaveSummary[] : [];
  return { saves, gzip: body.capabilities?.gzip === true };
}

/** 浏览器不支持压缩、或压缩失败时返回 null，调用方退回明文上传。 */
async function gzipText(text: string): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') return null;
  try {
    // 不用 Blob.stream()：部分环境（jsdom、老一点的 WebView）没有它。
    // 源流标成 BufferSource：CompressionStream 的可写端是 WritableStream<BufferSource>，
    // pipeThrough 要求两端类型一致。
    const bytes = new TextEncoder().encode(text);
    const source = new ReadableStream<BufferSource>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    return await new Response(source.pipeThrough(new CompressionStream('gzip'))).blob();
  } catch {
    return null;
  }
}

function uploadWithProgress(
  config: CloudSaveConfig,
  path: string,
  body: Blob | string,
  gzipped: boolean,
  transfer: CloudSaveTransfer,
): Promise<CloudSaveSummary> {
  return new Promise((resolve, reject) => {
    if (transfer.signal?.aborted) {
      reject(abortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `${normalizeBaseUrl(config.baseUrl)}${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${config.token}`);
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (gzipped) xhr.setRequestHeader('Content-Encoding', 'gzip');
    xhr.upload.addEventListener('progress', (event) => {
      transfer.onProgress?.({
        phase: 'upload',
        loaded: event.loaded,
        total: event.lengthComputable ? event.total : 0,
      });
    });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as CloudSaveSummary);
        } catch {
          reject(new Error('云端返回的存档信息无法解析'));
        }
        return;
      }
      reject(new Error(describeFailureStatus(xhr.status, xhr.responseText)));
    });
    xhr.addEventListener('error', () => reject(new Error('无法连接云存档服务，请检查地址与网络')));
    xhr.addEventListener('abort', () => reject(abortError()));
    transfer.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export async function uploadCloudSave(
  config: CloudSaveConfig,
  input: { name: string; season: number; text: string; gzip?: boolean } & CloudSaveTransfer,
): Promise<CloudSaveSummary> {
  const query = new URLSearchParams({
    name: input.name.trim().slice(0, MAX_NAME_LENGTH),
    season: String(Math.max(0, Math.trunc(input.season))),
    appVersion: APP_VERSION,
    schemaVersion: String(SAVE_SCHEMA_VERSION),
  });
  const path = `/saves/${newSaveId()}?${query.toString()}`;
  let body: Blob | string = input.text;
  let gzipped = false;
  if (input.gzip) {
    const compressed = await gzipText(input.text);
    if (compressed) {
      body = compressed;
      gzipped = true;
    }
  }
  return uploadWithProgress(config, path, body, gzipped, input);
}

/**
 * 上传用：同一份存档的紧凑 JSON（不缩进）。
 *
 * 设置页「导出存档」仍然用 `exportCurrentSave` 的 pretty 版本，人读更方便；上传走 gzip，
 * 压缩前少掉一层缩进能再省四成体积（14 季存档：17.26 MB → 9.97 MB，浏览器压完线上实测 850,770 字节）。
 *
 * 刻意放在这里而不是 `store/save-backup.ts`：那个模块被游戏主包引用，写进去的任何代码都会
 * 进首屏分包，而首屏 JS 预算只剩几十字节。
 */
function exportCurrentSaveCompact(storageKey: string): string {
  const raw = compressedStorage.getItem(storageKey) as string | null;
  if (!raw) throw new Error('当前没有可导出的存档');
  return JSON.stringify(parseCurrentSave(raw));
}

/** 把当前存档上传；`season` 由调用方从当前世界读，避免再解析一遍存档。 */
export async function uploadCurrentSave(
  config: CloudSaveConfig,
  input: { name: string; season: number; gzip?: boolean } & CloudSaveTransfer,
): Promise<CloudSaveSummary> {
  input.onProgress?.({ phase: 'pack', loaded: 0, total: 0 });
  const text = exportCurrentSaveCompact(SAVE_STORAGE_KEY);
  return uploadCloudSave(config, {
    name: input.name,
    season: input.season,
    text,
    gzip: input.gzip,
    onProgress: input.onProgress,
    signal: input.signal,
  });
}

export async function downloadCloudSave(
  config: CloudSaveConfig,
  id: string,
  transfer: CloudSaveTransfer & { expectedBytes?: number } = {},
): Promise<string> {
  if (!isValidCloudSaveId(id)) throw new Error('存档 id 无效');
  const response = await request(config, `/saves/${id}`, { signal: transfer.signal });
  const declared = Number.parseInt(response.headers?.get?.('content-length') ?? '', 10);
  const total = transfer.expectedBytes && transfer.expectedBytes > 0
    ? transfer.expectedBytes
    : Number.isFinite(declared) ? declared : 0;
  const body = response.body;
  if (!body || typeof body.getReader !== 'function') {
    // 没有字节流的环境（老浏览器、测试替身）退回整段读取，仍然报一次进度。
    const text = await response.text();
    transfer.onProgress?.({ phase: 'download', loaded: new TextEncoder().encode(text).byteLength, total });
    return text;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    loaded += value.byteLength;
    transfer.onProgress?.({ phase: 'download', loaded, total });
  }
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export async function deleteCloudSave(config: CloudSaveConfig, id: string): Promise<void> {
  if (!isValidCloudSaveId(id)) throw new Error('存档 id 无效');
  await request(config, `/saves/${id}`, { method: 'DELETE' });
}

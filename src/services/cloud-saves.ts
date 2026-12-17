import { APP_VERSION } from '../version';
import { editionStorageKey } from '../edition/policy';
import { exportCurrentSave } from '../store/save-backup';
import { SAVE_SCHEMA_VERSION, SAVE_STORAGE_KEY } from '../store/save-schema';

/**
 * 云存档客户端：只做「手动上传 / 手动下载」。
 *
 * 服务端是一个只存文件的柜子（server/cloud-saves.mjs），这里负责把设置页
 * 已经有的导出 / 导入能力接到它上面。存档内容原样上传、原样取回，结构校验
 * 仍然由 `importCurrentSave` 里的存档闸门负责，所以云端存了什么版本都能被
 * 正确地拒绝或接受。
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

async function describeFailure(response: Response): Promise<string> {
  if (response.status === 401) return '令牌无效或已失效';
  if (response.status === 404) return '云端没有这份存档';
  if (response.status === 413) return '存档超出云端大小上限';
  if (response.status === 409) return '云端存档数量已达上限';
  try {
    const body = await response.json() as { error?: unknown };
    if (typeof body.error === 'string' && body.error.length > 0) return body.error;
  } catch {
    // 没有 JSON 报错体时退回状态码。
  }
  return `云端返回 ${response.status}`;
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
  } catch {
    throw new Error('无法连接云存档服务，请检查地址与网络');
  }
  if (!response.ok) throw new Error(await describeFailure(response));
  return response;
}

export async function listCloudSaves(config: CloudSaveConfig): Promise<CloudSaveSummary[]> {
  const response = await request(config, '/saves');
  const body = await response.json() as { saves?: unknown };
  return Array.isArray(body.saves) ? body.saves as CloudSaveSummary[] : [];
}

export async function uploadCloudSave(
  config: CloudSaveConfig,
  input: { name: string; season: number; text: string },
): Promise<CloudSaveSummary> {
  const query = new URLSearchParams({
    name: input.name.trim().slice(0, MAX_NAME_LENGTH),
    season: String(Math.max(0, Math.trunc(input.season))),
    appVersion: APP_VERSION,
    schemaVersion: String(SAVE_SCHEMA_VERSION),
  });
  const response = await request(config, `/saves/${newSaveId()}?${query.toString()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: input.text,
  });
  return await response.json() as CloudSaveSummary;
}

/** 把当前存档原样上传；`season` 由调用方从当前世界读，避免再解析一遍存档。 */
export async function uploadCurrentSave(
  config: CloudSaveConfig,
  input: { name: string; season: number },
): Promise<CloudSaveSummary> {
  return uploadCloudSave(config, {
    name: input.name,
    season: input.season,
    text: exportCurrentSave(SAVE_STORAGE_KEY),
  });
}

export async function downloadCloudSave(config: CloudSaveConfig, id: string): Promise<string> {
  if (!isValidCloudSaveId(id)) throw new Error('存档 id 无效');
  const response = await request(config, `/saves/${id}`);
  return await response.text();
}

export async function deleteCloudSave(config: CloudSaveConfig, id: string): Promise<void> {
  if (!isValidCloudSaveId(id)) throw new Error('存档 id 无效');
  await request(config, `/saves/${id}`, { method: 'DELETE' });
}

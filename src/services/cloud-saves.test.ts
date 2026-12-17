// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeGameWorld } from '../engine/season/season-manager';
import { __resetCompressedStorageForTests, compressedStorage } from '../store/compressed-storage';
import { parseCurrentSave, SAVE_SCHEMA_VERSION, SAVE_STORAGE_KEY } from '../store/save-schema';
import {
  clearCloudSaveConfig,
  deleteCloudSave,
  downloadCloudSave,
  isValidCloudSaveId,
  listCloudSaves,
  normalizeBaseUrl,
  readCloudSaveConfig,
  uploadCloudSave,
  uploadCurrentSave,
  writeCloudSaveConfig,
} from './cloud-saves';

const config = { baseUrl: '/api', token: 'test-token-123456' };

interface FakeResponseInit {
  status?: number;
  body?: unknown;
  text?: string;
}

function fakeResponse(init: FakeResponseInit = {}): Response {
  const status = init.status ?? 200;
  const text = init.text ?? (init.body === undefined ? '' : JSON.stringify(init.body));
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(text) as unknown,
    text: async () => text,
  } as unknown as Response;
}

interface Call {
  url: string;
  init: RequestInit;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, init: init ?? {} };
    calls.push(call);
    return respond(call);
  }));
  return calls;
}

function seedCurrentSave() {
  const world = initializeGameWorld(20260730);
  const envelope = {
    version: SAVE_SCHEMA_VERSION,
    state: {
      world,
      initialized: true,
      lastResults: [],
      lastNews: [],
      favoriteTeamId: null,
      favoriteTeamIds: [],
      favoritePlayerIds: [],
      narrativeMemory: [],
    },
  };
  compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(envelope));
  return world;
}

beforeEach(() => {
  __resetCompressedStorageForTests();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cloud save config', () => {
  it('normalizes the base url', () => {
    expect(normalizeBaseUrl('  /api//  ')).toBe('/api');
    expect(normalizeBaseUrl('')).toBe('/api');
    expect(normalizeBaseUrl('https://saves.example/api/')).toBe('https://saves.example/api');
  });

  it('keeps the token in local storage only', () => {
    writeCloudSaveConfig({ baseUrl: '/api/', token: '  secret-token  ' });
    expect(readCloudSaveConfig()).toEqual({ baseUrl: '/api', token: 'secret-token' });
    clearCloudSaveConfig();
    expect(readCloudSaveConfig()).toBeNull();
  });

  it('ignores a broken or empty stored config', () => {
    localStorage.setItem('football-universe-cloud-saves', '{not json');
    expect(readCloudSaveConfig()).toBeNull();
    localStorage.setItem('football-universe-cloud-saves', JSON.stringify({ baseUrl: '/api', token: '   ' }));
    expect(readCloudSaveConfig()).toBeNull();
  });
});

describe('cloud save requests', () => {
  it('lists saves with the bearer token', async () => {
    const summary = {
      id: 'abc-123',
      name: '第 3 赛季',
      season: 3,
      appVersion: '4.86.0',
      schemaVersion: SAVE_SCHEMA_VERSION,
      savedAt: '2026-12-17T03:00:00.000Z',
      bytes: 2048,
      sha256: 'deadbeef',
    };
    const calls = mockFetch(() => fakeResponse({ body: { saves: [summary] } }));

    await expect(listCloudSaves(config)).resolves.toEqual([summary]);
    expect(calls[0].url).toBe('/api/saves');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer test-token-123456');
  });

  it('uploads the exact text with its metadata', async () => {
    const text = '{"version":26,"state":{"initialized":true}}';
    const calls = mockFetch(() => fakeResponse({ status: 201, body: { id: 'new-id', name: '备份', bytes: text.length } }));

    const meta = await uploadCloudSave(config, { name: ' 备份 ', season: 12, text });

    expect(meta).toMatchObject({ id: 'new-id', name: '备份' });
    expect(calls[0].init.method).toBe('PUT');
    expect(calls[0].init.body).toBe(text);
    const url = new URL(calls[0].url, 'https://football.example');
    expect(url.pathname).toMatch(/^\/api\/saves\/[a-z0-9-]+$/);
    expect(url.searchParams.get('name')).toBe('备份');
    expect(url.searchParams.get('season')).toBe('12');
    expect(url.searchParams.get('schemaVersion')).toBe(String(SAVE_SCHEMA_VERSION));
  });

  it('uploads the current save without rewriting it', async () => {
    const world = seedCurrentSave();
    const calls = mockFetch(() => fakeResponse({ status: 201, body: { id: 'new-id', name: '当前' } }));

    await uploadCurrentSave(config, { name: '当前', season: world.seasonState.seasonNumber });

    const body = calls[0].init.body as string;
    expect(() => parseCurrentSave(body)).not.toThrow();
    expect(JSON.parse(body).state.world.seasonState.seasonNumber).toBe(world.seasonState.seasonNumber);
  });

  it('downloads the stored text', async () => {
    const text = '{"version":26,"state":{}}';
    const calls = mockFetch(() => fakeResponse({ text }));

    await expect(downloadCloudSave(config, 'abc-123')).resolves.toBe(text);
    expect(calls[0].url).toBe('/api/saves/abc-123');
  });

  it('deletes a save', async () => {
    const calls = mockFetch(() => fakeResponse({ status: 204 }));

    await expect(deleteCloudSave(config, 'abc-123')).resolves.toBeUndefined();
    expect(calls[0].init.method).toBe('DELETE');
    expect(calls[0].url).toBe('/api/saves/abc-123');
  });

  it('refuses a traversal id before touching the network', async () => {
    const calls = mockFetch(() => fakeResponse({ text: '{}' }));

    expect(isValidCloudSaveId('../../etc/passwd')).toBe(false);
    expect(isValidCloudSaveId('abc-123')).toBe(true);
    await expect(downloadCloudSave(config, '../../etc/passwd')).rejects.toThrow('存档 id 无效');
    await expect(deleteCloudSave(config, '../secret')).rejects.toThrow('存档 id 无效');
    expect(calls).toHaveLength(0);
  });

  it('maps failures to readable messages', async () => {
    mockFetch(() => fakeResponse({ status: 401, body: { error: '令牌无效或已失效' } }));
    await expect(listCloudSaves(config)).rejects.toThrow('令牌无效或已失效');

    mockFetch(() => fakeResponse({ status: 404, body: { error: '云端没有这份存档' } }));
    await expect(downloadCloudSave(config, 'abc-123')).rejects.toThrow('云端没有这份存档');

    mockFetch(() => fakeResponse({ status: 413 }));
    await expect(listCloudSaves(config)).rejects.toThrow('存档超出云端大小上限');

    mockFetch(() => fakeResponse({ status: 500, body: { error: '云端内部错误' } }));
    await expect(listCloudSaves(config)).rejects.toThrow('云端内部错误');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    await expect(listCloudSaves(config)).rejects.toThrow('无法连接云存档服务');
  });
});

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
  stream?: boolean;
}

function fakeResponse(init: FakeResponseInit = {}): Response {
  const status = init.status ?? 200;
  const text = init.text ?? (init.body === undefined ? '' : JSON.stringify(init.body));
  const base = {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(text) as unknown,
    text: async () => text,
  };
  if (!init.stream) return base as unknown as Response;
  const bytes = new TextEncoder().encode(text);
  const middle = Math.floor(bytes.length / 2);
  return {
    ...base,
    headers: new Headers(),
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, middle));
        controller.enqueue(bytes.slice(middle));
        controller.close();
      },
    }),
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

interface XhrCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

type XhrResult = { status: number; responseText: string } | 'network' | 'hang';

class FakeXHR {
  static calls: XhrCall[] = [];
  static responder: (call: XhrCall) => XhrResult = () => ({
    status: 201,
    responseText: '{"id":"new-id","name":"备份"}',
  });

  upload = {
    listeners: [] as Array<(event: unknown) => void>,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      if (type === 'progress') this.upload.listeners.push(listener);
    },
  };

  private listeners: Record<string, Array<(event: unknown) => void>> = {};
  status = 0;
  responseText = '';
  method = '';
  url = '';
  headers: Record<string, string> = {};
  aborted = false;

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    (this.listeners[type] ??= []).push(listener);
  }

  private emit(type: string, event: unknown): void {
    for (const listener of this.listeners[type] ?? []) listener(event);
  }

  abort(): void {
    this.aborted = true;
    this.emit('abort', {});
  }

  send(body: unknown): void {
    const call: XhrCall = { method: this.method, url: this.url, headers: { ...this.headers }, body };
    FakeXHR.calls.push(call);
    const result = FakeXHR.responder(call);
    if (result === 'hang') return;
    if (result === 'network') {
      this.emit('error', {});
      return;
    }
    const total = typeof body === 'string'
      ? new TextEncoder().encode(body).byteLength
      : (body as Blob).size;
    for (const listener of this.upload.listeners) {
      listener({ lengthComputable: true, loaded: Math.floor(total / 2), total });
    }
    this.status = result.status;
    this.responseText = result.responseText;
    this.emit('load', {});
  }
}

function mockXhr(responder?: (call: XhrCall) => XhrResult): XhrCall[] {
  FakeXHR.calls = [];
  if (responder) FakeXHR.responder = responder;
  vi.stubGlobal('XMLHttpRequest', FakeXHR);
  return FakeXHR.calls;
}

/** 用直通变换顶掉真实压缩：只验证请求头与请求体形状，不依赖运行环境里的 CompressionStream。 */
function stubCompressionStream(): void {
  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
    },
  });
  vi.stubGlobal('CompressionStream', class {
    readable = transform.readable;
    writable = transform.writable;
  });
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
  FakeXHR.calls = [];
  FakeXHR.responder = () => ({ status: 201, responseText: '{"id":"new-id","name":"备份"}' });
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
    const calls = mockFetch(() => fakeResponse({ body: { saves: [summary], capabilities: { gzip: true } } }));

    await expect(listCloudSaves(config)).resolves.toEqual({ saves: [summary], gzip: true });
    expect(calls[0].url).toBe('/api/saves');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer test-token-123456');
  });

  it('treats a server without capabilities as no gzip', async () => {
    mockFetch(() => fakeResponse({ body: { saves: [] } }));
    await expect(listCloudSaves(config)).resolves.toEqual({ saves: [], gzip: false });
  });

  it('uploads the exact text with its metadata', async () => {
    const text = '{"version":26,"state":{"initialized":true}}';
    const calls = mockXhr();
    const progress: Array<{ phase: string; loaded: number; total: number }> = [];

    const meta = await uploadCloudSave(config, {
      name: ' 备份 ',
      season: 12,
      text,
      onProgress: (entry) => progress.push(entry),
    });

    expect(meta).toMatchObject({ id: 'new-id', name: '备份' });
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].body).toBe(text);
    expect(calls[0].headers.Authorization).toBe('Bearer test-token-123456');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(calls[0].headers['Content-Encoding']).toBeUndefined();
    const url = new URL(calls[0].url, 'https://football.example');
    expect(url.pathname).toMatch(/^\/api\/saves\/[a-z0-9-]+$/);
    expect(url.searchParams.get('name')).toBe('备份');
    expect(url.searchParams.get('season')).toBe('12');
    expect(url.searchParams.get('schemaVersion')).toBe(String(SAVE_SCHEMA_VERSION));
    expect(progress).toEqual([{ phase: 'upload', loaded: Math.floor(text.length / 2), total: text.length }]);
  });

  it('sends gzip with the encoding header when the server accepts it', async () => {
    stubCompressionStream();
    const text = '{"version":26,"state":{"initialized":true}}';
    const calls = mockXhr();

    await uploadCloudSave(config, { name: '压缩', season: 4, text, gzip: true });

    expect(calls[0].headers['Content-Encoding']).toBe('gzip');
    expect(typeof calls[0].body).toBe('object');
    expect((calls[0].body as { size: number }).size).toBeGreaterThan(0);
  });

  it('falls back to plain text when the browser cannot compress', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const text = '{"version":26,"state":{"initialized":true}}';
    const calls = mockXhr();

    await uploadCloudSave(config, { name: '退回明文', season: 4, text, gzip: true });

    expect(calls[0].headers['Content-Encoding']).toBeUndefined();
    expect(calls[0].body).toBe(text);
  });

  it('uploads the current save as compact JSON without rewriting it', async () => {
    const world = seedCurrentSave();
    const calls = mockXhr();
    const phases: string[] = [];

    await uploadCurrentSave(config, {
      name: '当前',
      season: world.seasonState.seasonNumber,
      onProgress: (entry) => phases.push(entry.phase),
    });

    const body = calls[0].body as string;
    expect(() => parseCurrentSave(body)).not.toThrow();
    expect(JSON.parse(body).state.world.seasonState.seasonNumber).toBe(world.seasonState.seasonNumber);
    expect(body).not.toContain('\n  "version"');
    expect(phases[0]).toBe('pack');
  });

  it('downloads the stored text', async () => {
    const text = '{"version":26,"state":{}}';
    const calls = mockFetch(() => fakeResponse({ text }));

    await expect(downloadCloudSave(config, 'abc-123')).resolves.toBe(text);
    expect(calls[0].url).toBe('/api/saves/abc-123');
  });

  it('streams the download and reports progress against the listed size', async () => {
    const text = '{"version":26,"state":{"world":{"marker":"流式"}}}';
    mockFetch(() => fakeResponse({ text, stream: true }));
    const progress: Array<{ phase: string; loaded: number; total: number }> = [];
    const expectedBytes = new TextEncoder().encode(text).byteLength;

    await expect(downloadCloudSave(config, 'abc-123', {
      expectedBytes,
      onProgress: (entry) => progress.push(entry),
    })).resolves.toBe(text);

    expect(progress.length).toBe(2);
    expect(progress[0].phase).toBe('download');
    expect(progress[0].total).toBe(expectedBytes);
    expect(progress[progress.length - 1].loaded).toBe(expectedBytes);
  });

  it('deletes a save', async () => {
    const calls = mockFetch(() => fakeResponse({ status: 204 }));

    await expect(deleteCloudSave(config, 'abc-123')).resolves.toBeUndefined();
    expect(calls[0].url).toBe('/api/saves/abc-123');
    expect(calls[0].init.method).toBe('DELETE');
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

  it('maps upload failures to readable messages', async () => {
    const text = '{"version":26,"state":{}}';
    mockXhr(() => ({ status: 401, responseText: '{"error":"令牌无效或已失效"}' }));
    await expect(uploadCloudSave(config, { name: 'x', season: 1, text })).rejects.toThrow('令牌无效或已失效');

    mockXhr(() => ({ status: 413, responseText: '' }));
    await expect(uploadCloudSave(config, { name: 'x', season: 1, text })).rejects.toThrow('存档超出云端大小上限');

    mockXhr(() => 'network');
    await expect(uploadCloudSave(config, { name: 'x', season: 1, text })).rejects.toThrow('无法连接云存档服务');
  });

  it('cancels an upload through the abort signal', async () => {
    const controller = new AbortController();
    mockXhr(() => 'hang');
    const pending = uploadCloudSave(config, {
      name: 'x',
      season: 1,
      text: '{"version":26,"state":{}}',
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

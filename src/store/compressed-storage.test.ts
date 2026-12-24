// @vitest-environment jsdom
import { compressToUTF16, decompressFromUTF16 } from 'lz-string';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import {
  compressedStorage,
  __flushCompressedStorageForTests,
  __resetCompressedStorageForTests,
  queueCompressedJSONValue,
  syncCompressedStorageOwner,
} from './compressed-storage';
import type { CompressionWorkerRequest, CompressionWorkerResponse } from './compression-worker';

class FakeCompressionWorker {
  static latest: FakeCompressionWorker | null = null;
  readonly requests: CompressionWorkerRequest[] = [];
  private messageListener: ((event: MessageEvent<CompressionWorkerResponse>) => void) | null = null;
  private errorListener: ((event: ErrorEvent) => void) | null = null;

  constructor() {
    FakeCompressionWorker.latest = this;
  }

  addEventListener(type: string, listener: EventListener): void {
    if (type === 'message') {
      this.messageListener = listener as (event: MessageEvent<CompressionWorkerResponse>) => void;
    } else if (type === 'error') {
      this.errorListener = listener as (event: ErrorEvent) => void;
    }
  }

  postMessage(request: CompressionWorkerRequest): void {
    this.requests.push(request);
  }

  respond(index: number): void {
    const request = this.requests[index];
    const text = request.serialized ? String(request.payload) : JSON.stringify(request.payload);
    this.messageListener?.({
      data: {
        name: request.name,
        revision: request.revision,
        compressed: compressToUTF16(text),
      },
    } as MessageEvent<CompressionWorkerResponse>);
  }

  fail(): void {
    this.errorListener?.({ message: 'worker failed' } as ErrorEvent);
  }

  terminate(): void {}
}

function readJSON(name: string): unknown {
  return JSON.parse(compressedStorage.getItem(name) as string);
}

/** What is on disk, ignoring any write this page is still holding in memory. */
function readDiskJSON(name: string): unknown {
  return JSON.parse(decompressFromUTF16(localStorage.getItem(name) as string));
}

beforeEach(() => {
  __resetCompressedStorageForTests();
  __flushCompressedStorageForTests();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  __resetCompressedStorageForTests();
  FakeCompressionWorker.latest = null;
});

describe('compressedStorage', () => {
  it('round-trip: setItem → getItem returns the same value (in-memory pending)', () => {
    const value = JSON.stringify({ a: 1, b: 'hello', nested: { x: [1, 2, 3] } });
    compressedStorage.setItem('test', value);
    // Immediate getItem reads the pending in-memory buffer (no flush yet).
    expect(compressedStorage.getItem('test')).toBe(value);
  });

  it('round-trip after flush: writes survive localStorage', () => {
    const value = JSON.stringify({ a: 1, b: 'hello' });
    compressedStorage.setItem('test', value);
    __flushCompressedStorageForTests();
    // Now the in-memory pending is cleared; getItem decompresses from localStorage.
    expect(compressedStorage.getItem('test')).toBe(value);
  });

  it('compressed bytes on disk are significantly smaller than plaintext', () => {
    // Build a payload that simulates a real-ish game state — lots of
    // repeated keys + numeric IDs (which LZ-string handles well).
    const payload = JSON.stringify({
      squads: Object.fromEntries(
        Array.from({ length: 20 }, (_, t) => [
          `team-${t}`,
          Array.from({ length: 25 }, (_, p) => ({
            uuid: `p-${t}-${p}`,
            teamId: `team-${t}`,
            name: 'Player Name',
            number: p + 1,
            position: 'FW',
            rating: 70 + p,
            peakRating: 80,
            peakAge: 27,
            goalScoring: 50,
            marketValue: 20,
            age: 25,
          })),
        ]),
      ),
    });

    compressedStorage.setItem('test', payload);
    __flushCompressedStorageForTests();
    const onDisk = localStorage.getItem('test');
    expect(onDisk).not.toBeNull();
    // At least 2× compression on a payload this redundant
    expect(onDisk!.length).toBeLessThan(payload.length / 2);
  });

  it('reports conservative on-disk bytes after a successful write', () => {
    const onSize = vi.fn();
    window.addEventListener('football-save-size', onSize);
    compressedStorage.setItem('size-event', JSON.stringify({ season: 20 }));
    __flushCompressedStorageForTests();

    const onDisk = localStorage.getItem('size-event')!;
    expect(onSize).toHaveBeenCalledWith(expect.objectContaining({
      detail: { name: 'size-event', bytes: onDisk.length * 2 },
    }));
    window.removeEventListener('football-save-size', onSize);
  });

  it('reads an uncompressed current JSON representation', () => {
    const plain = JSON.stringify({ current: true });
    localStorage.setItem('plain', plain);
    const read = compressedStorage.getItem('plain');
    expect(read).toBe(plain);
  });

  it('handles missing keys by returning null', () => {
    expect(compressedStorage.getItem('nope')).toBeNull();
  });

  it('removeItem removes the key (and cancels any pending write)', () => {
    compressedStorage.setItem('todelete', 'value');
    compressedStorage.removeItem('todelete');
    __flushCompressedStorageForTests();
    expect(localStorage.getItem('todelete')).toBeNull();
  });

  it('debounces rapid writes — only one compress lands per debounce window', () => {
    // Set the same key 5 times rapidly with different values.
    for (let i = 0; i < 5; i++) {
      compressedStorage.setItem('debounce', JSON.stringify({ count: i }));
    }
    // Before flush, localStorage has nothing yet (debounced).
    expect(localStorage.getItem('debounce')).toBeNull();
    // After flush, only the LAST value persists.
    __flushCompressedStorageForTests();
    const read = compressedStorage.getItem('debounce');
    expect(read).toBe(JSON.stringify({ count: 4 }));
  });

  it('flushes the newest pending write when the page is hidden', () => {
    compressedStorage.setItem('pagehide', JSON.stringify({ count: 1 }));
    compressedStorage.setItem('pagehide', JSON.stringify({ count: 2 }));

    window.dispatchEvent(new Event('pagehide'));

    expect(localStorage.getItem('pagehide')).not.toBeNull();
    expect(compressedStorage.getItem('pagehide')).toBe(JSON.stringify({ count: 2 }));
  });

  it('retains the newest pending save and emits an error when disk quota fails', () => {
    const value = JSON.stringify({ season: 42 });
    const onError = vi.fn();
    window.addEventListener('football-save-error', onError);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });

    compressedStorage.setItem('quota-save', value);
    __flushCompressedStorageForTests();

    expect(compressedStorage.getItem('quota-save')).toBe(value);
    expect(onError).toHaveBeenCalledOnce();
    setItem.mockRestore();
    __flushCompressedStorageForTests();
    expect(compressedStorage.getItem('quota-save')).toBe(value);
    window.removeEventListener('football-save-error', onError);
  });

  it('serializes objects in the worker and ignores stale revision responses', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeCompressionWorker);

    queueCompressedJSONValue('worker-save', { season: 1 });
    vi.advanceTimersByTime(250);
    const worker = FakeCompressionWorker.latest!;
    expect(worker.requests).toHaveLength(1);
    expect(localStorage.getItem('worker-save')).toBeNull();

    queueCompressedJSONValue('worker-save', { season: 2 });
    vi.advanceTimersByTime(250);
    expect(worker.requests).toHaveLength(2);

    worker.respond(0);
    expect(localStorage.getItem('worker-save')).toBeNull();

    worker.respond(1);
    expect(readJSON('worker-save')).toEqual({ season: 2 });
  });

  it('falls back synchronously to the newest value when the worker fails', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeCompressionWorker);

    queueCompressedJSONValue('worker-fallback', { season: 9 });
    vi.advanceTimersByTime(250);
    FakeCompressionWorker.latest!.fail();

    expect(readJSON('worker-fallback')).toEqual({ season: 9 });
    expect(localStorage.getItem('worker-fallback')).not.toBeNull();
  });

  it('pagehide commits an in-flight revision and rejects its later worker response', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeCompressionWorker);

    queueCompressedJSONValue('pagehide-worker', { season: 12 });
    vi.advanceTimersByTime(250);
    const worker = FakeCompressionWorker.latest!;
    window.dispatchEvent(new Event('pagehide'));
    expect(readJSON('pagehide-worker')).toEqual({ season: 12 });

    worker.respond(0);
    expect(readJSON('pagehide-worker')).toEqual({ season: 12 });
  });

  it('visibility hide synchronously commits the newest pending revision', () => {
    queueCompressedJSONValue('visibility-save', { season: 14 });
    const visibilityState = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    document.dispatchEvent(new Event('visibilitychange'));

    expect(readJSON('visibility-save')).toEqual({ season: 14 });
    expect(localStorage.getItem('visibility-save')).not.toBeNull();
    visibilityState.mockRestore();
  });

  it('retries a quota failure on its own and reports recovery once', () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const onRecovered = vi.fn();
    window.addEventListener('football-save-error', onError);
    window.addEventListener('football-save-recovered', onRecovered);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });

    compressedStorage.setItem('retry-save', JSON.stringify({ season: 7 }));
    vi.advanceTimersByTime(250);
    expect(localStorage.getItem('retry-save')).toBeNull();
    expect(onError).toHaveBeenCalledOnce();

    // The retry runs without any new state change, and a second failed attempt
    // does not repeat the error event.
    vi.advanceTimersByTime(10_000);
    expect(localStorage.getItem('retry-save')).toBeNull();
    expect(onError).toHaveBeenCalledOnce();

    setItem.mockRestore();
    vi.advanceTimersByTime(20_000);
    expect(readJSON('retry-save')).toEqual({ season: 7 });
    expect(onRecovered).toHaveBeenCalledOnce();
    window.removeEventListener('football-save-error', onError);
    window.removeEventListener('football-save-recovered', onRecovered);
  });
});

describe('compressedStorage 跨标签页归属', () => {
  /** A second module instance stands in for a second tab: same localStorage, its own tab id. */
  async function openOtherTab() {
    vi.resetModules();
    return import('./compressed-storage');
  }

  it('两个标签页都开着时先写的赢，后写的被拒且不进磁盘', async () => {
    const otherTab = await openOtherTab();
    const onConflict = vi.fn();
    window.addEventListener('football-save-conflict', onConflict);
    try {
      syncCompressedStorageOwner('shared');
      otherTab.syncCompressedStorageOwner('shared');

      compressedStorage.setItem('shared', JSON.stringify({ from: 'A' }));
      __flushCompressedStorageForTests();
      otherTab.compressedStorage.setItem('shared', JSON.stringify({ from: 'B' }));
      otherTab.__flushCompressedStorageForTests();

      expect(readJSON('shared')).toEqual({ from: 'A' });
      expect(onConflict).toHaveBeenCalledOnce();
      // 后写的那个标签页内存里仍是自己的进度，导出拿得到。
      expect(JSON.parse(otherTab.compressedStorage.getItem('shared') as string)).toEqual({ from: 'B' });

      // 卸载也不能把过期的那一页写回去。
      window.dispatchEvent(new Event('pagehide'));
      expect(readJSON('shared')).toEqual({ from: 'A' });

      // 重新载入（重新水合）之后，这一页可以接着写。
      otherTab.syncCompressedStorageOwner('shared');
      otherTab.compressedStorage.setItem('shared', JSON.stringify({ from: 'B-again' }));
      otherTab.__flushCompressedStorageForTests();
      expect(readJSON('shared')).toEqual({ from: 'B-again' });
    } finally {
      window.removeEventListener('football-save-conflict', onConflict);
      otherTab.__resetCompressedStorageForTests();
    }
  });

  it('一个标签页重置后，另一个标签页的写入被拒，存档不会复活', async () => {
    const otherTab = await openOtherTab();
    try {
      compressedStorage.setItem('shared', JSON.stringify({ from: 'A' }));
      __flushCompressedStorageForTests();
      otherTab.syncCompressedStorageOwner('shared');

      compressedStorage.removeItem('shared');
      otherTab.compressedStorage.setItem('shared', JSON.stringify({ from: 'B' }));
      otherTab.__flushCompressedStorageForTests();

      expect(localStorage.getItem('shared')).toBeNull();
    } finally {
      otherTab.__resetCompressedStorageForTests();
    }
  });

  it('导入存档的标签页接管归属，原来的标签页随后被拒', async () => {
    const otherTab = await openOtherTab();
    try {
      compressedStorage.setItem('shared', JSON.stringify({ from: 'A' }));
      __flushCompressedStorageForTests();
      otherTab.syncCompressedStorageOwner('shared');

      otherTab.replaceCompressedStorageItem('shared', JSON.stringify({ from: 'B-import' }));
      otherTab.compressedStorage.setItem('shared', JSON.stringify({ from: 'B-next' }));
      otherTab.__flushCompressedStorageForTests();
      expect(readDiskJSON('shared')).toEqual({ from: 'B-next' });

      compressedStorage.setItem('shared', JSON.stringify({ from: 'A-stale' }));
      __flushCompressedStorageForTests();
      // 磁盘上仍是导入那一页的存档：过期标签页的写入留在它自己的内存里。
      expect(readDiskJSON('shared')).toEqual({ from: 'B-next' });
      expect(readJSON('shared')).toEqual({ from: 'A-stale' });
    } finally {
      otherTab.__resetCompressedStorageForTests();
    }
  });

  it('别的标签页写存档时，这一页立刻收到冲突事件', () => {
    syncCompressedStorageOwner('shared');
    const onConflict = vi.fn();
    window.addEventListener('football-save-conflict', onConflict);

    window.dispatchEvent(new StorageEvent('storage', { key: 'shared', newValue: 'written elsewhere' }));

    expect(onConflict).toHaveBeenCalledOnce();
    window.removeEventListener('football-save-conflict', onConflict);
  });

  it('从未同步过的 key 第一次写就是它的主人，已有别人写过则被拒', () => {
    localStorage.setItem('foreign:owner', 'other-tab:3');
    const onConflict = vi.fn();
    window.addEventListener('football-save-conflict', onConflict);

    compressedStorage.setItem('foreign', JSON.stringify({ from: 'B' }));
    __flushCompressedStorageForTests();

    expect(localStorage.getItem('foreign')).toBeNull();
    expect(onConflict).toHaveBeenCalledOnce();
    window.removeEventListener('football-save-conflict', onConflict);
  });

  it('压缩在途时别的标签页写了存档，这一页的写入仍然被拒', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeCompressionWorker);
    syncCompressedStorageOwner('shared');
    const onConflict = vi.fn();
    window.addEventListener('football-save-conflict', onConflict);

    queueCompressedJSONValue('shared', { from: 'A' });
    vi.advanceTimersByTime(250);
    const worker = FakeCompressionWorker.latest!;
    expect(worker.requests).toHaveLength(1);
    expect(localStorage.getItem('shared')).toBeNull();

    // 一个还在跑旧版本、不写归属戳的标签页先把存档写进了磁盘：戳没变，只有冲突标记能拦住。
    localStorage.setItem('shared', compressToUTF16(JSON.stringify({ from: 'B' })));
    window.dispatchEvent(new StorageEvent('storage', { key: 'shared', newValue: 'written elsewhere' }));
    expect(onConflict).toHaveBeenCalledOnce();

    // Worker 这时才算完：这一页的世界已经过期，不能落地。
    worker.respond(0);
    expect(readDiskJSON('shared')).toEqual({ from: 'B' });
    // 这一页内存里仍是自己的进度，导出拿得到。
    expect(readJSON('shared')).toEqual({ from: 'A' });
    window.removeEventListener('football-save-conflict', onConflict);
  });
});

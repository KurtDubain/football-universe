import { compressToUTF16, decompressFromUTF16 } from 'lz-string';
import type { StateStorage } from 'zustand/middleware';
import type { CompressionWorkerRequest, CompressionWorkerResponse } from './compression-worker';
import { conservativeUTF16Bytes } from './save-budget';

/**
 * Debounced, compressed persistence for the game save.
 *
 * Runtime Zustand envelopes are queued as objects so JSON serialization and
 * LZ compression can both happen in a Worker. Plain string callers remain
 * supported for import/export and focused storage tests. The newest queued
 * revision always wins; stale Worker responses are ignored.
 *
 * Every key also carries an owner stamp in a sibling `<key>:owner` entry: the
 * tab that last wrote it and a sequence number. A tab may only write while the
 * stamp on disk is still the one it last read or wrote, so a second tab holding
 * an older world in memory cannot overwrite newer progress, and a reset or an
 * import in one tab takes ownership away from the others.
 */

const WRITE_DEBOUNCE_MS = 250;
const WRITE_RETRY_MS = 10_000;
const WRITE_RETRY_MAX_MS = 60_000;
const OWNER_KEY_SUFFIX = ':owner';

interface PendingWrite {
  revision: number;
  payload: unknown;
  serialized: boolean;
}

interface OwnerStamp {
  tab: string;
  seq: number;
}

const writeQueue = new Map<string, PendingWrite>();
const inFlight = new Map<string, number>();
const postMessageCosts = new Map<number, number>();
/** Per key: the stamp this tab last read from or wrote to disk. */
const syncedOwners = new Map<string, OwnerStamp | null>();
/** Keys another tab has written since this tab last synced with them. */
const conflictedNames = new Set<string>();
/** Keys whose newest write failed, so the failure is reported once, not per retry. */
const failedNames = new Set<string>();
let nextRevision = 1;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempts = 0;
let compressionWorker: Worker | null = null;
let workerUnavailable = false;
const TAB_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export interface CompressedStorageReadPerformance {
  source: 'missing' | 'pending' | 'plain' | 'compressed';
  storageReadMs: number;
  decompressionMs: number;
  compressedChars: number;
  decompressedChars: number;
}

let latestReadPerformance: CompressedStorageReadPerformance | null = null;

function nowMs(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function recordReadPerformance(performanceEntry: CompressedStorageReadPerformance): void {
  latestReadPerformance = performanceEntry;
}

function serializePending(entry: PendingWrite): string {
  return entry.serialized ? String(entry.payload) : JSON.stringify(entry.payload);
}

function emitSaveError(name: string, error?: unknown): void {
  // Retries re-run the same write; the console line and the UI event fire once
  // per failure episode, and a later successful write clears the episode.
  if (failedNames.has(name)) return;
  failedNames.add(name);
  console.error('[compressed-storage] write failed for', name, error);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('football-save-error', { detail: { name } }));
  }
}

function ownerKey(name: string): string {
  return name + OWNER_KEY_SUFFIX;
}

function readOwnerStamp(name: string): OwnerStamp | null {
  try {
    const raw = localStorage.getItem(ownerKey(name));
    if (!raw) return null;
    // `<tab>:<seq>` stays a plain string: reading it must not cost a JSON.parse
    // of its own on the hydration path.
    const separator = raw.lastIndexOf(':');
    if (separator <= 0) return null;
    const seq = Number(raw.slice(separator + 1));
    return Number.isInteger(seq) ? { tab: raw.slice(0, separator), seq } : null;
  } catch {
    return null;
  }
}

function sameOwner(a: OwnerStamp | null, b: OwnerStamp | null): boolean {
  if (a === null || b === null) return a === b;
  return a.tab === b.tab && a.seq === b.seq;
}

/**
 * The stamp this tab may still write under, or `undefined` when another tab
 * has written since this tab last synced. A key nobody has synced yet counts
 * as "no stamp", so the first writer of a fresh key owns it.
 */
function verifiedOwner(name: string): OwnerStamp | null | undefined {
  const onDisk = readOwnerStamp(name);
  const known = syncedOwners.has(name) ? syncedOwners.get(name) ?? null : null;
  return sameOwner(onDisk, known) ? onDisk : undefined;
}

function markConflict(name: string): void {
  if (conflictedNames.has(name)) return;
  conflictedNames.add(name);
  console.error('[compressed-storage] another tab owns', name);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('football-save-conflict', { detail: { name } }));
  }
}

/**
 * Record this tab as the owner once its payload is on disk. The stamp write
 * itself can fail on a full quota; the save has already landed, so the stamp
 * on disk stays the baseline and the next comparison still passes.
 */
function takeOwnership(name: string, verified: OwnerStamp | null): void {
  const next: OwnerStamp = { tab: TAB_ID, seq: (verified?.seq ?? 0) + 1 };
  try {
    localStorage.setItem(ownerKey(name), `${TAB_ID}:${next.seq}`);
    syncedOwners.set(name, next);
  } catch {
    syncedOwners.set(name, verified);
  }
}

function scheduleRetry(): void {
  if (retryTimer != null) return;
  const delay = Math.min(WRITE_RETRY_MAX_MS, WRITE_RETRY_MS * 2 ** retryAttempts);
  retryAttempts += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (writeQueue.size > 0) flushWrites();
  }, delay);
}

function persistCompressed(name: string, entry: PendingWrite, compressed: string): void {
  // A conflict can be raised while the Worker is still compressing: another tab
  // wrote, or a tab on an older build wrote without touching the stamp. The
  // stamp comparison cannot see the second case, so the flag has to be
  // authoritative on this path too — otherwise a stale world lands after the
  // banner has already told the player this page stopped writing.
  if (conflictedNames.has(name)) return;

  const owner = verifiedOwner(name);
  if (owner === undefined) {
    // Another tab wrote first, so this page's world is older than the save on
    // disk. Keep the queued write: exporting this page hands over that progress
    // instead of losing it, and nothing of it reaches localStorage.
    markConflict(name);
    return;
  }
  try {
    localStorage.setItem(name, compressed);
    takeOwnership(name, owner);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('football-save-size', {
        detail: { name, bytes: conservativeUTF16Bytes(compressed) },
      }));
    }
    if (writeQueue.get(name)?.revision === entry.revision) writeQueue.delete(name);
    retryAttempts = 0;
    if (failedNames.delete(name) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('football-save-recovered', { detail: { name } }));
    }
  } catch (error) {
    emitSaveError(name, error);
    scheduleRetry();
  }
}

function persistSynchronously(name: string, entry: PendingWrite): void {
  try {
    persistCompressed(name, entry, compressToUTF16(serializePending(entry)));
  } catch (error) {
    console.error('[compressed-storage] serialization failed for', name, error);
    emitSaveError(name);
  }
}

function flushWritesSynchronously(): void {
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  for (const [name, entry] of [...writeQueue]) {
    // Unloading a stale tab must not push its older world over another tab's save.
    if (conflictedNames.has(name)) continue;
    inFlight.delete(name);
    postMessageCosts.delete(entry.revision);
    persistSynchronously(name, entry);
  }
}

function disableWorker(): void {
  compressionWorker?.terminate();
  compressionWorker = null;
  workerUnavailable = true;
  inFlight.clear();
}

function handleWorkerMessage(event: MessageEvent<CompressionWorkerResponse>): void {
  const response = event.data;
  const postMessageMs = postMessageCosts.get(response.revision) ?? 0;
  postMessageCosts.delete(response.revision);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('football-save-performance', {
      detail: {
        revision: response.revision,
        postMessageMs,
        serializationMs: response.serializationMs ?? 0,
        compressionMs: response.compressionMs ?? 0,
      },
    }));
  }
  if (inFlight.get(response.name) === response.revision) inFlight.delete(response.name);

  const pending = writeQueue.get(response.name);
  if (!pending || pending.revision !== response.revision) return;

  if (response.error || response.compressed == null) {
    console.error('[compressed-storage] worker failed for', response.name, response.error);
    disableWorker();
    flushWritesSynchronously();
    return;
  }

  persistCompressed(response.name, pending, response.compressed);
}

function getCompressionWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === 'undefined') return null;
  if (compressionWorker) return compressionWorker;
  try {
    compressionWorker = new Worker(new URL('./compression-worker.ts', import.meta.url), { type: 'module' });
    compressionWorker.addEventListener('message', handleWorkerMessage);
    compressionWorker.addEventListener('error', (event) => {
      console.error('[compressed-storage] worker unavailable', event.error ?? event.message);
      disableWorker();
      flushWritesSynchronously();
    });
    return compressionWorker;
  } catch (error) {
    console.warn('[compressed-storage] falling back to main-thread compression', error);
    workerUnavailable = true;
    return null;
  }
}

function flushWrites(): void {
  flushTimer = null;
  const worker = getCompressionWorker();
  if (!worker) {
    flushWritesSynchronously();
    return;
  }

  for (const [name, entry] of writeQueue) {
    if (conflictedNames.has(name)) continue;
    if (inFlight.get(name) === entry.revision) continue;
    const request: CompressionWorkerRequest = {
      name,
      revision: entry.revision,
      payload: entry.payload,
      serialized: entry.serialized,
    };
    try {
      inFlight.set(name, entry.revision);
      const postStart = performance.now();
      worker.postMessage(request);
      postMessageCosts.set(entry.revision, performance.now() - postStart);
    } catch (error) {
      console.warn('[compressed-storage] worker postMessage failed; using fallback', error);
      disableWorker();
      flushWritesSynchronously();
      return;
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer != null) clearTimeout(flushTimer);
  flushTimer = setTimeout(flushWrites, WRITE_DEBOUNCE_MS);
}

function queueWrite(name: string, payload: unknown, serialized: boolean): void {
  writeQueue.set(name, { revision: nextRevision++, payload, serialized });
  scheduleFlush();
}

if (typeof window !== 'undefined') {
  const sync = () => {
    if (writeQueue.size > 0) flushWritesSynchronously();
  };
  window.addEventListener('beforeunload', sync);
  window.addEventListener('pagehide', sync);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sync();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null) {
      // The whole origin was cleared, so nothing this tab remembers is on disk.
      for (const name of [...syncedOwners.keys()]) markConflict(name);
      return;
    }
    // Another tab wrote the save itself. A tab still on an older build writes
    // no stamp, so this branch cannot be dropped in favour of the stamp check.
    if (syncedOwners.has(event.key)) {
      markConflict(event.key);
      return;
    }
    if (!event.key.endsWith(OWNER_KEY_SUFFIX)) return;
    const name = event.key.slice(0, -OWNER_KEY_SUFFIX.length);
    if (syncedOwners.has(name) && !sameOwner(readOwnerStamp(name), syncedOwners.get(name) ?? null)) {
      markConflict(name);
    }
  });
}

/** This tab has just hydrated a key from disk: later writes are measured against that stamp. */
export function syncCompressedStorageOwner(name: string): void {
  syncedOwners.set(name, readOwnerStamp(name));
  conflictedNames.delete(name);
  failedNames.delete(name);
}

export const compressedStorage: StateStorage = {
  getItem: (name): string | null => {
    const pending = writeQueue.get(name);
    if (pending) {
      const serialized = serializePending(pending);
      recordReadPerformance({
        source: 'pending',
        storageReadMs: 0,
        decompressionMs: 0,
        compressedChars: 0,
        decompressedChars: serialized.length,
      });
      return serialized;
    }

    const readStart = nowMs();
    const raw = localStorage.getItem(name);
    const storageReadMs = nowMs() - readStart;
    if (raw == null) {
      recordReadPerformance({
        source: 'missing',
        storageReadMs,
        decompressionMs: 0,
        compressedChars: 0,
        decompressedChars: 0,
      });
      return null;
    }
    if (raw.length > 0 && raw[0] === '{') {
      recordReadPerformance({
        source: 'plain',
        storageReadMs,
        decompressionMs: 0,
        compressedChars: raw.length,
        decompressedChars: raw.length,
      });
      return raw;
    }

    const decompressionStart = nowMs();
    try {
      const decompressed = decompressFromUTF16(raw);
      const value = decompressed && decompressed.length > 0 ? decompressed : raw;
      recordReadPerformance({
        source: 'compressed',
        storageReadMs,
        decompressionMs: nowMs() - decompressionStart,
        compressedChars: raw.length,
        decompressedChars: value.length,
      });
      return value;
    } catch {
      recordReadPerformance({
        source: 'compressed',
        storageReadMs,
        decompressionMs: nowMs() - decompressionStart,
        compressedChars: raw.length,
        decompressedChars: raw.length,
      });
      return raw;
    }
  },
  setItem: (name, value): void => queueWrite(name, value, true),
  removeItem: (name): void => {
    const revision = writeQueue.get(name)?.revision ?? inFlight.get(name);
    writeQueue.delete(name);
    inFlight.delete(name);
    if (revision != null) postMessageCosts.delete(revision);
    conflictedNames.delete(name);
    failedNames.delete(name);
    // A reset or a discard is an explicit takeover: the save another tab still
    // holds in memory must not come back through that tab's next write.
    const owner = readOwnerStamp(name);
    localStorage.removeItem(name);
    takeOwnership(name, owner);
  },
};

/** Queue a JSON-compatible value without serializing it on the main thread. */
export function queueCompressedJSONValue(name: string, value: unknown): void {
  queueWrite(name, value, false);
}

/** Replace one save synchronously, cancelling any stale queued revision. */
export function replaceCompressedStorageItem(name: string, value: string): void {
  const revision = writeQueue.get(name)?.revision ?? inFlight.get(name);
  writeQueue.delete(name);
  inFlight.delete(name);
  if (revision != null) postMessageCosts.delete(revision);
  if (writeQueue.size === 0 && flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  conflictedNames.delete(name);
  failedNames.delete(name);
  // An import is an explicit overwrite, so it takes ownership unconditionally.
  const owner = readOwnerStamp(name);
  localStorage.setItem(name, compressToUTF16(value));
  takeOwnership(name, owner);
}

/** Test helper: force the newest queued revisions to disk synchronously. */
export function __flushCompressedStorageForTests(): void {
  flushWritesSynchronously();
}

/** Test helper: reset Worker, queue and ownership state between isolated scenarios. */
export function __resetCompressedStorageForTests(): void {
  if (flushTimer != null) clearTimeout(flushTimer);
  if (retryTimer != null) clearTimeout(retryTimer);
  flushTimer = null;
  retryTimer = null;
  retryAttempts = 0;
  compressionWorker?.terminate();
  compressionWorker = null;
  workerUnavailable = false;
  writeQueue.clear();
  inFlight.clear();
  postMessageCosts.clear();
  syncedOwners.clear();
  conflictedNames.clear();
  failedNames.clear();
  nextRevision = 1;
  latestReadPerformance = null;
}

export function getLatestCompressedStorageReadPerformance(): CompressedStorageReadPerformance | null {
  return latestReadPerformance;
}

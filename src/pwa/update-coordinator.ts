import { EDITION, PRESET_ID, editionStorageKey } from '../edition/policy';
export interface RemoteAppVersion {
  version: string;
  buildId: string | null;
}

const APP_UPDATE_RELOAD_MARKER = editionStorageKey('football-app-update-reload');

interface ReloadMarkerStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export function deploymentReloadIdentity(remote: RemoteAppVersion): string {
  return remote.buildId ? `build:${remote.buildId}` : `version:${remote.version}`;
}

export function claimDeploymentReload(
  storage: ReloadMarkerStorage,
  identity: string,
): boolean {
  try {
    if (storage.getItem(APP_UPDATE_RELOAD_MARKER) === identity) return false;
    storage.setItem(APP_UPDATE_RELOAD_MARKER, identity);
    return true;
  } catch {
    // A denied sessionStorage should not prevent an otherwise valid update.
    return true;
  }
}

export function clearDeploymentReloadClaim(storage: ReloadMarkerStorage): void {
  try {
    storage.removeItem(APP_UPDATE_RELOAD_MARKER);
  } catch {
    // Storage can be unavailable in hardened/private browser contexts.
  }
}

export interface ReloadSafetySnapshot {
  visible: boolean;
  isAdvancing: boolean;
  hasBlockingDialog: boolean;
  isRouteLoading: boolean;
  /** An unsaved draft or an in-flight transfer that a reload would destroy. */
  hasUnsavedWork: boolean;
}

export function parseRemoteAppVersion(value: unknown): RemoteAppVersion | null {
  if (!value || typeof value !== 'object') return null;
  const edition = Reflect.get(value, 'edition');
  const presetId = Reflect.get(value, 'presetId');
  if (EDITION === 'contest' && (edition !== EDITION || presetId !== PRESET_ID)) return null;
  if (edition !== undefined && (edition !== EDITION || presetId !== PRESET_ID)) return null;
  const version = Reflect.get(value, 'version');
  if (typeof version !== 'string') return null;

  const normalized = version.trim();
  if (!normalized || normalized.length > 64) return null;
  const rawBuildId = Reflect.get(value, 'buildId');
  const buildId = typeof rawBuildId === 'string' && rawBuildId.trim().length <= 128
    ? rawBuildId.trim() || null
    : null;
  return { version: normalized, buildId };
}

export function canReloadForAppUpdate(snapshot: ReloadSafetySnapshot): boolean {
  return snapshot.visible
    && !snapshot.isAdvancing
    && !snapshot.hasBlockingDialog
    && !snapshot.isRouteLoading
    && !snapshot.hasUnsavedWork;
}

interface UpdateCoordinatorOptions {
  isSafeToReload: () => boolean;
  reload: () => void;
  graceMs?: number;
  retryMs?: number;
  now?: () => number;
  schedule?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancelSchedule?: (timer: ReturnType<typeof setTimeout>) => void;
}

export interface SafeUpdateCoordinator {
  requestReload: () => void;
  notifySafetyChanged: () => void;
  cancel: () => void;
  isPending: () => boolean;
}

export function createSafeUpdateCoordinator({
  isSafeToReload,
  reload,
  graceMs = 500,
  retryMs = 500,
  now = Date.now,
  schedule = setTimeout,
  cancelSchedule = clearTimeout,
}: UpdateCoordinatorOptions): SafeUpdateCoordinator {
  let pending = false;
  let reloadStarted = false;
  let readyAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer === null) return;
    cancelSchedule(timer);
    timer = null;
  };

  const queueAttempt = (delayMs: number) => {
    if (timer !== null || reloadStarted || !pending) return;
    timer = schedule(attemptReload, Math.max(0, delayMs));
  };

  const attemptReload = () => {
    timer = null;
    if (!pending || reloadStarted) return;

    const graceRemaining = readyAt - now();
    if (graceRemaining > 0) {
      queueAttempt(graceRemaining);
      return;
    }

    if (!isSafeToReload()) {
      queueAttempt(retryMs);
      return;
    }

    pending = false;
    reloadStarted = true;
    reload();
  };

  return {
    requestReload() {
      if (pending || reloadStarted) return;
      pending = true;
      readyAt = now() + graceMs;
      queueAttempt(graceMs);
    },
    notifySafetyChanged() {
      if (!pending || reloadStarted) return;
      clearTimer();
      queueAttempt(Math.max(0, readyAt - now()));
    },
    cancel() {
      pending = false;
      clearTimer();
    },
    isPending() {
      return pending;
    },
  };
}

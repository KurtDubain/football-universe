import ceremonyClosingUrl from '../assets/audio/ceremony-closing-v1.m4a';
import ceremonyOpeningUrl from '../assets/audio/ceremony-opening-v1.m4a';
import easternCupThemeUrl from '../assets/audio/eastern-cup-theme-v1.m4a';
import leagueCupThemeUrl from '../assets/audio/league-cup-theme-v1.m4a';
import leagueSeasonBedAUrl from '../assets/audio/league-season-bed-a.m4a';
import leagueSeasonBedBUrl from '../assets/audio/league-season-bed-b.m4a';
import leagueSeasonNightUrl from '../assets/audio/league-season-night.m4a';
import mainlandCupThemeUrl from '../assets/audio/mainland-cup-theme-v1.m4a';
import southernCupThemeUrl from '../assets/audio/southern-cup-theme-v1.m4a';
import superCupThemeUrl from '../assets/audio/super-cup-theme-v1.m4a';
import worldCupChampionUrl from '../assets/audio/world-cup-champion-v2.m4a';
import worldCupFinalUrl from '../assets/audio/world-cup-final-v2.m4a';
import worldCupThemeUrl from '../assets/audio/world-cup-theme-v2.m4a';
import type { CompetitionType } from '../types/match';
import { getFeedbackPreferences } from './preferences';

export type AmbientMusicScene =
  | 'league_season'
  | 'league_cup'
  | 'super_cup'
  | 'mainland_cup'
  | 'southern_cup'
  | 'eastern_cup'
  | 'world_cup'
  | 'world_cup_final'
  | 'world_cup_champion'
  | 'season_opening'
  | 'season_closing'
  | 'world_cup_opening'
  | 'world_cup_closing';

/**
 * The four scenes that exist only under a ceremony page.
 *
 * A ceremony is not a place the viewer navigates to, so these scenes never
 * become the selected identity and never appear in the now-playing bar as one.
 * They are reached through an override, which is what lets a page borrow the
 * music session for as long as it is on screen.
 */
export const CEREMONY_MUSIC_SCENES: readonly AmbientMusicScene[] = [
  'season_opening',
  'season_closing',
  'world_cup_opening',
  'world_cup_closing',
];

export interface AmbientMusicTrack {
  /** One entry is a single track; several are a pool that plays at random. */
  sources: readonly string[];
  loop: boolean;
  gain: number;
  /** With more than one source, start another random track when this one ends. */
  rotate: boolean;
}

interface ActiveMusic {
  owner: string;
  scene: AmbientMusicScene;
  audio: HTMLAudioElement;
  requested: boolean;
  /** True once this element's first play() has actually resolved. */
  started: boolean;
  targetVolume: number;
  duckFactor: number;
  duckUntil: number;
  duckReleaseMs: number;
  fadeTimer: ReturnType<typeof setInterval> | null;
  duckTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * How a start ended.
 *
 * `blocked` is the browser holding the track back for want of a gesture, and it
 * is the only outcome a gesture may retry. `failed` is anything else that left
 * nothing playing, and `superseded` is a lease that was stopped or replaced
 * before its first play() settled — neither is a block, and reporting them as
 * one asks the viewer for a gesture that was never the problem.
 */
export type AmbientMusicStartResult = 'started' | 'blocked' | 'failed' | 'superseded';

export interface AmbientMusicLease {
  started: Promise<AmbientMusicStartResult>;
  stop: (fadeOutMs?: number) => void;
}

export interface AmbientMusicStartOptions {
  fadeInMs?: number;
  transitionMs?: number;
}

export interface AmbientMusicDuckOptions {
  factor?: number;
  holdMs?: number;
  attackMs?: number;
  releaseMs?: number;
}

// Every gain here is calibrated against measured loudness rather than against
// a file's own level: a scene keeps the effective loudness it had before the
// sampled rebuild (track LUFS plus 20·log10(gain)), so the bed stays the
// quietest thing on screen, the champion cue stays the loudest, and the
// ceremony cues stay ahead of the cup themes because a page of the annual is
// the foreground rather than the background. `scripts/music-v2/README.md`
// keeps the measurements behind them.
export const AMBIENT_MUSIC_TRACKS: Readonly<Record<AmbientMusicScene, AmbientMusicTrack>> = {
  // The bed sits under everything else, so it stays the lowest level on the
  // page. A track that plays for an hour has to be easy to forget, which is
  // also why it is a pool: one score repeating for an hour is the thing a
  // listener notices, three of them arriving at random is not.
  league_season: {
    sources: [leagueSeasonBedAUrl, leagueSeasonBedBUrl, leagueSeasonNightUrl],
    loop: false,
    gain: 0.47,
    rotate: true,
  },
  league_cup: { sources: [leagueCupThemeUrl], loop: true, gain: 0.35, rotate: false },
  super_cup: { sources: [superCupThemeUrl], loop: true, gain: 0.3, rotate: false },
  mainland_cup: { sources: [mainlandCupThemeUrl], loop: true, gain: 0.33, rotate: false },
  southern_cup: { sources: [southernCupThemeUrl], loop: true, gain: 0.39, rotate: false },
  eastern_cup: { sources: [easternCupThemeUrl], loop: true, gain: 0.35, rotate: false },
  world_cup: { sources: [worldCupThemeUrl], loop: true, gain: 0.53, rotate: false },
  // The knockout stage is a page theme as much as the group stage is, so it
  // loops until the edition is over. Only the champion cue is one statement.
  world_cup_final: { sources: [worldCupFinalUrl], loop: true, gain: 0.52, rotate: false },
  world_cup_champion: { sources: [worldCupChampionUrl], loop: false, gain: 0.71, rotate: false },
  // A ceremony cue is one statement under a page that waits to be turned, so
  // none of them loops and none of them rotates: when it lands, it is over.
  // The season and the World Cup share one opening cue and one closing cue,
  // so each scene still carries its own gain against the same recording.
  season_opening: { sources: [ceremonyOpeningUrl], loop: false, gain: 0.61, rotate: false },
  season_closing: { sources: [ceremonyClosingUrl], loop: false, gain: 0.63, rotate: false },
  world_cup_opening: { sources: [ceremonyOpeningUrl], loop: false, gain: 0.64, rotate: false },
  world_cup_closing: { sources: [ceremonyClosingUrl], loop: false, gain: 0.64, rotate: false },
};

export interface WorldCupStageState {
  groupStageCompleted: boolean;
  completed: boolean;
}

/**
 * The World Cup page's theme follows the tournament itself: group stage, then
 * the knockout rounds (including a final still waiting to be played), then the
 * champion cue once the edition is over. Read from the cup state, never from
 * what the page happens to say.
 */
export function ambientMusicSceneForWorldCupStage(
  stage: Pick<WorldCupStageState, 'groupStageCompleted' | 'completed'>,
): AmbientMusicScene {
  if (stage.completed) return 'world_cup_champion';
  return stage.groupStageCompleted ? 'world_cup_final' : 'world_cup';
}

export function ambientMusicSceneForFinal(
  competitionType: CompetitionType,
  competitionName: string,
  finished: boolean,
): AmbientMusicScene | null {
  if (competitionType === 'world_cup') return finished ? 'world_cup_champion' : 'world_cup_final';
  if (competitionType === 'league_cup') return 'league_cup';
  if (competitionType === 'super_cup') return 'super_cup';
  if (competitionType !== 'continental_cup') return null;
  if (competitionName.includes('大陆')) return 'mainland_cup';
  if (competitionName.includes('南洲')) return 'southern_cup';
  if (competitionName.includes('东洲')) return 'eastern_cup';
  return null;
}

let activeMusic: ActiveMusic | null = null;
/** The last source each scene played, so a pool never repeats itself back to back. */
const lastSourceByScene = new Map<AmbientMusicScene, string>();
/** A pool handover is a seam between two unrelated pieces, so it fades rather than cuts. */
const ROTATE_FADE_IN_MS = 600;

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function report(owner: string, scene: AmbientMusicScene, state: 'started' | 'blocked' | 'stopped' | 'ended'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('football-ambient-music', { detail: { owner, scene, state } }));
}

function pickSource(scene: AmbientMusicScene): string {
  const pool = AMBIENT_MUSIC_TRACKS[scene].sources;
  if (pool.length === 1) return pool[0];
  const last = lastSourceByScene.get(scene);
  const candidates = pool.filter(source => source !== last);
  const choice = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
  lastSourceByScene.set(scene, choice);
  return choice;
}

function createAudio(scene: AmbientMusicScene): HTMLAudioElement {
  const track = AMBIENT_MUSIC_TRACKS[scene];
  const audio = new Audio(pickSource(scene));
  audio.preload = 'auto';
  // A pool that has been reduced to one source has nothing to rotate into, so
  // it falls back to looping rather than ending in silence.
  audio.loop = track.loop || (track.rotate && track.sources.length === 1);
  return audio;
}

function clearTimers(current: ActiveMusic): void {
  if (current.fadeTimer !== null) clearInterval(current.fadeTimer);
  if (current.duckTimer !== null) clearTimeout(current.duckTimer);
  current.fadeTimer = null;
  current.duckTimer = null;
  current.duckUntil = 0;
  current.duckReleaseMs = 0;
}

function discardAudio(audio: HTMLAudioElement): void {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

function releaseAudio(current: ActiveMusic, state: 'blocked' | 'stopped'): void {
  clearTimers(current);
  discardAudio(current.audio);
  // An element that never started has nothing to stop: reporting it would read
  // as a track that played and was cut off, and a season boundary that replaces
  // a bed twice would look like two stops instead of one.
  if (state === 'stopped' && !current.started) return;
  report(current.owner, current.scene, state);
}

function fadeAudio(current: ActiveMusic, target: number, durationMs: number, onComplete?: () => void): void {
  if (current.fadeTimer !== null) clearInterval(current.fadeTimer);
  current.fadeTimer = null;
  if (durationMs <= 0) {
    current.audio.volume = target;
    onComplete?.();
    return;
  }
  const initial = current.audio.volume;
  const startedAt = Date.now();
  current.fadeTimer = setInterval(() => {
    const progress = Math.min(1, (Date.now() - startedAt) / durationMs);
    current.audio.volume = initial + (target - initial) * progress;
    if (progress < 1) return;
    if (current.fadeTimer !== null) clearInterval(current.fadeTimer);
    current.fadeTimer = null;
    onComplete?.();
  }, 25);
}

/**
 * Whether a rejected `play()` is the browser holding the track back for want of
 * a gesture, rather than the request being interrupted by our own stop.
 */
function isAutoplayBlock(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { name?: unknown }).name === 'NotAllowedError';
}

/**
 * Play whatever `current.audio` currently holds and wire its ending.
 *
 * Used for the first track of a lease and for every pool handover, so a
 * rotated track gets the same fade, the same duck state and the same blocked
 * handling as the one the viewer asked for.
 */
function startPlayback(current: ActiveMusic, fadeInMs: number): Promise<AmbientMusicStartResult> {
  const track = AMBIENT_MUSIC_TRACKS[current.scene];
  const preferences = getFeedbackPreferences();
  const targetVolume = clamp(track.gain * preferences.musicVolume);
  current.targetVolume = targetVolume;
  current.duckFactor = 1;
  current.duckUntil = 0;
  current.duckReleaseMs = 0;
  current.started = false;
  current.audio.volume = fadeInMs > 0 ? 0 : targetVolume;
  current.audio.addEventListener('ended', () => handleEnded(current), { once: true });
  return current.audio.play()
    .then(() => {
      // A lease stopped while its first play() was still pending has already
      // been released; it never played, so it must not report a start.
      if (activeMusic !== current) return 'superseded' as const;
      current.started = true;
      if (fadeInMs > 0) fadeAudio(current, targetVolume, fadeInMs);
      report(current.owner, current.scene, 'started');
      return 'started' as const;
    })
    .catch((error: unknown) => {
      // An interrupted play() is not a block: the lease was stopped or replaced
      // on purpose, and its element is already released.
      if (activeMusic !== current) return 'superseded' as const;
      activeMusic = null;
      current.requested = false;
      const blocked = isAutoplayBlock(error);
      releaseAudio(current, blocked ? 'blocked' : 'stopped');
      return blocked ? 'blocked' as const : 'failed' as const;
    });
}

function handleEnded(current: ActiveMusic): void {
  if (activeMusic !== current) return;
  const track = AMBIENT_MUSIC_TRACKS[current.scene];
  if (current.requested && track.rotate && track.sources.length > 1) {
    // The lease survives the handover: the viewer asked for a scene, not for a
    // file, and the next piece of the pool is the same scene.
    clearTimers(current);
    discardAudio(current.audio);
    current.audio = createAudio(current.scene);
    void startPlayback(current, ROTATE_FADE_IN_MS);
    return;
  }
  activeMusic = null;
  current.requested = false;
  clearTimers(current);
  report(current.owner, current.scene, 'ended');
}

function stopActive(owner?: string, fadeOutMs = 0): void {
  if (!activeMusic || (owner && activeMusic.owner !== owner)) return;
  const current = activeMusic;
  activeMusic = null;
  current.requested = false;
  if (current.duckTimer !== null) clearTimeout(current.duckTimer);
  current.duckTimer = null;
  current.duckFactor = 1;
  current.duckUntil = 0;
  current.duckReleaseMs = 0;
  // Fading out something that never started only delays the release, so an
  // element whose first play() is still pending is dropped at once.
  if (fadeOutMs > 0 && current.started && !current.audio.paused) {
    fadeAudio(current, 0, fadeOutMs, () => releaseAudio(current, 'stopped'));
  } else {
    releaseAudio(current, 'stopped');
  }
}

export function startAmbientMusic(
  scene: AmbientMusicScene,
  owner: string,
  options: AmbientMusicStartOptions = {},
): AmbientMusicLease {
  const preferences = getFeedbackPreferences();
  if (
    typeof Audio === 'undefined'
    || !preferences.soundEnabled
    || preferences.musicVolume <= 0
  ) {
    return { started: Promise.resolve('failed'), stop: fadeOutMs => stopActive(owner, fadeOutMs) };
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    // Nothing can start in a background tab, and the session retries this on
    // the way back, so it reports the one outcome a retry may undo.
    return { started: Promise.resolve('blocked'), stop: fadeOutMs => stopActive(owner, fadeOutMs) };
  }

  stopActive(undefined, options.transitionMs ?? 0);
  const current: ActiveMusic = {
    owner,
    scene,
    audio: createAudio(scene),
    requested: true,
    started: false,
    targetVolume: 0,
    duckFactor: 1,
    duckUntil: 0,
    duckReleaseMs: 0,
    fadeTimer: null,
    duckTimer: null,
  };
  activeMusic = current;
  const started = startPlayback(current, options.fadeInMs ?? 0);
  return { started, stop: fadeOutMs => stopActive(owner, fadeOutMs) };
}

export function stopAmbientMusic(owner?: string): void {
  stopActive(owner);
}

/** Briefly yields the music bed so UI and match-action cues remain audible. */
export function duckAmbientMusic(options: AmbientMusicDuckOptions = {}): boolean {
  const current = activeMusic;
  if (!current || !current.requested || current.audio.paused) return false;
  const factor = clamp(options.factor ?? 0.68, 0.25, 1);
  const holdMs = Math.max(0, options.holdMs ?? 260);
  const attackMs = Math.max(0, options.attackMs ?? 45);
  const releaseMs = Math.max(0, options.releaseMs ?? 260);

  if (current.duckTimer !== null) clearTimeout(current.duckTimer);
  current.duckFactor = Math.min(current.duckFactor, factor);
  const now = Date.now();
  current.duckUntil = Math.max(current.duckUntil, now + holdMs);
  current.duckReleaseMs = Math.max(current.duckReleaseMs, releaseMs);
  fadeAudio(current, current.targetVolume * current.duckFactor, attackMs);
  current.duckTimer = setTimeout(() => {
    current.duckTimer = null;
    current.duckFactor = 1;
    current.duckUntil = 0;
    const retainedReleaseMs = current.duckReleaseMs;
    current.duckReleaseMs = 0;
    if (activeMusic === current && current.requested) {
      fadeAudio(current, current.targetVolume, retainedReleaseMs);
    }
  }, Math.max(0, current.duckUntil - now));
  return true;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const current = activeMusic;
    if (!current) return;
    if (document.visibilityState === 'hidden') {
      current.audio.pause();
      return;
    }
    const preferences = getFeedbackPreferences();
    if (current.requested && preferences.soundEnabled && preferences.musicVolume > 0) {
      current.targetVolume = clamp(AMBIENT_MUSIC_TRACKS[current.scene].gain * preferences.musicVolume);
      current.audio.volume = current.targetVolume * current.duckFactor;
      void current.audio.play().catch(() => undefined);
    }
  });
}

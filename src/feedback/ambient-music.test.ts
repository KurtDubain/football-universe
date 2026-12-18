// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FEEDBACK_PREFERENCES, setFeedbackPreferences } from './preferences';
import {
  AMBIENT_MUSIC_TRACKS,
  CEREMONY_MUSIC_SCENES,
  ambientMusicSceneForFinal,
  ambientMusicSceneForWorldCupStage,
  duckAmbientMusic,
  startAmbientMusic,
  stopAmbientMusic,
} from './ambient-music';

class AudioMock {
  static instances: AudioMock[] = [];
  static playImpl: () => Promise<void> = () => Promise.resolve();
  src: string;
  preload = '';
  loop = false;
  volume = 1;
  paused = false;
  listeners: Array<[string, () => void]> = [];
  play = vi.fn(() => AudioMock.playImpl());
  pause = vi.fn(() => { this.paused = true; });
  load = vi.fn();
  removeAttribute = vi.fn();
  addEventListener = vi.fn((type: string, handler: () => void) => {
    this.listeners.push([type, handler]);
  });

  constructor(src: string) {
    this.src = src;
    AudioMock.instances.push(this);
  }

  /** Fire whatever the player wired to the end of this track. */
  end(): void {
    for (const [type, handler] of this.listeners) {
      if (type === 'ended') handler();
    }
  }
}

/** The rejection a browser sends when it holds audio back for want of a gesture. */
function autoplayBlock(): Error {
  return Object.assign(new Error('play() failed because the user did not interact'), { name: 'NotAllowedError' });
}

/** The rejection a browser sends when a pending play() is interrupted by a stop. */
function abortError(): Error {
  return Object.assign(new Error('The play() request was interrupted'), { name: 'AbortError' });
}

/** Collect the music states the module reports while a test runs. */
function recordMusicStates(): string[] {
  const states: string[] = [];
  window.addEventListener('football-ambient-music', event => {
    states.push((event as CustomEvent<{ state: string }>).detail.state);
  });
  return states;
}

describe('ambient tournament music', () => {
  beforeEach(() => {
    stopAmbientMusic();
    AudioMock.instances = [];
    AudioMock.playImpl = () => Promise.resolve();
    vi.stubGlobal('Audio', AudioMock);
    setFeedbackPreferences(DEFAULT_FEEDBACK_PREFERENCES);
  });

  it('plays the looping World Cup theme at its mastered default level', async () => {
    const lease = startAmbientMusic('world_cup', 'cup-page');
    expect(await lease.started).toBe('started');
    expect(AudioMock.instances).toHaveLength(1);
    expect(AudioMock.instances[0].loop).toBe(true);
    expect(AudioMock.instances[0].volume).toBeCloseTo(0.53);
    lease.stop();
    expect(AudioMock.instances[0].pause).toHaveBeenCalledTimes(1);
  });

  it('ships five distinct looping cup identities at normalized background levels', async () => {
    const scenes = ['league_cup', 'super_cup', 'mainland_cup', 'southern_cup', 'eastern_cup'] as const;
    expect(new Set(scenes.map(scene => AMBIENT_MUSIC_TRACKS[scene].sources[0])).size).toBe(scenes.length);
    for (const scene of scenes) {
      expect(AMBIENT_MUSIC_TRACKS[scene].loop).toBe(true);
      expect(AMBIENT_MUSIC_TRACKS[scene].gain).toBeGreaterThanOrEqual(0.3);
      expect(AMBIENT_MUSIC_TRACKS[scene].gain).toBeLessThanOrEqual(0.39);
      expect(AMBIENT_MUSIC_TRACKS[scene].sources[0]).toContain(`${scene.replaceAll('_', '-')}-theme-v1`);
    }

    const lease = startAmbientMusic('southern_cup', 'regional-page');
    expect(await lease.started).toBe('started');
    expect(AudioMock.instances[0].volume).toBeCloseTo(0.39);
    lease.stop();
  });

  it('rotates the league bed through its pool instead of repeating one file', async () => {
    const pool = AMBIENT_MUSIC_TRACKS.league_season.sources;
    expect(pool).toHaveLength(3);
    expect(AMBIENT_MUSIC_TRACKS.league_season.rotate).toBe(true);

    const lease = startAmbientMusic('league_season', 'bed');
    expect(await lease.started).toBe('started');
    const first = AudioMock.instances[0];
    expect(pool).toContain(first.src);
    expect(first.loop).toBe(false);

    first.end();
    expect(AudioMock.instances).toHaveLength(2);
    // The lease survives the handover: the viewer asked for a scene, not a file.
    expect(AudioMock.instances[1].src).not.toBe(first.src);
    expect(pool).toContain(AudioMock.instances[1].src);
    lease.stop();
  });

  it('gives every ceremony page one statement that ends when it ends', async () => {
    expect(CEREMONY_MUSIC_SCENES).toHaveLength(4);
    for (const scene of CEREMONY_MUSIC_SCENES) {
      const track = AMBIENT_MUSIC_TRACKS[scene];
      expect(track.sources).toHaveLength(1);
      expect(track.loop).toBe(false);
      expect(track.rotate).toBe(false);
    }

    const lease = startAmbientMusic('season_closing', 'ceremony-page');
    expect(await lease.started).toBe('started');
    AudioMock.instances[0].end();
    expect(AudioMock.instances).toHaveLength(1);
    lease.stop();
  });

  it('loops the World Cup knockout page theme and keeps only the champion cue as one statement', async () => {
    expect(AMBIENT_MUSIC_TRACKS.world_cup_final.loop).toBe(true);
    expect(AMBIENT_MUSIC_TRACKS.world_cup_champion.loop).toBe(false);

    const lease = startAmbientMusic('world_cup_final', 'world-cup-page');
    expect(await lease.started).toBe('started');
    expect(AudioMock.instances[0].loop).toBe(true);
    lease.stop();
  });

  it('picks the World Cup page theme from the tournament stage', () => {
    expect(ambientMusicSceneForWorldCupStage({ groupStageCompleted: false, completed: false })).toBe('world_cup');
    expect(ambientMusicSceneForWorldCupStage({ groupStageCompleted: true, completed: false })).toBe('world_cup_final');
    expect(ambientMusicSceneForWorldCupStage({ groupStageCompleted: true, completed: true })).toBe('world_cup_champion');
  });

  it('maps supported tournament finals to their own full themes', () => {
    expect(ambientMusicSceneForFinal('league_cup', '联赛杯', false)).toBe('league_cup');
    expect(ambientMusicSceneForFinal('super_cup', '超级杯', false)).toBe('super_cup');
    expect(ambientMusicSceneForFinal('continental_cup', '大陆杯', false)).toBe('mainland_cup');
    expect(ambientMusicSceneForFinal('continental_cup', '南洲杯', false)).toBe('southern_cup');
    expect(ambientMusicSceneForFinal('continental_cup', '东洲杯', false)).toBe('eastern_cup');
    expect(ambientMusicSceneForFinal('world_cup', '环球冠军杯', false)).toBe('world_cup_final');
    expect(ambientMusicSceneForFinal('world_cup', '环球冠军杯', true)).toBe('world_cup_champion');
    expect(ambientMusicSceneForFinal('league', '顶级联赛', false)).toBeNull();
  });

  it('keeps ownership isolated and respects music volume', async () => {
    setFeedbackPreferences({ musicVolume: 0.5 });
    const page = startAmbientMusic('world_cup', 'cup-page');
    await page.started;
    const final = startAmbientMusic('world_cup_final', 'match-final');
    expect(await final.started).toBe('started');
    expect(AudioMock.instances[0].pause).toHaveBeenCalledTimes(1);
    expect(AudioMock.instances[1].volume).toBeCloseTo(0.26);
    page.stop();
    expect(AudioMock.instances[1].pause).not.toHaveBeenCalled();
    final.stop();
  });

  it('crossfades tournament identities without an abrupt media release', async () => {
    vi.useFakeTimers();
    try {
      const page = startAmbientMusic('league_cup', 'director', { fadeInMs: 100 });
      expect(await page.started).toBe('started');
      expect(AudioMock.instances[0].volume).toBe(0);
      vi.advanceTimersByTime(125);
      expect(AudioMock.instances[0].volume).toBeCloseTo(AMBIENT_MUSIC_TRACKS.league_cup.gain);

      const final = startAmbientMusic('super_cup', 'director', {
        fadeInMs: 100,
        transitionMs: 100,
      });
      expect(await final.started).toBe('started');
      expect(AudioMock.instances[0].pause).not.toHaveBeenCalled();
      expect(AudioMock.instances[1].volume).toBe(0);
      vi.advanceTimersByTime(125);
      expect(AudioMock.instances[0].pause).toHaveBeenCalledTimes(1);
      expect(AudioMock.instances[1].volume).toBeCloseTo(AMBIENT_MUSIC_TRACKS.super_cup.gain);
      final.stop();
    } finally {
      vi.runAllTimers();
      vi.useRealTimers();
    }
  });

  it('briefly ducks and restores the music bed for foreground cues', async () => {
    vi.useFakeTimers();
    try {
      const lease = startAmbientMusic('super_cup', 'director');
      expect(await lease.started).toBe('started');
      const audio = AudioMock.instances[0];

      expect(duckAmbientMusic({ factor: 0.5, holdMs: 100, attackMs: 0, releaseMs: 100 })).toBe(true);
      expect(audio.volume).toBeCloseTo(AMBIENT_MUSIC_TRACKS.super_cup.gain * 0.5);
      vi.advanceTimersByTime(225);
      expect(audio.volume).toBeCloseTo(AMBIENT_MUSIC_TRACKS.super_cup.gain);
      lease.stop();
    } finally {
      vi.runAllTimers();
      vi.useRealTimers();
    }
  });

  it('does not let a later routine cue shorten a stronger ducking window', async () => {
    vi.useFakeTimers();
    try {
      const lease = startAmbientMusic('super_cup', 'director');
      expect(await lease.started).toBe('started');
      const audio = AudioMock.instances[0];

      duckAmbientMusic({ factor: 0.5, holdMs: 400, attackMs: 0, releaseMs: 100 });
      vi.advanceTimersByTime(50);
      duckAmbientMusic({ factor: 0.84, holdMs: 50, attackMs: 0, releaseMs: 50 });
      vi.advanceTimersByTime(100);
      expect(audio.volume).toBeCloseTo(AMBIENT_MUSIC_TRACKS.super_cup.gain * 0.5);
      vi.advanceTimersByTime(375);
      expect(audio.volume).toBeCloseTo(AMBIENT_MUSIC_TRACKS.super_cup.gain);
      lease.stop();
    } finally {
      vi.runAllTimers();
      vi.useRealTimers();
    }
  });

  it('pauses in a background browser tab and resumes the same media instance', async () => {
    let visibility: DocumentVisibilityState = 'visible';
    const visibilitySpy = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    try {
      const lease = startAmbientMusic('super_cup', 'director');
      expect(await lease.started).toBe('started');
      const audio = AudioMock.instances[0];

      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      expect(audio.pause).toHaveBeenCalledTimes(1);

      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      expect(AudioMock.instances).toHaveLength(1);
      expect(audio.play).toHaveBeenCalledTimes(2);
      lease.stop();
    } finally {
      visibilitySpy.mockRestore();
    }
  });

  it('does not create an audio element when music is disabled', async () => {
    setFeedbackPreferences({ musicVolume: 0 });
    expect(await startAmbientMusic('world_cup_champion', 'champion').started).toBe('failed');
    expect(AudioMock.instances).toHaveLength(0);
  });

  it('releases a media element when playback is blocked', async () => {
    AudioMock.playImpl = () => Promise.reject(autoplayBlock());
    const lease = startAmbientMusic('world_cup', 'blocked-page');

    expect(await lease.started).toBe('blocked');
    expect(AudioMock.instances[0].pause).toHaveBeenCalledTimes(1);
    expect(AudioMock.instances[0].removeAttribute).toHaveBeenCalledWith('src');
    expect(AudioMock.instances[0].load).toHaveBeenCalledTimes(1);
  });

  it('reports a gesture block and nothing else as blocked', async () => {
    const states = recordMusicStates();
    AudioMock.playImpl = () => Promise.reject(new Error('network gone'));
    const lease = startAmbientMusic('world_cup', 'failed-page');

    expect(await lease.started).toBe('failed');
    expect(states).toEqual([]);
    expect(AudioMock.instances[0].pause).toHaveBeenCalledTimes(1);
  });

  it('does not call an interrupted start blocked', async () => {
    const states = recordMusicStates();
    let rejectPlay: (error: unknown) => void = () => undefined;
    AudioMock.playImpl = () => new Promise<void>((_resolve, reject) => { rejectPlay = reject; });
    const lease = startAmbientMusic('world_cup', 'interrupted-page');

    // The lease is stopped while its first play() is still pending, which is
    // what a season boundary or a ceremony taking over does.
    lease.stop(280);
    rejectPlay(abortError());

    expect(await lease.started).toBe('superseded');
    expect(states).toEqual([]);
  });

  it('does not report a stop for an element that never started', async () => {
    const states = recordMusicStates();
    AudioMock.playImpl = () => new Promise<void>(() => undefined);
    const lease = startAmbientMusic('league_season', 'bed');

    lease.stop(280);

    expect(states).toEqual([]);
    expect(AudioMock.instances[0].pause).toHaveBeenCalledTimes(1);
  });

  it('still reports a stop for a track that was playing', async () => {
    const states = recordMusicStates();
    const lease = startAmbientMusic('league_cup', 'cup-page');
    expect(await lease.started).toBe('started');

    lease.stop();

    expect(states).toContain('stopped');
    expect(states).not.toContain('blocked');
  });
});

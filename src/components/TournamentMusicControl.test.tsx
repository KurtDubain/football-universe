// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FEEDBACK_PREFERENCES, setFeedbackPreferences } from '../feedback/preferences';
import {
  getTournamentMusicSession,
  pauseTournamentMusic,
  resetTournamentMusicSession,
  selectTournamentMusic,
} from '../feedback/tournament-music-session';
import TournamentMusicDirector from './TournamentMusicDirector';
import TournamentMusicControl from './TournamentMusicControl';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class AudioMock {
  static instances: AudioMock[] = [];
  static playImpl: () => Promise<void> = () => Promise.resolve();
  preload = '';
  loop = false;
  volume = 1;
  paused = false;
  play = vi.fn(() => AudioMock.playImpl());
  pause = vi.fn(() => { this.paused = true; });
  load = vi.fn();
  removeAttribute = vi.fn();
  addEventListener = vi.fn();

  constructor(readonly src: string) {
    AudioMock.instances.push(this);
  }
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  AudioMock.instances = [];
  AudioMock.playImpl = () => Promise.resolve();
  vi.stubGlobal('Audio', AudioMock);
  setFeedbackPreferences(DEFAULT_FEEDBACK_PREFERENCES);
  resetTournamentMusicSession();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  act(() => vi.runAllTimers());
  resetTournamentMusicSession();
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TournamentMusicControl', () => {
  it('identifies, starts, and pauses the selected competition theme', async () => {
    await act(async () => {
      root.render(
        <>
          <TournamentMusicDirector seasonNumber={6} />
          <TournamentMusicControl scene="eastern_cup" label="东洲杯主题" tone="rose" seasonNumber={6} />
        </>,
      );
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
    });

    const button = container.querySelector<HTMLButtonElement>('[data-testid="tournament-music-toggle"]')!;
    expect(button.dataset.musicScene).toBe('eastern_cup');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('东洲杯主题播放中');
    expect(AudioMock.instances[0].src).toContain('eastern-cup-theme-v1');

    act(() => button.click());
    act(() => vi.advanceTimersByTime(400));
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.textContent).toContain('播放东洲杯主题');
    expect(AudioMock.instances[0].pause).toHaveBeenCalled();
  });

  it('selects an inactive cup without starting it and still lets the viewer start it', async () => {
    await act(async () => {
      root.render(
        <>
          <TournamentMusicDirector seasonNumber={6} />
          <TournamentMusicControl scene="mainland_cup" label="大陆杯主题" tone="orange" seasonNumber={6} autoPlay={false} />
        </>,
      );
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
    });

    expect(getTournamentMusicSession()).toMatchObject({
      scene: 'mainland_cup',
      desired: false,
      status: 'paused',
      manuallyPaused: false,
    });
    expect(AudioMock.instances).toHaveLength(0);
    const button = container.querySelector<HTMLButtonElement>('[data-testid="tournament-music-toggle"]')!;
    expect(button.textContent).toContain('播放大陆杯主题');

    await act(async () => {
      button.click();
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
    });
    expect(getTournamentMusicSession()).toMatchObject({ desired: true, status: 'playing' });
    expect(AudioMock.instances[0].src).toContain('mainland-cup-theme-v1');
  });

  it('does not auto-start over a pause the viewer already asked for', async () => {
    act(() => {
      selectTournamentMusic('league_cup', 6);
      pauseTournamentMusic();
    });
    await act(async () => {
      root.render(
        <>
          <TournamentMusicDirector seasonNumber={6} />
          <TournamentMusicControl scene="super_cup" label="超级杯主题" tone="violet" seasonNumber={6} />
        </>,
      );
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
    });

    expect(getTournamentMusicSession()).toMatchObject({
      scene: 'super_cup',
      desired: false,
      status: 'paused',
      manuallyPaused: true,
    });
    expect(AudioMock.instances).toHaveLength(0);
  });

  it('retries a blocked automatic start on the first gesture', async () => {
    let blockedOnce = true;
    AudioMock.playImpl = () => {
      if (blockedOnce) {
        blockedOnce = false;
        // A gesture block is the only rejection a gesture may retry, so it has
        // to carry the name a browser gives it.
        return Promise.reject(Object.assign(new Error('autoplay blocked'), { name: 'NotAllowedError' }));
      }
      return Promise.resolve();
    };
    await act(async () => {
      root.render(
        <>
          <TournamentMusicDirector seasonNumber={6} />
          <TournamentMusicControl scene="league_cup" label="联赛杯主题" tone="amber" seasonNumber={6} />
        </>,
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
    });

    expect(getTournamentMusicSession().status).toBe('blocked');
    const button = container.querySelector<HTMLButtonElement>('[data-testid="tournament-music-toggle"]')!;
    expect(button.dataset.playbackState).toBe('blocked');
    expect(button.textContent).toContain('联赛杯主题等待播放');

    await act(async () => {
      window.dispatchEvent(new Event('pointerdown'));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getTournamentMusicSession().status).toBe('playing');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('联赛杯主题播放中');
  });

  it('does not stop the theme when its route control unmounts', async () => {
    await act(async () => {
      root.render(
        <>
          <TournamentMusicDirector seasonNumber={4} />
          <TournamentMusicControl scene="super_cup" label="超级杯主题" tone="violet" seasonNumber={4} />
        </>,
      );
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(400);
    });
    const playingAudio = AudioMock.instances[0];

    await act(async () => {
      root.render(<TournamentMusicDirector seasonNumber={4} />);
      await Promise.resolve();
    });

    expect(AudioMock.instances).toHaveLength(1);
    expect(playingAudio.pause).not.toHaveBeenCalled();
    expect(getTournamentMusicSession()).toMatchObject({
      scene: 'super_cup',
      originSeason: 4,
      status: 'playing',
    });

    act(() => root.render(<TournamentMusicDirector seasonNumber={5} />));
    act(() => vi.advanceTimersByTime(400));
    expect(getTournamentMusicSession().scene).toBeNull();
    expect(playingAudio.pause).toHaveBeenCalled();
  });
});

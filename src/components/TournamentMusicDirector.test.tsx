// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FEEDBACK_PREFERENCES, setFeedbackPreferences } from '../feedback/preferences';
import {
  resetTournamentMusicSession,
  selectTournamentMusic,
} from '../feedback/tournament-music-session';
import { requestCeremony, setCeremonyScope } from './ceremony/ceremony-session';
import TournamentMusicDirector from './TournamentMusicDirector';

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
let scopeCounter = 0;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  AudioMock.instances = [];
  AudioMock.playImpl = () => Promise.resolve();
  vi.stubGlobal('Audio', AudioMock);
  setFeedbackPreferences(DEFAULT_FEEDBACK_PREFERENCES);
  resetTournamentMusicSession();
  // The ceremony session is module state too, and a scope change is what
  // clears whatever page a previous test left on screen.
  setCeremonyScope(`director-test-${++scopeCounter}`);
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

/** Put a ceremony page on screen without mounting the director that turns it. */
function showCeremony(): void {
  act(() => {
    requestCeremony({ kind: 'season_opening', seasonNumber: 6, lines: [], draws: [] });
  });
}

async function renderDirector(): Promise<void> {
  await act(async () => {
    root.render(<TournamentMusicDirector seasonNumber={6} />);
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(400);
  });
}

describe('TournamentMusicDirector', () => {
  it('does not start a bed underneath a ceremony page that is about to score', async () => {
    act(() => selectTournamentMusic('league_season', 6));
    showCeremony();

    await renderDirector();

    expect(AudioMock.instances).toHaveLength(0);
  });

  it('still starts a ceremony scene while that page is on screen', async () => {
    act(() => selectTournamentMusic('season_opening', 6));
    showCeremony();

    await renderDirector();

    expect(AudioMock.instances).toHaveLength(1);
    expect(AudioMock.instances[0].src).toContain('ceremony-opening');
  });

  it('starts the bed when no ceremony page is waiting', async () => {
    act(() => selectTournamentMusic('league_season', 6));

    await renderDirector();

    expect(AudioMock.instances).toHaveLength(1);
    expect(AudioMock.instances[0].src).toContain('league-season');
  });
});

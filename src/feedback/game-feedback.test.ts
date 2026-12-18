// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = 'running';
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });

  constructor() {
    FakeAudioContext.instances.push(this);
  }
}

/**
 * Load a fresh copy of the module, because the audio context it holds is
 * module state that a previous test would otherwise leave behind.
 */
async function loadGameFeedback() {
  vi.resetModules();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const [gameFeedback, preferences] = await Promise.all([
    import('./game-feedback'),
    import('./preferences'),
  ]);
  preferences.setFeedbackPreferences(preferences.DEFAULT_FEEDBACK_PREFERENCES);
  return gameFeedback;
}

describe('background tab audio', () => {
  beforeEach(() => {
    FakeAudioContext.instances = [];
    vi.unstubAllGlobals();
  });

  it('resumes the context it suspended when the tab comes back', async () => {
    const { unlockGameAudio, suspendGameAudio, resumeGameAudio } = await loadGameFeedback();
    expect(unlockGameAudio()).toBe(true);
    const context = FakeAudioContext.instances[0];

    suspendGameAudio();
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(context.state).toBe('suspended');

    resumeGameAudio();
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.state).toBe('running');
  });

  it('leaves a context it never suspended alone', async () => {
    const { unlockGameAudio, resumeGameAudio } = await loadGameFeedback();
    unlockGameAudio();

    resumeGameAudio();

    expect(FakeAudioContext.instances[0].resume).not.toHaveBeenCalled();
  });

  it('does not create a context just to resume one', async () => {
    const { resumeGameAudio } = await loadGameFeedback();

    resumeGameAudio();

    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('does not resume twice when a gesture already unlocked the context', async () => {
    const { unlockGameAudio, suspendGameAudio, resumeGameAudio } = await loadGameFeedback();
    unlockGameAudio();
    const context = FakeAudioContext.instances[0];
    suspendGameAudio();

    unlockGameAudio();
    resumeGameAudio();

    expect(context.resume).toHaveBeenCalledTimes(1);
  });
});

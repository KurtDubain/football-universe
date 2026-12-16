import { describe, expect, it } from 'vitest';
import { STRIKE_FOLLOW_FRAMES, strikeActionProgress } from './strike';

describe('strikeActionProgress', () => {
  it('peaks exactly on the frame the ball leaves the foot', () => {
    // A directed shot releases 26-36 frames into a 31-40 frame phase, so the
    // middle of the phase — where the old mapping peaked — is well before contact.
    expect(strikeActionProgress(30, 30)).toBeCloseTo(0.5, 9);
    expect(strikeActionProgress(29, 30)).toBeLessThan(0.5);
    expect(strikeActionProgress(31, 30)).toBeGreaterThan(0.5);
  });

  it('winds up monotonically through the run-up', () => {
    let previous = -1;
    for (let frame = 0; frame <= 70; frame += 5) {
      const progress = strikeActionProgress(frame, 70);
      expect(progress).toBeGreaterThanOrEqual(previous);
      previous = progress;
    }
    expect(strikeActionProgress(0, 70)).toBe(0);
    expect(strikeActionProgress(70, 70)).toBeCloseTo(0.5, 9);
  });

  it('runs the follow-through out and then stops', () => {
    const release = 30;
    expect(strikeActionProgress(release + STRIKE_FOLLOW_FRAMES, release)).toBeCloseTo(1, 9);
    expect(strikeActionProgress(release + STRIKE_FOLLOW_FRAMES + 40, release)).toBe(1);
    // A pass that releases on its first frame still shows contact, not nothing.
    expect(strikeActionProgress(0, 0)).toBeCloseTo(0.5, 9);
    expect(strikeActionProgress(STRIKE_FOLLOW_FRAMES, 0)).toBeCloseTo(1, 9);
  });

  it('never leaves the 0..1 range the figure expects', () => {
    for (const release of [0, 1, 12, 30, 84]) {
      for (const frame of [-5, 0, 1, release, release + 1, release + 500]) {
        const progress = strikeActionProgress(frame, release);
        expect(progress).toBeGreaterThanOrEqual(0);
        expect(progress).toBeLessThanOrEqual(1);
      }
    }
  });
});

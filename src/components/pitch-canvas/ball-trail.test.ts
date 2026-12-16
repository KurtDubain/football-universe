import { describe, expect, it } from 'vitest';
import {
  ballTrailAlpha,
  ballTrailGain,
  ballTrailStartIndex,
  ballTrailStep,
  type BallTrailEntry,
} from './ball-trail';

function history(step: number, length = 10): BallTrailEntry[] {
  return Array.from({ length }, (_, index) => ({ x: index * step, y: 0, size: 1 }));
}

describe('ballTrailStep', () => {
  it('measures how far the newest sample moved', () => {
    expect(ballTrailStep(history(3))).toBeCloseTo(3, 9);
  });

  it('reports nothing for a history too short to have a step', () => {
    expect(ballTrailStep([])).toBe(0);
    expect(ballTrailStep(history(3, 1))).toBe(0);
  });
});

describe('ballTrailGain', () => {
  it('gives a rolling ball nothing and a driven shot everything', () => {
    expect(ballTrailGain(0)).toBe(0);
    expect(ballTrailGain(0.5)).toBe(0);
    expect(ballTrailGain(9)).toBe(1);
  });

  it('rises with speed', () => {
    let previous = -1;
    for (let step = 0; step <= 8; step += 0.5) {
      const gain = ballTrailGain(step);
      expect(gain).toBeGreaterThanOrEqual(previous);
      previous = gain;
    }
  });

  it('never leaves 0..1', () => {
    for (const step of [-5, 0, 0.8, 2, 4.2, 40, Number.NaN]) {
      const gain = ballTrailGain(step);
      expect(gain).toBeGreaterThanOrEqual(0);
      expect(gain).toBeLessThanOrEqual(1);
    }
  });
});

describe('ballTrailStartIndex', () => {
  it('draws nothing at all when the ball is the only sample', () => {
    expect(ballTrailStartIndex(1, 1)).toBe(1);
    expect(ballTrailStartIndex(0, 0)).toBe(0);
  });

  it('gives a fast ball the whole history and a slow one a short tail', () => {
    expect(ballTrailStartIndex(1, 10)).toBe(0);
    expect(ballTrailStartIndex(0, 10)).toBe(8);
    expect(ballTrailStartIndex(0.5, 10)).toBeGreaterThan(ballTrailStartIndex(1, 10));
    expect(ballTrailStartIndex(0.5, 10)).toBeLessThan(ballTrailStartIndex(0, 10));
  });

  it('always leaves at least one segment, so a slow ball is still seen moving', () => {
    for (const gain of [0, 0.01, 0.2]) {
      expect(ballTrailStartIndex(gain, 10)).toBeLessThan(9);
    }
  });
});

describe('ballTrailAlpha', () => {
  it('is brighter toward the ball', () => {
    expect(ballTrailAlpha(8, 10, 1)).toBeGreaterThan(ballTrailAlpha(2, 10, 1));
  });

  it('dims the whole trail when the ball is slow', () => {
    expect(ballTrailAlpha(5, 10, 0)).toBeLessThan(ballTrailAlpha(5, 10, 1));
    expect(ballTrailAlpha(5, 10, 0)).toBeGreaterThan(0);
  });

  it('draws nothing from an empty history', () => {
    expect(ballTrailAlpha(0, 0, 1)).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  BEAT_WALK_ARRIVE_FRAMES,
  BEAT_WALK_LEAVE_FRAMES,
  beatWalkProgress,
  beatWalkStep,
} from './beat-walk';

const FROM = { x: 0.2, y: 0.6 };
const TO = { x: 0.5, y: 0.055 };

describe('beatWalkProgress', () => {
  it('starts on the spot and finishes on the far one', () => {
    expect(beatWalkProgress(0, 200)).toBe(0);
    expect(beatWalkProgress(200, 200)).toBe(1);
    expect(beatWalkProgress(500, 200)).toBe(1);
  });

  it('eases off the mark and into the stop', () => {
    const early = beatWalkProgress(20, 200);
    const late = beatWalkProgress(180, 200);
    // A linear walk would be at 0.1 and 0.9 here.
    expect(early).toBeLessThan(0.1);
    expect(late).toBeGreaterThan(0.9);
  });

  it('only ever moves forward', () => {
    let previous = -1;
    for (let frame = 0; frame <= 200; frame += 5) {
      const progress = beatWalkProgress(frame, 200);
      expect(progress).toBeGreaterThanOrEqual(previous);
      previous = progress;
    }
  });

  it('treats a broken window as a finished walk', () => {
    expect(beatWalkProgress(10, 0)).toBe(1);
    expect(beatWalkProgress(Number.NaN, 200)).toBe(1);
  });
});

describe('beatWalkStep', () => {
  it('walks the straight line between the two points', () => {
    const start = beatWalkStep(FROM, TO, 0, 200);
    const end = beatWalkStep(FROM, TO, 200, 200);
    expect(start.x).toBeCloseTo(FROM.x, 9);
    expect(start.y).toBeCloseTo(FROM.y, 9);
    expect(end.x).toBeCloseTo(TO.x, 9);
    expect(end.y).toBeCloseTo(TO.y, 9);
  });

  it('reports a velocity that matches the distance it covers', () => {
    const step = beatWalkStep(FROM, TO, 60, 200);
    const previous = beatWalkStep(FROM, TO, 59, 200);
    expect(step.vx).toBeCloseTo(step.x - previous.x, 9);
    expect(step.vy).toBeCloseTo(step.y - previous.y, 9);
  });

  it('points the velocity at the destination', () => {
    const step = beatWalkStep(FROM, TO, 100, 200);
    expect(Math.sign(step.vx)).toBe(Math.sign(TO.x - FROM.x));
    expect(Math.sign(step.vy)).toBe(Math.sign(TO.y - FROM.y));
  });

  it('stands still once the walk is over', () => {
    const step = beatWalkStep(FROM, TO, 400, 200);
    expect(step.vx).toBeCloseTo(0, 9);
    expect(step.vy).toBeCloseTo(0, 9);
    expect(step.x).toBeCloseTo(TO.x, 9);
  });

  it('leaves a player coming on more time than one going off needs', () => {
    expect(BEAT_WALK_ARRIVE_FRAMES).toBeGreaterThan(100);
    expect(BEAT_WALK_LEAVE_FRAMES).toBeGreaterThanOrEqual(BEAT_WALK_ARRIVE_FRAMES);
  });
});

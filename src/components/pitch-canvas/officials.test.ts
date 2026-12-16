import { describe, expect, it } from 'vitest';
import { REFEREE_MIN_BALL_GAP, refereeTarget, stepReferee } from './officials';

const RUNNING = { attackDirection: 1 as const, stoppageSpot: null };

describe('refereeTarget', () => {
  it('trails the ball rather than standing on it', () => {
    const target = refereeTarget({ ...RUNNING, ball: { x: 0.6, y: 0.5 } });
    expect(target.x).toBeLessThan(0.6 - 0.04);
  });

  it('trails the other way when the attack runs the other way', () => {
    const target = refereeTarget({ ...RUNNING, attackDirection: -1, ball: { x: 0.4, y: 0.5 } });
    expect(target.x).toBeGreaterThan(0.4 + 0.04);
  });

  it('keeps to the side of the ball with more pitch on it', () => {
    const low = refereeTarget({ ...RUNNING, ball: { x: 0.5, y: 0.8 } });
    const high = refereeTarget({ ...RUNNING, ball: { x: 0.5, y: 0.2 } });
    expect(low.y).toBeLessThan(0.8);
    expect(high.y).toBeGreaterThan(0.2);
  });

  it('never stands closer to the ball than the gap that keeps it visible', () => {
    for (const x of [0.02, 0.06, 0.5, 0.94, 0.98]) {
      for (const y of [0.02, 0.5, 0.98]) {
        const target = refereeTarget({ ...RUNNING, ball: { x, y } });
        expect(Math.abs(target.x - x)).toBeGreaterThanOrEqual(REFEREE_MIN_BALL_GAP - 1e-9);
      }
    }
  });

  it('stays on the pitch', () => {
    for (const x of [0, 0.5, 1]) {
      for (const y of [0, 0.5, 1]) {
        const target = refereeTarget({ ...RUNNING, ball: { x, y } });
        expect(target.x).toBeGreaterThanOrEqual(0.06);
        expect(target.x).toBeLessThanOrEqual(0.94);
        expect(target.y).toBeGreaterThanOrEqual(0.08);
        expect(target.y).toBeLessThanOrEqual(0.92);
      }
    }
  });

  it('is the centre of the ring when the whistle has gone', () => {
    const spot = { x: 0.42, y: 0.55 };
    const target = refereeTarget({ attackDirection: 1, stoppageSpot: spot, ball: { x: 0.9, y: 0.1 } });
    expect(Math.hypot(target.x - spot.x, target.y - spot.y)).toBeLessThan(0.06);
  });
});

describe('stepReferee', () => {
  it('closes the gap without teleporting', () => {
    const next = stepReferee({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 });
    expect(next.x).toBeGreaterThan(0.2);
    expect(next.x).toBeLessThan(0.3);
    expect(next.y).toBeGreaterThan(0.2);
    expect(next.y).toBeLessThan(0.3);
  });

  it('never overshoots the target', () => {
    const current = { x: 0.5, y: 0.5 };
    const target = { x: 0.51, y: 0.5 };
    const next = stepReferee(current, target);
    expect(next.x).toBeLessThanOrEqual(target.x);
    expect(next.x).toBeGreaterThanOrEqual(current.x);
  });

  it('arrives', () => {
    let position = { x: 0.2, y: 0.2 };
    for (let frame = 0; frame < 2000; frame += 1) {
      position = stepReferee(position, { x: 0.8, y: 0.8 });
    }
    expect(position.x).toBeCloseTo(0.8, 3);
    expect(position.y).toBeCloseTo(0.8, 3);
  });

  it('covers the same ground at half the cadence', () => {
    let fast = { x: 0.2, y: 0.2 };
    let slow = { x: 0.2, y: 0.2 };
    for (let frame = 0; frame < 60; frame += 1) fast = stepReferee(fast, { x: 0.8, y: 0.8 });
    for (let frame = 0; frame < 120; frame += 1) slow = stepReferee(slow, { x: 0.8, y: 0.8 }, 0.5);
    expect(slow.x).toBeCloseTo(fast.x, 4);
  });

  it('does not move when he is already there, or on a dead frame', () => {
    expect(stepReferee({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 })).toEqual({ x: 0.5, y: 0.5 });
    expect(stepReferee({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }, 0)).toEqual({ x: 0.2, y: 0.2 });
  });

  it('treats a broken frame scale as an ordinary frame rather than freezing', () => {
    expect(stepReferee({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }, Number.NaN))
      .toEqual(stepReferee({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }, 1));
  });
});

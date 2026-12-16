import { describe, expect, it } from 'vitest';
import {
  GOAL_HEIGHT_METERS,
  GOAL_MOUTH_SPAN_METERS,
  goalFrameShake,
  netRippleMeters,
} from './goal-impact';

describe('netRippleMeters', () => {
  const at = (across: number, up: number, t: number, impactAcross = 0.5, impactUp = 0.5) =>
    netRippleMeters({ across, up, t, impactAcross, impactUp });

  it('pushes the net out hardest exactly where the ball is, on the frame it arrives', () => {
    const atImpact = at(0.2, 0.9, 0, 0.2, 0.9);
    const farSide = at(0.9, 0.1, 0, 0.2, 0.9);
    expect(atImpact).toBeGreaterThan(0.3);
    expect(Math.abs(atImpact)).toBeGreaterThan(Math.abs(farSide) * 4);
  });

  it('falls off with distance from the ball rather than moving the whole net', () => {
    // The ripple travels, so a single frame can be quieter at the ball than a
    // metre away from it. What has to decay is the envelope: the biggest
    // displacement the window ever reaches at each point of the net.
    const peak = (across: number, up: number) => {
      let best = 0;
      for (let t = 0; t <= 1; t += 0.02) {
        best = Math.max(best, Math.abs(at(across, up, t, 0.5, 0.5)));
      }
      return best;
    };
    const atImpact = peak(0.5, 0.5);
    const aMetreAway = peak(0.5, 0.1);
    const otherEnd = peak(0.0, 0.0);
    expect(atImpact).toBeGreaterThan(aMetreAway);
    expect(aMetreAway).toBeGreaterThan(otherEnd);
    expect(otherEnd).toBeLessThan(atImpact * 0.15);
  });

  it('is gone by the end of the window', () => {
    for (const across of [0, 0.25, 0.5, 0.75, 1]) {
      for (const up of [0, 0.5, 1]) {
        expect(at(across, up, 1)).toBeCloseTo(0, 9);
      }
    }
  });

  it('gives a top corner and a ball along the ground two different pictures', () => {
    const topCorner = at(0.95, 0.9, 0.05, 0.95, 0.9);
    const bottomCorner = at(0.05, 0.05, 0.05, 0.05, 0.05);
    // Same window, same net: only the point the ball hit differs, and the far
    // end of the mouth has to stay quiet in both.
    expect(Math.abs(topCorner)).toBeGreaterThan(0.2);
    expect(Math.abs(bottomCorner)).toBeGreaterThan(0.2);
    expect(Math.abs(at(0.05, 0.05, 0.05, 0.95, 0.9))).toBeLessThan(Math.abs(topCorner));
    expect(Math.abs(at(0.95, 0.9, 0.05, 0.05, 0.05))).toBeLessThan(Math.abs(bottomCorner));
  });

  it('never leaves the range the drawing layer can use', () => {
    for (const t of [-0.2, 0, 0.3, 0.7, 1, 1.4]) {
      for (const across of [-1, 0, 0.5, 1, 2]) {
        for (const up of [-1, 0, 0.5, 1, 2]) {
          const value = at(across, up, t, 0.4, 0.6);
          expect(Number.isFinite(value)).toBe(true);
          expect(Math.abs(value)).toBeLessThanOrEqual(0.34);
        }
      }
    }
  });

  it('measures the mouth in metres, so a ripple cannot be wider than the goal', () => {
    expect(GOAL_MOUTH_SPAN_METERS).toBeCloseTo(7.32, 2);
    expect(GOAL_HEIGHT_METERS).toBeCloseTo(2.44, 2);
  });
});

describe('goalFrameShake', () => {
  it('does not move a frame that was not hit', () => {
    expect(goalFrameShake({ framesRemaining: 0, maxFrames: 20, frame: 3, strengthPx: 2 })).toEqual({ x: 0, y: 0 });
    expect(goalFrameShake({ framesRemaining: 10, maxFrames: 0, frame: 3, strengthPx: 2 })).toEqual({ x: 0, y: 0 });
    expect(goalFrameShake({ framesRemaining: 10, maxFrames: 20, frame: 3, strengthPx: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('knocks hardest on the first frame and settles to nothing', () => {
    const first = goalFrameShake({ framesRemaining: 20, maxFrames: 20, frame: 0, strengthPx: 2 });
    const half = goalFrameShake({ framesRemaining: 10, maxFrames: 20, frame: 0, strengthPx: 2 });
    const last = goalFrameShake({ framesRemaining: 1, maxFrames: 20, frame: 0, strengthPx: 2 });
    expect(Math.hypot(first.x, first.y)).toBeGreaterThan(Math.hypot(half.x, half.y));
    expect(Math.hypot(half.x, half.y)).toBeGreaterThan(Math.hypot(last.x, last.y));
    expect(Math.hypot(first.x, first.y)).toBeLessThanOrEqual(2.6);
  });

  it('does not hold one pose', () => {
    const poses = new Set<string>();
    for (let frame = 0; frame < 12; frame += 1) {
      const shake = goalFrameShake({ framesRemaining: 20, maxFrames: 20, frame, strengthPx: 2 });
      poses.add(shake.x.toFixed(4) + ':' + shake.y.toFixed(4));
    }
    expect(poses.size).toBeGreaterThan(6);
  });

  it('survives a broken counter without throwing', () => {
    expect(goalFrameShake({ framesRemaining: Number.NaN, maxFrames: 20, frame: 0, strengthPx: 2 })).toEqual({ x: 0, y: 0 });
    const shake = goalFrameShake({ framesRemaining: 20, maxFrames: 20, frame: Number.NaN, strengthPx: 2 });
    expect(Number.isFinite(shake.x)).toBe(true);
    expect(Number.isFinite(shake.y)).toBe(true);
  });
});

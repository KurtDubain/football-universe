import { describe, expect, it } from 'vitest';
import { CROWD_PULSE_EASE, crowdPulseTarget, easeCrowdPulse } from './crowd-pulse';

const IDLE = {
  beatFrames: 0,
  beatMaxFrames: 108,
  setPieceSetup: false,
  outcomeFrames: 0,
  outcomeMaxFrames: 72,
};

describe('crowdPulseTarget', () => {
  it('leaves the stand seated when nothing is happening', () => {
    expect(crowdPulseTarget(IDLE)).toBe(0);
  });

  it('gets the stand up for a card and lets it sit back down', () => {
    const start = crowdPulseTarget({ ...IDLE, beatFrames: 108 });
    const middle = crowdPulseTarget({ ...IDLE, beatFrames: 60 });
    const end = crowdPulseTarget({ ...IDLE, beatFrames: 1 });
    expect(start).toBeLessThan(middle);
    expect(middle).toBeGreaterThan(end);
    expect(crowdPulseTarget({ ...IDLE, beatFrames: 108 })).toBeCloseTo(0, 9);
    expect(crowdPulseTarget({ ...IDLE, beatFrames: 1 })).toBeLessThan(0.05);
  });

  it('answers a save or a miss without pretending it was a goal', () => {
    const peak = crowdPulseTarget({ ...IDLE, outcomeFrames: 64 });
    expect(peak).toBeGreaterThan(0.4);
    expect(peak).toBeLessThan(1);
  });

  it('holds the stand up while a set piece is being prepared', () => {
    expect(crowdPulseTarget({ ...IDLE, setPieceSetup: true })).toBeCloseTo(0.3, 9);
  });

  it('takes the loudest of the moments on screen, never their sum', () => {
    const both = crowdPulseTarget({ ...IDLE, beatFrames: 60, setPieceSetup: true });
    expect(both).toBeLessThanOrEqual(0.5);
    expect(both).toBeGreaterThanOrEqual(0.3);
  });

  it('never asks for more than a full stand', () => {
    for (const beatFrames of [1, 12, 60, 108]) {
      for (const outcomeFrames of [1, 10, 40, 72]) {
        const pulse = crowdPulseTarget({ ...IDLE, beatFrames, outcomeFrames, setPieceSetup: true });
        expect(pulse).toBeGreaterThanOrEqual(0);
        expect(pulse).toBeLessThanOrEqual(1);
      }
    }
  });

  it('ignores a window that has already run out', () => {
    expect(crowdPulseTarget({ ...IDLE, beatFrames: 0, beatMaxFrames: 0 })).toBe(0);
    expect(crowdPulseTarget({ ...IDLE, outcomeFrames: -5 })).toBe(0);
  });
});

describe('easeCrowdPulse', () => {
  it('moves toward the target without reaching it in one frame', () => {
    const next = easeCrowdPulse(0, 0.5);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(0.5);
    expect(next).toBeCloseTo(0.5 * CROWD_PULSE_EASE, 9);
  });

  it('settles on the target', () => {
    let value = 0;
    for (let frame = 0; frame < 200; frame += 1) value = easeCrowdPulse(value, 0.3);
    expect(value).toBeCloseTo(0.3, 6);
  });

  it('comes back down as well as up', () => {
    let value = 0.5;
    for (let frame = 0; frame < 200; frame += 1) value = easeCrowdPulse(value, 0);
    expect(value).toBeCloseTo(0, 6);
  });

  it('covers the same ground at half the cadence', () => {
    let fast = 0;
    let slow = 0;
    for (let frame = 0; frame < 60; frame += 1) fast = easeCrowdPulse(fast, 0.5);
    for (let frame = 0; frame < 120; frame += 1) slow = easeCrowdPulse(slow, 0.5, 0.5);
    expect(slow).toBeCloseTo(fast, 6);
  });

  it('survives a broken value', () => {
    expect(easeCrowdPulse(Number.NaN, 0.4)).toBe(0.4);
    expect(easeCrowdPulse(0.2, Number.NaN)).toBe(0.2);
  });
});

import { describe, expect, it } from 'vitest';
import {
  computeCrowdBedIntensity,
  computeCrowdGainLevel,
  computeCrowdIntensity,
  CROWD_DANGER_LIFT,
  GOAL_AFTERGLOW_LIFT,
  GOAL_AFTERGLOW_SECONDS,
  goalAfterglowLift,
  type MatchAtmosphereSnapshot,
} from './match-soundscape';

const PRESTIGE = 0.2;

function snapshot(overrides: Partial<MatchAtmosphereSnapshot> = {}): MatchAtmosphereSnapshot {
  return {
    minute: 30,
    maxMinute: 90,
    homeScore: 0,
    awayScore: 0,
    inShootout: false,
    paused: false,
    ...overrides,
  };
}

const quietMatch = snapshot();
const quietIntensity = computeCrowdIntensity(quietMatch, PRESTIGE);

describe('crowd bed afterglow and danger', () => {
  it('sits on the existing baseline when nothing is dangerous and no goal has gone in', () => {
    expect(computeCrowdBedIntensity(quietMatch, PRESTIGE)).toBeCloseTo(quietIntensity, 10);
    expect(computeCrowdBedIntensity(quietMatch, PRESTIGE, {
      danger: 0,
      secondsSinceGoal: null,
    })).toBeCloseTo(quietIntensity, 10);
    expect(goalAfterglowLift(null)).toBe(0);
  });

  it('lifts the bed during the first three seconds after a goal', () => {
    for (const seconds of [0, 1, 2, 3]) {
      const target = computeCrowdBedIntensity(quietMatch, PRESTIGE, {
        danger: 0,
        secondsSinceGoal: seconds,
      });
      // A measurable lift in intensity, and therefore in the bed's gain target.
      expect(target).toBeGreaterThan(quietIntensity + 0.05);
      expect(computeCrowdGainLevel(target, 0, false))
        .toBeGreaterThan(computeCrowdGainLevel(quietIntensity, 0, false));
    }
    expect(goalAfterglowLift(0)).toBeCloseTo(GOAL_AFTERGLOW_LIFT, 10);
    expect(goalAfterglowLift(3)).toBeGreaterThan(0.1);
  });

  it('decays continuously and is back on the quiet baseline by the end of the afterglow', () => {
    const samples = [0, 1, 2, 3, 5, 7].map((seconds) =>
      computeCrowdBedIntensity(quietMatch, PRESTIGE, { danger: 0, secondsSinceGoal: seconds }));
    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index]).toBeLessThan(samples[index - 1]);
      expect(samples[index]).toBeGreaterThan(quietIntensity);
    }

    const justBeforeEnd = computeCrowdBedIntensity(quietMatch, PRESTIGE, {
      danger: 0,
      secondsSinceGoal: GOAL_AFTERGLOW_SECONDS - 1,
    });
    expect(justBeforeEnd).toBeGreaterThan(quietIntensity);
    expect(justBeforeEnd).toBeLessThan(quietIntensity + 0.02);

    for (const seconds of [GOAL_AFTERGLOW_SECONDS, GOAL_AFTERGLOW_SECONDS + 1, 30]) {
      expect(computeCrowdBedIntensity(quietMatch, PRESTIGE, {
        danger: 0,
        secondsSinceGoal: seconds,
      })).toBeCloseTo(quietIntensity, 10);
    }
  });

  it('raises the bed clearly when presentation danger is high', () => {
    const calm = computeCrowdBedIntensity(quietMatch, PRESTIGE, {
      danger: 0.05,
      secondsSinceGoal: null,
    });
    const dangerous = computeCrowdBedIntensity(quietMatch, PRESTIGE, {
      danger: 0.95,
      secondsSinceGoal: null,
    });

    expect(dangerous).toBeGreaterThan(calm + 0.1);
    expect(dangerous - quietIntensity).toBeCloseTo(0.95 * CROWD_DANGER_LIFT, 10);
    expect(computeCrowdGainLevel(dangerous, 0.95, false))
      .toBeGreaterThan(computeCrowdGainLevel(calm, 0.05, false));
  });

  it('keeps the paused and shootout branches exactly where they were', () => {
    const paused = snapshot({ paused: true });
    const shootout = snapshot({ minute: 121, maxMinute: 120, inShootout: true });

    expect(computeCrowdIntensity(paused, PRESTIGE)).toBe(0.16);
    expect(computeCrowdIntensity(shootout, PRESTIGE)).toBe(0.9);
    // Neither danger nor a goal may lift a paused or shootout bed.
    expect(computeCrowdBedIntensity(paused, PRESTIGE, {
      danger: 1,
      secondsSinceGoal: 0,
    })).toBe(0.16);
    expect(computeCrowdBedIntensity(shootout, PRESTIGE, {
      danger: 1,
      secondsSinceGoal: 0,
    })).toBe(0.9);
  });

  it('clamps the combined lift to full intensity', () => {
    const loud = snapshot({ minute: 89, homeScore: 1, awayScore: 1 });
    const target = computeCrowdBedIntensity(loud, 0.7, {
      danger: 1,
      secondsSinceGoal: 0,
    });
    expect(target).toBeLessThanOrEqual(1);
    expect(target).toBeGreaterThan(computeCrowdBedIntensity(loud, 0.7, {
      danger: 0,
      secondsSinceGoal: null,
    }));
  });
});

import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../../types/match';
import type { TeamBase, TeamState } from '../../types/team';
import { BALANCE } from '../../config/balance';
import { applySeasonEndReset } from '../state-updater';
import { updateCoachPressure } from './coach-pressure';

const teamBase = {
  id: 'team-a',
  expectation: 3,
} as TeamBase;

const draw = {
  homeTeamId: 'team-a',
  awayTeamId: 'team-b',
  homeGoals: 1,
  awayGoals: 1,
} as MatchResult;

const loss = {
  homeTeamId: 'team-a',
  awayTeamId: 'team-b',
  homeGoals: 0,
  awayGoals: 1,
} as MatchResult;

const win = {
  homeTeamId: 'team-a',
  awayTeamId: 'team-b',
  homeGoals: 2,
  awayGoals: 0,
} as MatchResult;

const losses = (count: number): ('W' | 'D' | 'L')[] => ['W', ...Array.from({ length: count }, () => 'L' as const)];

describe('coach pressure precision', () => {
  it('normalizes match updates to one decimal place', () => {
    const result = updateCoachPressure(10.799999999999999, draw, 'team-a', teamBase, [], false, { seasonProgress: 1 });

    expect(Number.isInteger(result.newPressure * 10)).toBe(true);
  });

  it('normalizes pressure carried into a new season', () => {
    const state = {
      coachPressure: 35.99999999999999,
    } as TeamState;

    expect(applySeasonEndReset(state, 5, 16).coachPressure).toBe(10.8);
  });
});

describe('grace period (E1)', () => {
  it('protects a coach until the opening stretch of the season is played', () => {
    const protectedUpdate = updateCoachPressure(79, loss, 'team-a', teamBase, [], false, {
      seasonProgress: BALANCE.COACH_GRACE_PROGRESS - 0.05,
      coachBase: { pressureResistance: 50 },
    });
    expect(protectedUpdate.newPressure).toBeGreaterThanOrEqual(BALANCE.FIRING_THRESHOLD);
    expect(protectedUpdate.shouldFire).toBe(false);
    expect(protectedUpdate.fireReason).toBeNull();

    const exposed = updateCoachPressure(79, loss, 'team-a', teamBase, [], false, {
      seasonProgress: BALANCE.COACH_GRACE_PROGRESS + 0.05,
      coachBase: { pressureResistance: 50 },
    });
    expect(exposed.shouldFire).toBe(true);
    expect(exposed.fireReason).toContain('执教压力过大');
  });

  it('still lets pressure build during the grace period', () => {
    const early = updateCoachPressure(30, loss, 'team-a', teamBase, [], false, { seasonProgress: 0 });
    expect(early.newPressure).toBe(35);
  });
});

describe('pressure resistance (B3)', () => {
  it('slows a rise for a resistant coach and speeds it up for a fragile one', () => {
    const neutral = updateCoachPressure(30, loss, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 50 },
    });
    const tough = updateCoachPressure(30, loss, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 95 },
    });
    const fragile = updateCoachPressure(30, loss, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 35 },
    });

    expect(neutral.newPressure).toBe(35);
    expect(tough.newPressure).toBeLessThan(neutral.newPressure);
    expect(fragile.newPressure).toBeGreaterThan(neutral.newPressure);
  });

  it('stays inside the ±30% band and never touches relief', () => {
    const top = updateCoachPressure(30, loss, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 100 },
    });
    const bottom = updateCoachPressure(30, loss, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 0 },
    });
    expect(top.newPressure).toBeCloseTo(30 + 5 * 0.7, 1);
    expect(bottom.newPressure).toBeCloseTo(30 + 5 * 1.3, 1);

    const reliefTough = updateCoachPressure(30, win, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 95 },
    });
    const reliefNeutral = updateCoachPressure(30, win, 'team-a', teamBase, [], false, {
      seasonProgress: 1, coachBase: { pressureResistance: 50 },
    });
    expect(reliefTough.newPressure).toBe(reliefNeutral.newPressure);
  });

  it('leaves pressure untouched when no coach is supplied', () => {
    expect(updateCoachPressure(30, loss, 'team-a', teamBase, [], false, { seasonProgress: 1 }).newPressure).toBe(35);
  });
});

describe('losing streak (B6)', () => {
  it('ramps the climb with the length of the streak', () => {
    const pressureAt = (streak: number) => updateCoachPressure(30, loss, 'team-a', teamBase, losses(streak), false, {
      seasonProgress: 1, coachBase: { pressureResistance: 50 },
    }).newPressure;

    expect(pressureAt(0)).toBe(35);
    expect(pressureAt(1)).toBe(35);
    expect(pressureAt(2)).toBe(35);
    expect(pressureAt(3)).toBe(36);
    expect(pressureAt(4)).toBe(38);
    expect(pressureAt(5)).toBe(41);
  });

  it('never fires on the streak alone', () => {
    const collapse = updateCoachPressure(10, loss, 'team-a', teamBase, losses(5), false, {
      seasonProgress: 1, coachBase: { pressureResistance: 50 },
    });
    expect(collapse.newPressure).toBe(21);
    expect(collapse.shouldFire).toBe(false);
  });

  it('names the run that caused a sacking', () => {
    const afterRun = updateCoachPressure(79, loss, 'team-a', teamBase, losses(4), false, {
      seasonProgress: 1, coachBase: { pressureResistance: 50 },
    });
    expect(afterRun.shouldFire).toBe(true);
    expect(afterRun.fireReason).toContain('4连败后执教压力过大');

    const ordinary = updateCoachPressure(79, loss, 'team-a', teamBase, losses(1), false, {
      seasonProgress: 1, coachBase: { pressureResistance: 50 },
    });
    expect(ordinary.shouldFire).toBe(true);
    expect(ordinary.fireReason).toContain('执教压力过大');
    expect(ordinary.fireReason).not.toContain('连败');
  });
});

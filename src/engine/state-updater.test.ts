import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../types/match';
import type { TeamBase, TeamState } from '../types/team';
import { BALANCE } from '../config/balance';
import { applyMatchStateChanges, applyRestRecovery } from './state-updater';

const teamBase = { id: 't1', depth: 70 } as TeamBase;

function state(overrides: Partial<TeamState> = {}): TeamState {
  return {
    id: 't1',
    leagueLevel: 1,
    morale: 60,
    fatigue: 10,
    momentum: 0,
    squadHealth: 90,
    coachPressure: 10,
    recentForm: [],
    ...overrides,
  };
}

function result(homeGoals: number, awayGoals: number): MatchResult {
  return { homeGoals, awayGoals } as MatchResult;
}

/** Home side perspective: `homeGoals` is ours. */
function afterMatch(morale: number, homeGoals: number, awayGoals: number, moraleBuff = 0): number {
  return applyMatchStateChanges(state({ morale }), teamBase, result(homeGoals, awayGoals), true, moraleBuff).morale;
}

describe('applyMatchStateChanges — morale drift', () => {
  it('keeps the pre-4.92.0 drift when no moraleBuff is passed', () => {
    // Loss: 90 - 4 = 86, still above 75, so one step down.
    expect(afterMatch(90, 0, 1)).toBe(85);
    // Draw: 30 + 2 = 32, still below 45, so one step up.
    expect(afterMatch(30, 1, 1)).toBe(33);
    // Inside the 45..75 band nothing drifts at all.
    expect(afterMatch(60, 0, 1)).toBe(56);
  });

  it('cools a hot streak faster for a high-morale coach', () => {
    expect(afterMatch(90, 0, 1, 6)).toBe(84); // 86 - (1 + 6 * 0.25) = 83.5 → 84
    expect(afterMatch(90, 0, 1, 10)).toBe(83); // 86 - 3.5 = 82.5 → 83
    expect(afterMatch(90, 0, 1, 6)).toBeLessThan(afterMatch(90, 0, 1, 0));
  });

  it('recovers a slump faster for a high-morale coach', () => {
    expect(afterMatch(30, 1, 1, 6)).toBe(35); // 32 + 2.5 = 34.5 → 35
    expect(afterMatch(30, 1, 1, 6)).toBeGreaterThan(afterMatch(30, 1, 1, 0));
  });

  it('does not move morale that is already near equilibrium', () => {
    expect(afterMatch(70, 0, 1, 10)).toBe(afterMatch(70, 0, 1, 0));
    expect(afterMatch(70, 0, 1, 10)).toBe(66);
  });

  it('treats a negative moraleBuff as no bonus', () => {
    expect(afterMatch(90, 0, 1, -3)).toBe(afterMatch(90, 0, 1, 0));
  });

  it('leaves morale a whole number', () => {
    for (const buff of [2, 3, 5, 7, 9]) {
      expect(Number.isInteger(afterMatch(90, 0, 1, buff))).toBe(true);
      expect(Number.isInteger(afterMatch(30, 1, 1, buff))).toBe(true);
    }
  });

  it('still clamps to 15..100', () => {
    expect(afterMatch(15, 0, 5, 0)).toBe(15);
    expect(afterMatch(15, 0, 5, 10)).toBe(15);
    expect(afterMatch(100, 9, 0, 0)).toBe(100);
    expect(afterMatch(100, 9, 0, 10)).toBe(100);
  });

  it('uses the shared scale constant', () => {
    expect(BALANCE.MORALE_BUFF_SCALE).toBeGreaterThan(0);
    expect(BALANCE.MORALE_BUFF_SCALE).toBeLessThanOrEqual(0.5);
  });
});

describe('applyRestRecovery — morale drift', () => {
  it('keeps the pre-4.92.0 recovery when no moraleBuff is passed', () => {
    expect(applyRestRecovery(state({ morale: 50 })).morale).toBe(52);
    expect(applyRestRecovery(state({ morale: 70 })).morale).toBe(70);
    expect(applyRestRecovery(state({ morale: 90 })).morale).toBe(90);
  });

  it('recovers a tired squad faster for a high-morale coach', () => {
    expect(applyRestRecovery(state({ morale: 50 }), 6).morale).toBe(54); // 50 + 2 + 1.5 = 53.5 → 54
    expect(applyRestRecovery(state({ morale: 50 }), 6).morale)
      .toBeGreaterThan(applyRestRecovery(state({ morale: 50 }), 0).morale);
  });

  it('also pulls a saturated squad back down during rest', () => {
    expect(applyRestRecovery(state({ morale: 90 }), 6).morale).toBe(89); // 90 - 1.5 = 88.5 → 89
    expect(applyRestRecovery(state({ morale: 90 }), 6).morale)
      .toBeLessThan(applyRestRecovery(state({ morale: 90 }), 0).morale);
  });

  it('leaves the 65..75 band alone', () => {
    expect(applyRestRecovery(state({ morale: 70 }), 10).morale).toBe(70);
  });

  it('leaves morale a whole number and still clamps to 0..100', () => {
    expect(Number.isInteger(applyRestRecovery(state({ morale: 50 }), 7).morale)).toBe(true);
    expect(applyRestRecovery(state({ morale: 100 }), 10).morale).toBeLessThanOrEqual(100);
    expect(applyRestRecovery(state({ morale: 1 }), 0).morale).toBe(3);
  });

  it('does not touch fatigue or squad health', () => {
    const before = state({ morale: 50, fatigue: 40, squadHealth: 80 });
    const after = applyRestRecovery(before, 8);
    expect(after.fatigue).toBe(applyRestRecovery(before, 0).fatigue);
    expect(after.squadHealth).toBe(applyRestRecovery(before, 0).squadHealth);
  });
});

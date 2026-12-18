import { describe, expect, it } from 'vitest';
import type { MatchResult } from '../../types/match';
import type { GameWorld } from './season-manager';
import { executeCurrentWindow, initializeGameWorld } from './season-manager';
import { formatWinnerPerspectiveScore } from './post-match';

const result = {
  homeGoals: 2,
  awayGoals: 3,
  etHomeGoals: 0,
  etAwayGoals: 1,
} as MatchResult;

describe('post-match narrative formatting', () => {
  it('prints the score from the named winner perspective', () => {
    expect(formatWinnerPerspectiveScore(result, false)).toBe('4-2');
    expect(formatWinnerPerspectiveScore({ ...result, homeGoals: 4, awayGoals: 1 }, true)).toBe('4-2');
  });
});

/**
 * The grace period used to be unreachable: the only caller of
 * `shouldFireCoach` passed a fixed `seasonProgress` of 1, so the opening
 * stretch of a season was never protected. These tests go through the real
 * window pipeline, because a unit test on the pressure step cannot see how
 * the caller wires it.
 */
describe('coach firing wiring', () => {
  const SEED = 20260722;

  function playedBy(world: GameWorld, teamId: string): number {
    const level = world.teamStates[teamId].leagueLevel;
    const table = level === 1 ? world.league1Standings : level === 2 ? world.league2Standings : world.league3Standings;
    return table.find(row => row.teamId === teamId)?.played ?? 0;
  }

  function coachOf(world: GameWorld, teamId: string): string | undefined {
    return Object.keys(world.coachStates).find(id => world.coachStates[id].currentTeamId === teamId);
  }

  /** Keep the board on the brink of sacking whoever is in charge. */
  function pinPressure(world: GameWorld, teamId: string): GameWorld {
    return {
      ...world,
      teamStates: { ...world.teamStates, [teamId]: { ...world.teamStates[teamId], coachPressure: 99 } },
    };
  }

  it('protects the opening stretch and sacks once the season is under way', () => {
    let world = initializeGameWorld(SEED);
    const teamId = Object.keys(world.teamBases)[0];
    const originalCoach = coachOf(world, teamId)!;
    const tableSize = (() => {
      const level = world.teamStates[teamId].leagueLevel;
      const table = level === 1 ? world.league1Standings : level === 2 ? world.league2Standings : world.league3Standings;
      return table.length;
    })();
    const totalMatches = (tableSize - 1) * 2;

    // Play until the club has actually played a league match, with pressure
    // pinned at 99 the whole way.
    for (let step = 0; step < 40 && playedBy(world, teamId) === 0; step++) {
      world = executeCurrentWindow(pinPressure(world, teamId), { favoriteTeamIds: [], favoritePlayerIds: [] }).world;
    }
    expect(playedBy(world, teamId)).toBeGreaterThan(0);
    expect(playedBy(world, teamId) / totalMatches).toBeLessThan(0.2);
    expect(coachOf(world, teamId)).toBe(originalCoach);

    // Past the grace period the same pressure costs the coach his job.
    let fired = false;
    for (let step = 0; step < 80 && !fired; step++) {
      const before = coachOf(world, teamId);
      world = executeCurrentWindow(pinPressure(world, teamId), { favoriteTeamIds: [], favoritePlayerIds: [] }).world;
      if (playedBy(world, teamId) / totalMatches >= 0.2 && coachOf(world, teamId) !== before) fired = true;
    }
    expect(fired).toBe(true);
  }, 30000);
});

/**
 * `moraleBuff` used to be display-only. These go through the real window
 * pipeline because a unit test on the state updater cannot see whether the
 * caller actually hands the coach's stat over — in both the post-match drift
 * and the rest recovery.
 */
describe('coach morale wiring (B4)', () => {
  const SEED = 20260722;

  function coachOf(world: GameWorld, teamId: string): string | undefined {
    return Object.keys(world.coachStates).find(id => world.coachStates[id].currentTeamId === teamId);
  }

  /**
   * Run a few windows with the club's morale re-pinned before each one, so the
   * two runs see identical match inputs and only the drift differs.
   */
  function runWindows(moraleBuff: number, morale: number, windows = 3): number {
    let world = initializeGameWorld(SEED);
    const teamId = Object.keys(world.teamBases)[0];
    const coachId = coachOf(world, teamId)!;
    for (let step = 0; step < windows; step++) {
      world = {
        ...world,
        coachBases: {
          ...world.coachBases,
          [coachId]: { ...world.coachBases[coachId], moraleBuff },
        },
        teamStates: {
          ...world.teamStates,
          [teamId]: { ...world.teamStates[teamId], morale, coachPressure: 0 },
        },
      };
      world = executeCurrentWindow(world, { favoriteTeamIds: [], favoritePlayerIds: [] }).world;
    }
    return world.teamStates[teamId].morale;
  }

  it('cools a saturated squad faster under a high-morale coach', () => {
    const high = runWindows(10, 90);
    const none = runWindows(0, 90);
    expect(high).toBeLessThan(none);
    expect(Number.isInteger(high)).toBe(true);
    expect(high).toBeGreaterThanOrEqual(15);
  }, 30000);

  it('lifts a slumping squad faster under a high-morale coach', () => {
    const high = runWindows(10, 20);
    const none = runWindows(0, 20);
    expect(high).toBeGreaterThan(none);
    expect(Number.isInteger(high)).toBe(true);
    expect(high).toBeLessThanOrEqual(100);
  }, 30000);
});

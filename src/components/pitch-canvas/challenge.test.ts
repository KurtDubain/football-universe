import { describe, expect, it } from 'vitest';
import { CHALLENGE_FRAMES, challengeProgress, pickChallenge } from './challenge';

// The ball sits between a home holder and an away challenger who is close
// enough to have reached it, with a second away player nowhere near.
const BALL = { x: 0.52, y: 0.5 };
const HOME_HOLDER = { x: 0.47, y: 0.5, teamSide: 'home' as const };
const AWAY_NEAR = { x: 0.55, y: 0.52, teamSide: 'away' as const };
const AWAY_FAR = { x: 0.95, y: 0.1, teamSide: 'away' as const };

describe('pickChallenge', () => {
  it('gives the challenge to the nearest player of the side that won the ball', () => {
    const plan = pickChallenge({
      ball: BALL,
      players: [HOME_HOLDER, AWAY_NEAR, AWAY_FAR],
      winningSide: 'away',
      previousHolderIndex: 0,
    });
    expect(plan).toEqual({ challengerIndex: 1, tackledIndex: 0 });
  });

  it('ignores the side that lost it when choosing who challenged', () => {
    // The holder is standing on the ball; the challenger is three metres off it.
    const plan = pickChallenge({
      ball: { x: 0.5, y: 0.5 },
      players: [{ x: 0.49, y: 0.5, teamSide: 'home' }, AWAY_NEAR, AWAY_FAR],
      winningSide: 'away',
      previousHolderIndex: 0,
    });
    expect(plan?.challengerIndex).toBe(1);
  });

  it('stages nothing when nobody was close enough to have reached the ball', () => {
    expect(pickChallenge({
      ball: { x: 0.1, y: 0.1 },
      players: [HOME_HOLDER, AWAY_NEAR, AWAY_FAR],
      winningSide: 'away',
      previousHolderIndex: 0,
    })).toBeNull();
  });

  it('leaves the dispossessed player alone when they were nowhere near it', () => {
    const far = { x: 0.05, y: 0.95, teamSide: 'home' as const };
    const plan = pickChallenge({
      ball: BALL,
      players: [far, AWAY_NEAR, AWAY_FAR],
      winningSide: 'away',
      previousHolderIndex: 0,
    });
    expect(plan).toEqual({ challengerIndex: 1, tackledIndex: null });
  });

  it('never stages a player winning the ball off their own team-mate', () => {
    const plan = pickChallenge({
      ball: BALL,
      players: [HOME_HOLDER, AWAY_NEAR, AWAY_FAR],
      winningSide: 'away',
      previousHolderIndex: 1,
    });
    expect(plan?.tackledIndex).toBeNull();
  });

  it('copes with not knowing who had the ball', () => {
    const plan = pickChallenge({
      ball: BALL,
      players: [HOME_HOLDER, AWAY_NEAR, AWAY_FAR],
      winningSide: 'away',
      previousHolderIndex: null,
    });
    expect(plan).toEqual({ challengerIndex: 1, tackledIndex: null });
  });

  it('measures the pitch in metres, not in normalized units', () => {
    // 0.11 of the pitch length is 11.6 m, inside the reach; 0.13 of it is
    // 13.7 m, outside. The same 0.17 step across the width is only 11.6 m.
    const alongLength = pickChallenge({
      ball: { x: 0.5, y: 0.5 },
      players: [{ x: 0.61, y: 0.5, teamSide: 'away' }],
      winningSide: 'away',
      previousHolderIndex: null,
    });
    const tooFarAlongLength = pickChallenge({
      ball: { x: 0.5, y: 0.5 },
      players: [{ x: 0.63, y: 0.5, teamSide: 'away' }],
      winningSide: 'away',
      previousHolderIndex: null,
    });
    const acrossWidth = pickChallenge({
      ball: { x: 0.5, y: 0.5 },
      players: [{ x: 0.5, y: 0.67, teamSide: 'away' }],
      winningSide: 'away',
      previousHolderIndex: null,
    });
    expect(alongLength?.challengerIndex).toBe(0);
    expect(tooFarAlongLength).toBeNull();
    expect(acrossWidth?.challengerIndex).toBe(0);
  });
});

describe('challengeProgress', () => {
  it('runs from nothing to done', () => {
    expect(challengeProgress(CHALLENGE_FRAMES)).toBe(0);
    expect(challengeProgress(0)).toBe(1);
  });

  it('stays inside 0..1 whatever it is handed', () => {
    for (const frames of [-5, 0, 1, CHALLENGE_FRAMES, CHALLENGE_FRAMES + 40]) {
      const progress = challengeProgress(frames);
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThanOrEqual(1);
    }
    expect(challengeProgress(10, 0)).toBe(1);
  });
});

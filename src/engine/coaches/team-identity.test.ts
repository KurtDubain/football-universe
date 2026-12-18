import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import type { CoachBase, CoachState } from '../../types/coach';
import type { TeamBase } from '../../types/team';
import { SeededRNG } from '../match/rng';
import { hireNewCoach } from './coach-hiring';
import { IDENTITY_MARGIN, coachStylesByFit, coachTeamFit, deriveTeamIdentity, describeCoachFit, styleFitForIdentity } from './team-identity';

function team(attack: number, midfield: number, defense: number): TeamBase {
  return {
    id: 't1', name: '测试队', shortName: '测试', color: '#000', tier: 'mid',
    overall: Math.round((attack + midfield + defense) / 3),
    attack, midfield, defense, stability: 70, depth: 70, reputation: 70,
    initialLeagueLevel: 1, expectation: 3, region: '测试',
  };
}

function coach(id: string, style: CoachBase['style'], rating = 70): CoachBase {
  return {
    id, name: id, rating, style,
    attackBuff: 5, defenseBuff: 5, moraleBuff: 5, leagueBuff: 5, cupBuff: 5,
    pressureResistance: 60, riskBias: 0, stabilityBuff: 2, age: 45,
  };
}

function unemployed(id: string): CoachState {
  return { id, currentTeamId: null, isUnemployed: true, unemployedSince: 1 };
}

describe('deriveTeamIdentity', () => {
  it('calls a club balanced until its strongest line leads by the margin', () => {
    expect(deriveTeamIdentity(team(70, 70, 70))).toBe('balanced');
    expect(deriveTeamIdentity(team(72, 70, 70))).toBe('balanced');
    expect(deriveTeamIdentity(team(70, 70, 70 + IDENTITY_MARGIN - 1))).toBe('balanced');
    expect(deriveTeamIdentity(team(70, 70, 70 + IDENTITY_MARGIN))).toBe('defense');
  });

  it('names the strongest line once the margin is cleared', () => {
    expect(deriveTeamIdentity(team(80, 70, 68))).toBe('attack');
    expect(deriveTeamIdentity(team(68, 80, 70))).toBe('midfield');
    expect(deriveTeamIdentity(team(66, 70, 79))).toBe('defense');
  });

  it('prefers midfield when attack and midfield tie at the top', () => {
    expect(deriveTeamIdentity(team(80, 80, 70))).toBe('midfield');
  });
});

describe('coachTeamFit', () => {
  const attackLean = team(80, 70, 68);
  const midfieldLean = team(68, 80, 70);
  const defenseLean = team(66, 70, 79);
  const balanced = team(72, 71, 70);

  it('rewards a style that serves the club’s lean', () => {
    expect(coachTeamFit(attackLean, coach('a', 'attacking'))).toBe(2);
    expect(coachTeamFit(midfieldLean, coach('p', 'possession'))).toBe(2);
    expect(coachTeamFit(defenseLean, coach('d', 'defensive'))).toBe(2);
  });

  it('punishes a style that points the other way', () => {
    expect(coachTeamFit(attackLean, coach('d', 'defensive'))).toBe(-2);
    expect(coachTeamFit(midfieldLean, coach('a', 'attacking'))).toBe(-2);
    expect(coachTeamFit(defenseLean, coach('p', 'possession'))).toBe(-2);
  });

  it('gives a counter coach a partial fit at either end and none in midfield', () => {
    expect(coachTeamFit(attackLean, coach('c', 'counter'))).toBe(1);
    expect(coachTeamFit(defenseLean, coach('c', 'counter'))).toBe(1);
    expect(coachTeamFit(midfieldLean, coach('c', 'counter'))).toBe(-2);
  });

  it('never moves a balanced coach or a balanced club', () => {
    for (const club of [attackLean, midfieldLean, defenseLean, balanced]) {
      expect(coachTeamFit(club, coach('b', 'balanced'))).toBe(0);
    }
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as const) {
      expect(coachTeamFit(balanced, coach(style, style))).toBe(0);
    }
    expect(coachTeamFit(attackLean, null)).toBe(0);
  });
});

describe('coachStylesByFit / describeCoachFit / styleFitForIdentity', () => {
  it('lists only the styles that move a leaning club, best fit first', () => {
    expect(coachStylesByFit('attack')).toEqual([
      { style: 'attacking', fit: 2 },
      { style: 'counter', fit: 1 },
      { style: 'possession', fit: -2 },
      { style: 'defensive', fit: -2 },
    ]);
    expect(coachStylesByFit('midfield')).toEqual([
      { style: 'possession', fit: 2 },
      { style: 'attacking', fit: -2 },
      { style: 'defensive', fit: -2 },
      { style: 'counter', fit: -2 },
    ]);
  });

  it('returns nothing for a balanced club, where no style is a match or a mismatch', () => {
    expect(coachStylesByFit('balanced')).toEqual([]);
  });

  it('describes each fit step with the engine edge rather than a hard-coded number', () => {
    expect(describeCoachFit(2)).toEqual({ label: '风格契合', effect: '攻防各 +2' });
    expect(describeCoachFit(1)).toEqual({ label: '部分契合', effect: '攻防各 +1' });
    expect(describeCoachFit(0)).toEqual({ label: '无加成', effect: '攻防不变' });
    expect(describeCoachFit(-2)).toEqual({ label: '风格错位', effect: '攻防各 -2' });
  });

  it('keeps styleFitForIdentity and coachTeamFit in step', () => {
    const club = team(80, 70, 68);
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as const) {
      expect(coachTeamFit(club, coach('c', style))).toBe(styleFitForIdentity('attack', style));
    }
  });
});

describe('hireNewCoach — style fit in the score', () => {
  const attackLean = team(80, 70, 68);

  function pick(styles: [CoachBase['style'], CoachBase['style']], seed: number, rating = 70) {
    const candidates = [
      { base: coach('first', styles[0], rating), state: unemployed('first') },
      { base: coach('second', styles[1], rating), state: unemployed('second') },
    ];
    return hireNewCoach(attackLean, candidates, 5, new SeededRNG(seed)).coachId;
  }

  it('takes the coach whose style fits when ratings are level', () => {
    // +2 against -2 is a 12-point swing at weight 3, wider than the widest
    // possible ±5 noise difference, so the fitting coach wins every time.
    for (let seed = 1; seed <= 200; seed += 1) {
      expect(pick(['attacking', 'defensive'], seed)).toBe('first');
      expect(pick(['defensive', 'attacking'], seed)).toBe('second');
    }
  });

  it('leaves a balanced club to the rating fit and the noise', () => {
    const balancedClub = team(72, 71, 70);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed += 1) {
      const candidates = [
        { base: coach('first', 'attacking'), state: unemployed('first') },
        { base: coach('second', 'defensive'), state: unemployed('second') },
      ];
      seen.add(hireNewCoach(balancedClub, candidates, 5, new SeededRNG(seed)).coachId);
    }
    expect(seen.size).toBe(2);
  });

  it('reproduces the pre-v4.93.0 pick when the weight is switched off', () => {
    const balance = BALANCE as unknown as Record<string, unknown>;
    const original = balance.COACH_STYLE_FIT_HIRING_WEIGHT;
    balance.COACH_STYLE_FIT_HIRING_WEIGHT = 0;
    try {
      // With no style term the two level-rated candidates are separated by the
      // ±5 noise alone, so the same seed flips between them.
      const picks = new Set<string>();
      for (let seed = 1; seed <= 200; seed += 1) {
        picks.add(pick(['attacking', 'defensive'], seed));
      }
      expect(picks.size).toBe(2);
    } finally {
      balance.COACH_STYLE_FIT_HIRING_WEIGHT = original;
    }
  });
});

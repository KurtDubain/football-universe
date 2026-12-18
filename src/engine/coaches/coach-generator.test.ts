import { describe, it, expect } from 'vitest';
import {
  generateFreshCoach,
  deriveCoachBuffsFromStyle,
  formatCandidateCoachId,
  formatFreshCoachId,
} from './coach-generator';
import type { CoachStyle } from '../../types/coach';
import { BALANCE } from '../../config/balance';
import { SeededRNG } from '../match/rng';

// ── 1. id formatting ─────────────────────────────────────

describe('formatCandidateCoachId', () => {
  it('prefixes uuid with c-from-player-', () => {
    expect(formatCandidateCoachId('p-42')).toBe('c-from-player-p-42');
    expect(formatCandidateCoachId('p-9999')).toBe('c-from-player-p-9999');
  });
});

describe('formatFreshCoachId', () => {
  it('prefixes counter with c-fresh-', () => {
    expect(formatFreshCoachId(0)).toBe('c-fresh-0');
    expect(formatFreshCoachId(123)).toBe('c-fresh-123');
  });
});

// ── 2. generateFreshCoach basic shape ─────────────────────

describe('generateFreshCoach — basic shape', () => {
  it('age in [35, 50]', () => {
    for (let s = 0; s < 50; s++) {
      const { coach } = generateFreshCoach(s, new SeededRNG(s + 1));
      expect(coach.age).toBeGreaterThanOrEqual(35);
      expect(coach.age).toBeLessThanOrEqual(50);
    }
  });

  it('rating in [50, 75]', () => {
    for (let s = 0; s < 50; s++) {
      const { coach } = generateFreshCoach(s, new SeededRNG(s + 100));
      expect(coach.rating).toBeGreaterThanOrEqual(50);
      expect(coach.rating).toBeLessThanOrEqual(75);
    }
  });

  it('uses one of the 5 styles', () => {
    const validStyles: CoachStyle[] = ['attacking', 'defensive', 'balanced', 'possession', 'counter'];
    for (let s = 0; s < 50; s++) {
      const { coach } = generateFreshCoach(s, new SeededRNG(s + 200));
      expect(validStyles).toContain(coach.style);
    }
  });

  it('id matches counter via formatFreshCoachId', () => {
    for (const c of [0, 1, 7, 99]) {
      const { coach } = generateFreshCoach(c, new SeededRNG(42));
      expect(coach.id).toBe(formatFreshCoachId(c));
    }
  });

  it('bumps the counter exactly by 1', () => {
    const { nextCounter } = generateFreshCoach(5, new SeededRNG(1));
    expect(nextCounter).toBe(6);
  });

  it('name has the surname-firstname pattern with middle dot', () => {
    const { coach } = generateFreshCoach(0, new SeededRNG(99));
    expect(coach.name).toContain('·');
    // Length sanity — short flavor names trip 4-8 chars typically
    expect(coach.name.length).toBeGreaterThan(2);
    expect(coach.name.length).toBeLessThan(20);
  });

  it('produces different but coherent coaches across seeds', () => {
    const a = generateFreshCoach(0, new SeededRNG(1));
    const b = generateFreshCoach(0, new SeededRNG(2));
    // Different seed → almost certainly different name OR style OR rating
    const sameAll =
      a.coach.name === b.coach.name &&
      a.coach.style === b.coach.style &&
      a.coach.rating === b.coach.rating &&
      a.coach.age === b.coach.age;
    expect(sameAll).toBe(false);
  });

  it('determinism: same seed + counter → same coach', () => {
    const a = generateFreshCoach(7, new SeededRNG(42));
    const b = generateFreshCoach(7, new SeededRNG(42));
    expect(a.coach).toEqual(b.coach);
  });
});

// ── 3. style-specific buff distribution ──────────────────

describe('deriveCoachBuffsFromStyle — style profiles', () => {
  it('attacking: attackBuff > defenseBuff (positive offense bias)', () => {
    let totalAttack = 0;
    let totalDefense = 0;
    const N = 80;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle('attacking', new SeededRNG(s));
      totalAttack += buffs.attackBuff;
      totalDefense += buffs.defenseBuff;
    }
    expect(totalAttack / N).toBeGreaterThan(8);
    expect(totalDefense / N).toBeLessThan(0); // negative on average
  });

  it('defensive: defenseBuff > attackBuff', () => {
    let totalAttack = 0;
    let totalDefense = 0;
    const N = 80;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle('defensive', new SeededRNG(s + 1000));
      totalAttack += buffs.attackBuff;
      totalDefense += buffs.defenseBuff;
    }
    expect(totalDefense / N).toBeGreaterThan(7);
    // The seeded defensive coaches sit at a median attack buff of 0, so the
    // generated ones are centred on zero rather than pushed negative.
    expect(totalAttack / N).toBeLessThan(1);
    expect(totalDefense / N).toBeGreaterThan(totalAttack / N);
  });

  it('balanced: both attackBuff and defenseBuff sit on the seeded median', () => {
    let totalAttack = 0;
    let totalDefense = 0;
    const N = 80;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle('balanced', new SeededRNG(s + 2000));
      totalAttack += buffs.attackBuff;
      totalDefense += buffs.defenseBuff;
    }
    const avgAtk = totalAttack / N;
    const avgDef = totalDefense / N;
    expect(avgAtk).toBeGreaterThan(4);
    expect(avgAtk).toBeLessThan(8);
    expect(avgDef).toBeGreaterThan(4);
    expect(avgDef).toBeLessThan(8);
  });

  it('matches the seeded roster on attack, defence and morale', () => {
    // Seeded roster (src/edition/coach-mechanics.json, 36 coaches): attack
    // mean 6.4, defence mean 4.9, morale median 6 with a 2~10 range. The old
    // generator averaged 2.1 / 1.5 and capped morale at 6.
    const N = 500;
    const styles: CoachStyle[] = ['attacking', 'defensive', 'balanced', 'possession', 'counter'];
    let attack = 0;
    let defense = 0;
    let morale = 0;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle(styles[s % styles.length], new SeededRNG(s + 9000));
      attack += buffs.attackBuff;
      defense += buffs.defenseBuff;
      morale += buffs.moraleBuff;
      expect(buffs.moraleBuff).toBeGreaterThanOrEqual(2);
      expect(buffs.moraleBuff).toBeLessThanOrEqual(10);
    }
    expect(attack / N).toBeGreaterThan(5.5);
    expect(attack / N).toBeLessThan(7.5);
    expect(defense / N).toBeGreaterThan(4);
    expect(defense / N).toBeLessThan(6);
    expect(morale / N).toBeGreaterThan(5);
    expect(morale / N).toBeLessThan(7);
  });

  it('every style gets a league fit, and possession leads on it', () => {
    const N = 80;
    const means: Record<string, number> = {};
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
      let total = 0;
      for (let s = 0; s < N; s++) {
        const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 3000));
        expect(buffs.leagueBuff).toBeGreaterThanOrEqual(2);
        expect(buffs.leagueBuff).toBeLessThanOrEqual(10);
        total += buffs.leagueBuff;
      }
      means[style] = total / N;
    }
    const others = ['attacking', 'defensive', 'balanced', 'counter'].map(s => means[s]);
    expect(means.possession).toBeGreaterThan(Math.max(...others));
  });

  it('every style gets a cup fit, and counter leads on it', () => {
    const N = 80;
    const means: Record<string, number> = {};
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
      let total = 0;
      for (let s = 0; s < N; s++) {
        const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 4000));
        expect(buffs.cupBuff).toBeGreaterThanOrEqual(2);
        expect(buffs.cupBuff).toBeLessThanOrEqual(10);
        total += buffs.cupBuff;
      }
      means[style] = total / N;
    }
    const others = ['attacking', 'defensive', 'balanced', 'possession'].map(s => means[s]);
    expect(means.counter).toBeGreaterThan(Math.max(...others));
  });

  it('matches the seeded roster instead of decaying to zero', () => {
    // The seeded coaches sit at a median of 5 for both fits; a freshly rolled
    // coach used to land at 0 for three of the five styles.
    const N = 400;
    const league: number[] = [];
    const cup: number[] = [];
    for (let s = 0; s < N; s++) {
      const style = (['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[])[s % 5];
      const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 7000));
      league.push(buffs.leagueBuff);
      cup.push(buffs.cupBuff);
    }
    const average = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
    expect(average(league)).toBeGreaterThan(4.5);
    expect(average(league)).toBeLessThan(6);
    expect(average(cup)).toBeGreaterThan(4);
    expect(average(cup)).toBeLessThan(5.5);
  });

  it('pressureResistance always in [40, 75]', () => {
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
      for (let s = 0; s < 30; s++) {
        const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 5000));
        expect(buffs.pressureResistance).toBeGreaterThanOrEqual(40);
        expect(buffs.pressureResistance).toBeLessThanOrEqual(75);
      }
    }
  });
});

// ── 4. Determinism ────────────────────────────────────────

describe('deriveCoachBuffsFromStyle — determinism', () => {
  it('same seed → same buffs', () => {
    const a = deriveCoachBuffsFromStyle('attacking', new SeededRNG(2024));
    const b = deriveCoachBuffsFromStyle('attacking', new SeededRNG(2024));
    expect(a).toEqual(b);
  });
});

// ── 5. Legacy fidelity ────────────────────────────────────

/** The v4.91.0 generator, verbatim — the ablation baseline has to match it. */
function legacyBuffs(style: CoachStyle, rng: SeededRNG) {
  let attackBuff = 0;
  let defenseBuff = 0;
  const moraleBuff = rng.nextInt(2, 6);
  let leagueBuff = 0;
  let cupBuff = 0;
  const pressureResistance = rng.nextInt(40, 75);
  let riskBias = 0;
  const stabilityBuff = rng.nextInt(0, 5);
  switch (style) {
    case 'attacking':
      attackBuff = rng.nextInt(3, 6);
      defenseBuff = rng.nextInt(-2, 0);
      riskBias = rng.nextInt(2, 6);
      break;
    case 'defensive':
      defenseBuff = rng.nextInt(3, 6);
      attackBuff = rng.nextInt(-2, 0);
      riskBias = rng.nextInt(-6, -2);
      break;
    case 'balanced':
      attackBuff = rng.nextInt(1, 3);
      defenseBuff = rng.nextInt(1, 3);
      riskBias = rng.nextInt(-1, 1);
      break;
    case 'possession':
      attackBuff = rng.nextInt(1, 3);
      defenseBuff = rng.nextInt(0, 2);
      leagueBuff = rng.nextInt(1, 2);
      riskBias = rng.nextInt(0, 2);
      break;
    case 'counter':
      attackBuff = rng.nextInt(2, 4);
      defenseBuff = rng.nextInt(0, 2);
      cupBuff = rng.nextInt(1, 2);
      riskBias = rng.nextInt(1, 3);
      break;
  }
  return {
    attackBuff,
    defenseBuff,
    moraleBuff,
    leagueBuff,
    cupBuff,
    pressureResistance,
    riskBias,
    stabilityBuff,
  };
}

/**
 * The v4.92.0 generator, verbatim: today's competition ranges on top of the
 * old attack / defence / morale ranges. This is the ablation baseline for the
 * v4.93.0 range alignment.
 */
function v492Buffs(style: CoachStyle, rng: SeededRNG) {
  let attackBuff = 0;
  let defenseBuff = 0;
  const moraleBuff = rng.nextInt(2, 6);
  let leagueBonus = 0;
  let cupBonus = 0;
  const pressureResistance = rng.nextInt(40, 75);
  let riskBias = 0;
  const stabilityBuff = rng.nextInt(0, 5);
  switch (style) {
    case 'attacking':
      attackBuff = rng.nextInt(3, 6);
      defenseBuff = rng.nextInt(-2, 0);
      riskBias = rng.nextInt(2, 6);
      break;
    case 'defensive':
      defenseBuff = rng.nextInt(3, 6);
      attackBuff = rng.nextInt(-2, 0);
      riskBias = rng.nextInt(-6, -2);
      break;
    case 'balanced':
      attackBuff = rng.nextInt(1, 3);
      defenseBuff = rng.nextInt(1, 3);
      riskBias = rng.nextInt(-1, 1);
      break;
    case 'possession':
      attackBuff = rng.nextInt(1, 3);
      defenseBuff = rng.nextInt(0, 2);
      leagueBonus = rng.nextInt(1, 2);
      riskBias = rng.nextInt(0, 2);
      break;
    case 'counter':
      attackBuff = rng.nextInt(2, 4);
      defenseBuff = rng.nextInt(0, 2);
      cupBonus = rng.nextInt(1, 2);
      riskBias = rng.nextInt(1, 3);
      break;
  }
  return {
    attackBuff,
    defenseBuff,
    moraleBuff,
    leagueBuff: leagueBonus + rng.nextInt(2, 8),
    cupBuff: cupBonus + rng.nextInt(2, 7),
    pressureResistance,
    riskBias,
    stabilityBuff,
  };
}

describe('deriveCoachBuffsFromStyle — legacy ranges', () => {
  const balance = BALANCE as unknown as Record<string, unknown>;
  const STYLES: CoachStyle[] = ['attacking', 'defensive', 'balanced', 'possession', 'counter'];

  /** The v4.92.0 attack / defence ranges, verbatim. */
  const LEGACY_STYLE_RANGES = {
    attacking: { attack: [3, 6], defense: [-2, 0] },
    defensive: { attack: [-2, 0], defense: [3, 6] },
    balanced: { attack: [1, 3], defense: [1, 3] },
    possession: { attack: [1, 3], defense: [0, 2] },
    counter: { attack: [2, 4], defense: [0, 2] },
  };

  function withRanges(overrides: Record<string, unknown>, run: () => void) {
    const saved: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(overrides)) {
      saved[key] = balance[key];
      balance[key] = value;
    }
    try {
      run();
    } finally {
      for (const [key, value] of Object.entries(saved)) balance[key] = value;
    }
  }

  it('reproduces v4.91.0 buffs and RNG stream when every range is switched back', () => {
    withRanges({
      COACH_LEAGUE_BUFF_RANGE: [0, 0],
      COACH_CUP_BUFF_RANGE: [0, 0],
      COACH_STYLE_BUFF_RANGES: LEGACY_STYLE_RANGES,
      COACH_MORALE_BUFF_RANGE: [2, 6],
    }, () => {
      for (const style of STYLES) {
        const nextRng = new SeededRNG(4242);
        const legacyRng = new SeededRNG(4242);
        expect(deriveCoachBuffsFromStyle(style, nextRng)).toEqual(legacyBuffs(style, legacyRng));
        // Same number of random draws consumed, so a whole simulated world
        // stays byte-identical when the ranges are switched back.
        expect(nextRng.getState()).toBe(legacyRng.getState());
      }
    });
  });

  it('reproduces v4.92.0 buffs and RNG stream when only style and morale are switched back', () => {
    withRanges({
      COACH_STYLE_BUFF_RANGES: LEGACY_STYLE_RANGES,
      COACH_MORALE_BUFF_RANGE: [2, 6],
    }, () => {
      for (const style of STYLES) {
        const nextRng = new SeededRNG(4242);
        const previousRng = new SeededRNG(4242);
        expect(deriveCoachBuffsFromStyle(style, nextRng)).toEqual(v492Buffs(style, previousRng));
        expect(nextRng.getState()).toBe(previousRng.getState());
      }
    });
  });
});

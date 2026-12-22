import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import type { PlayerTag } from '../../types/player';
import { renewChanceWithTags, trophyExitChanceWithTags } from './coach-tags';
import { describeCoachTagEffects } from './coach-tag-effects';

type MutableBalance = Record<string, unknown>;
const balance = BALANCE as unknown as MutableBalance;
const ORIGINAL_WEIGHT = BALANCE.COACH_TAG_EFFECT_WEIGHT;

afterEach(() => {
  balance.COACH_TAG_EFFECT_WEIGHT = ORIGINAL_WEIGHT;
});

const ALL_TAGS: PlayerTag[] = [
  'loyal', 'ambitious', 'iron', 'glass', 'clutch', 'late_bloomer', 'wanderer',
  'hothead', 'gentleman', 'solo', 'leader', 'early_peak', 'mercenary',
];

describe('describeCoachTagEffects', () => {
  it('reports nothing for a coach without inherited tags', () => {
    expect(describeCoachTagEffects(null)).toEqual({ tags: [], disabled: false });
    expect(describeCoachTagEffects({})).toEqual({ tags: [], disabled: false });
  });

  it('reads the direction off the engine instead of restating it', () => {
    const loyal = describeCoachTagEffects({ tags: ['loyal'] }).tags[0];
    expect(loyal.renewPoints).toBeGreaterThan(0);
    expect(loyal.trophyExitPoints).toBeLessThan(0);
    expect(loyal.retirementYears).toBe(0);
    expect(loyal.lines.join(' ')).toContain('续约');
    expect(loyal.lines.join(' ')).toContain('夺冠后离任');

    const mercenary = describeCoachTagEffects({ tags: ['mercenary'] }).tags[0];
    expect(mercenary.renewPoints).toBeLessThan(0);

    const earlyPeak = describeCoachTagEffects({ tags: ['early_peak'] }).tags[0];
    expect(earlyPeak.retirementYears).toBeGreaterThan(0);
    const lateBloomer = describeCoachTagEffects({ tags: ['late_bloomer'] }).tags[0];
    expect(lateBloomer.retirementYears).toBeLessThan(0);
  });

  it('marks an inherited tag that moves no decision as inert', () => {
    for (const tag of ['iron', 'glass', 'clutch', 'hothead', 'gentleman', 'solo'] as PlayerTag[]) {
      const effect = describeCoachTagEffects({ tags: [tag] }).tags[0];
      expect(effect.lines).toEqual([]);
      expect(effect.renewPoints).toBe(0);
      expect(effect.trophyExitPoints).toBe(0);
      expect(effect.retirementYears).toBe(0);
    }
  });

  it('derives the same shift from any probe baseline, so no clamp distorts the copy', () => {
    for (const tag of ALL_TAGS) {
      const probe = { tags: [tag] };
      const renewAtMid = renewChanceWithTags(0.5, probe) - 0.5;
      const renewAtHigh = renewChanceWithTags(0.7, probe) - 0.7;
      expect(renewAtHigh).toBeCloseTo(renewAtMid, 10);

      const exitAtBase = trophyExitChanceWithTags(0.08, probe) - 0.08;
      const exitAtHigh = trophyExitChanceWithTags(0.2, probe) - 0.2;
      expect(exitAtHigh).toBeCloseTo(exitAtBase, 10);
    }
  });

  it('reports every tag as inert when the ablation weight is zero', () => {
    balance.COACH_TAG_EFFECT_WEIGHT = 0;
    const effects = describeCoachTagEffects({ tags: ['loyal', 'mercenary', 'early_peak'] });
    expect(effects.disabled).toBe(true);
    expect(effects.tags).toHaveLength(3);
    for (const effect of effects.tags) {
      expect(effect.lines).toEqual([]);
      expect(effect.renewPoints).toBe(0);
      expect(effect.trophyExitPoints).toBe(0);
      expect(effect.retirementYears).toBe(0);
    }
  });
});

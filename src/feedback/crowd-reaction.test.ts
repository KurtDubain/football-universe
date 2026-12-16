import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '../types/match';
import {
  buildReactionLayer,
  crowdReactionForEvent,
  REACTION_KEYS,
  REACTION_LAYER_PEAKS,
  REACTION_PLAYBACK_GAIN,
  REACTION_SECONDS,
  type CrowdReactionKey,
} from './crowd-reaction';
import { bandpass } from './crowd-chant';
import { MATCH_SOUND_PROFILE_MIX, fillNoiseBuffer } from './match-soundscape';

const RATE = 16_000;
const SEED = 0x51f15e;
const HOME = 'home';

function event(type: MatchEvent['type'], teamId = HOME): MatchEvent {
  return { minute: 80, type, teamId, description: type };
}

function shootoutEvent(type: MatchEvent['type'], outcome: 'saved' | 'woodwork' | 'off_target'): MatchEvent {
  return {
    ...event(type),
    shootout: { kickNumber: 3, round: 1, teamKickNumber: 2, suddenDeath: false, outcome },
  };
}

function layer(key: CrowdReactionKey, seed = SEED): Float32Array {
  const data = new Float32Array(Math.floor(RATE * REACTION_SECONDS[key]));
  buildReactionLayer(key, data, RATE, seed);
  return data;
}

function peakOf(data: Float32Array): number {
  let peak = 0;
  for (let index = 0; index < data.length; index += 1) {
    peak = Math.max(peak, Math.abs(data[index]));
  }
  return peak;
}

function rmsOf(data: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < data.length; index += 1) sum += data[index] * data[index];
  return Math.sqrt(sum / Math.max(1, data.length));
}

/** Crossings per second: a rough brightness that needs no FFT. */
function crossingsPerSecond(data: Float32Array): number {
  let crossings = 0;
  for (let index = 1; index < data.length; index += 1) {
    if ((data[index - 1] < 0) !== (data[index] < 0)) crossings += 1;
  }
  return crossings / (data.length / RATE);
}

function edgeLevel(data: Float32Array, fromEnd: boolean): number {
  const slice = fromEnd ? data.slice(-200) : data.slice(0, 200);
  return peakOf(slice);
}

describe('crowd reaction semantics', () => {
  it('leaves goals and set pieces to the sounds they already have', () => {
    expect(crowdReactionForEvent(event('goal'), HOME, false)).toBeNull();
    expect(crowdReactionForEvent(event('own_goal', 'away'), HOME, false)).toBeNull();
    expect(crowdReactionForEvent(event('penalty_goal'), HOME, false)).toBeNull();
    expect(crowdReactionForEvent(event('corner'), HOME, false)).toBeNull();
    expect(crowdReactionForEvent(event('free_kick'), HOME, false)).toBeNull();
  });

  it('groans at a missed chance, louder the closer it came', () => {
    const plain = crowdReactionForEvent(event('miss'), HOME, false);
    const woodwork = crowdReactionForEvent(shootoutEvent('penalty_miss', 'woodwork'), HOME, false);
    const wide = crowdReactionForEvent(shootoutEvent('penalty_miss', 'off_target'), HOME, false);

    expect(plain).toEqual({ key: 'groan', level: 0.58, side: 'home' });
    expect(woodwork?.key).toBe('groan');
    expect(woodwork!.level).toBeGreaterThan(wide!.level);
    expect(wide!.level).toBeGreaterThan(plain!.level);
  });

  it('answers the same save differently at each end', () => {
    // A home keeper stopping a visitor's shot is applauded by the home end.
    const homeStop = crowdReactionForEvent(event('gk_save', HOME), HOME, false);
    // The same save at the other end is a home chance dying.
    const awayStop = crowdReactionForEvent(event('gk_save', 'away'), HOME, false);

    expect(homeStop).toEqual({ key: 'applause', level: expect.closeTo(0.6624, 4), side: 'home' });
    expect(awayStop).toEqual({ key: 'groan', level: 0.72, side: 'home' });
  });

  it('treats a denied goal as a bigger moment than a routine save', () => {
    const routine = crowdReactionForEvent(event('save', 'away'), HOME, false);
    const denied = crowdReactionForEvent(event('gk_save', 'away'), HOME, false);
    const blocked = crowdReactionForEvent(event('df_block', 'away'), HOME, false);

    expect(denied!.level).toBeGreaterThan(blocked!.level);
    expect(blocked!.level).toBeGreaterThan(routine!.level);
  });

  it('boos a card on its own player and approves of one on the visitor', () => {
    expect(crowdReactionForEvent(event('yellow_card', HOME), HOME, false))
      .toEqual({ key: 'boo', level: 0.52, side: 'home' });
    expect(crowdReactionForEvent(event('yellow_card', 'away'), HOME, false))
      .toEqual({ key: 'applause', level: 0.42, side: 'home' });
    expect(crowdReactionForEvent(event('red_card', HOME), HOME, false))
      .toEqual({ key: 'boo', level: 0.96, side: 'home' });
    expect(crowdReactionForEvent(event('red_card', 'away'), HOME, false))
      .toEqual({ key: 'applause', level: 0.8, side: 'home' });
  });

  it('claps a player off from his own end', () => {
    expect(crowdReactionForEvent(event('substitution', HOME), HOME, false))
      .toEqual({ key: 'applause', level: 0.66, side: 'home' });
    const away = crowdReactionForEvent(event('substitution', 'away'), HOME, false);
    expect(away?.side).toBe('away');
    expect(away!.level).toBeLessThan(0.66);
  });

  it('never picks an end at a neutral venue', () => {
    for (const type of ['miss', 'save', 'gk_save', 'df_block', 'yellow_card', 'red_card', 'substitution'] as const) {
      const reaction = crowdReactionForEvent(event(type, 'away'), HOME, true);
      expect(reaction, type).not.toBeNull();
      expect(reaction!.side, type).toBe('both');
      expect(reaction!.level, type).toBeLessThanOrEqual(1);
      expect(reaction!.level, type).toBeGreaterThan(0);
    }
  });

  it('keeps every reaction inside a usable level range', () => {
    const events: MatchEvent[] = [
      event('miss', HOME), event('miss', 'away'),
      event('save', HOME), event('gk_save', 'away'), event('df_block', HOME),
      event('yellow_card', HOME), event('red_card', HOME), event('red_card', 'away'),
      event('substitution', HOME), event('substitution', 'away'),
      shootoutEvent('penalty_miss', 'woodwork'),
    ];
    for (const candidate of events) {
      for (const neutral of [false, true]) {
        const reaction = crowdReactionForEvent(candidate, HOME, neutral);
        expect(reaction).not.toBeNull();
        expect(reaction!.level).toBeGreaterThan(0);
        expect(reaction!.level).toBeLessThanOrEqual(1);
        expect(REACTION_KEYS).toContain(reaction!.key);
      }
    }
  });

  it('makes a red card on your own player the loudest thing that is not a goal', () => {
    const levels = [
      event('miss', HOME), event('gk_save', 'away'), event('df_block', 'away'),
      event('yellow_card', HOME), event('substitution', HOME),
      shootoutEvent('penalty_miss', 'woodwork'),
    ].map(candidate => crowdReactionForEvent(candidate, HOME, false)!.level);

    expect(crowdReactionForEvent(event('red_card', HOME), HOME, false)!.level)
      .toBeGreaterThanOrEqual(Math.max(...levels));
  });

  it('gives the away end a smaller share of the ground than the home end', () => {
    const home = crowdReactionForEvent(event('miss', HOME), HOME, false)!;
    const away = crowdReactionForEvent(event('miss', 'away'), HOME, false)!;
    expect(away.level).toBeLessThan(home.level);
    expect(away.level).toBeGreaterThan(home.level * 0.4);
  });
});

describe('crowd reaction synthesis', () => {
  it('lands every reaction on the peak it declares', () => {
    for (const key of REACTION_KEYS) {
      expect(peakOf(layer(key))).toBeCloseTo(REACTION_LAYER_PEAKS[key], 5);
    }
  });

  it('makes three sounds that are not one sound', () => {
    const boo = crossingsPerSecond(layer('boo'));
    const groan = crossingsPerSecond(layer('groan'));
    const applause = crossingsPerSecond(layer('applause'));

    // A boo is the dullest thing in a ground and a clap the brightest.
    expect(boo).toBeLessThan(groan);
    expect(groan).toBeLessThan(applause / 4);
  });

  it('lets a groan die away while a boo holds', () => {
    const ratio = (key: CrowdReactionKey) => {
      const data = layer(key);
      const third = Math.floor(data.length / 3);
      return rmsOf(data.slice(data.length - third)) / rmsOf(data.slice(0, third));
    };

    // A boo is a grievance and it is held; a groan is an "ohhh" and it falls.
    expect(ratio('groan')).toBeLessThan(ratio('boo'));
    expect(ratio('boo')).toBeGreaterThan(0.7);
    expect(ratio('groan')).toBeLessThan(0.6);
  });

  it('never starts or ends on a click', () => {
    for (const key of REACTION_KEYS) {
      const data = layer(key);
      expect(edgeLevel(data, false), `${key} head`).toBeLessThan(0.05);
      expect(edgeLevel(data, true), `${key} tail`).toBeLessThan(0.05);
    }
  });

  it('has body rather than one loud sample', () => {
    for (const key of REACTION_KEYS) {
      const data = layer(key);
      const peak = REACTION_LAYER_PEAKS[key];
      let sounding = 0;
      for (let index = 0; index < data.length; index += 1) {
        if (Math.abs(data[index]) >= peak * 0.2) sounding += 1;
      }
      expect(sounding, key).toBeGreaterThan(data.length * 0.01);
    }
  });

  it('builds the same reaction for the same fixture and a different one otherwise', () => {
    for (const key of REACTION_KEYS) {
      const first = layer(key);
      const same = layer(key);
      const other = layer(key, SEED ^ 0x0bad);
      expect(rmsOf(first)).toBeCloseTo(rmsOf(same), 10);
      let identical = true;
      for (let index = 0; index < first.length; index += 1) {
        if (first[index] !== same[index]) { identical = false; break; }
      }
      expect(identical, key).toBe(true);
      expect(rmsOf(other)).not.toBeCloseTo(rmsOf(first), 4);
    }
  });

  it('sits under the goal roar and above the swell it replaced', () => {
    // Both comparisons are against what actually played: the event noise,
    // through the bandpass each cue used, at the volume each cue used.
    const filtered = (frequency: number): number => {
      const noise = new Float32Array(Math.floor(RATE * 1.8));
      fillNoiseBuffer(noise, RATE, SEED);
      bandpass(noise, RATE, frequency, 0.65);
      return peakOf(noise);
    };
    const goalRoar = filtered(1040) * 0.205;
    const oldSwell = filtered(680) * 0.064;

    const fullBoo = REACTION_LAYER_PEAKS.boo * REACTION_PLAYBACK_GAIN;
    const missGroan = REACTION_LAYER_PEAKS.groan * REACTION_PLAYBACK_GAIN * 0.58;

    expect(fullBoo).toBeLessThan(goalRoar);
    expect(missGroan).toBeGreaterThan(oldSwell);
    // And the whole thing still fits on a bus at the loudest profile.
    expect(fullBoo * MATCH_SOUND_PROFILE_MIX.stadium.reaction * MATCH_SOUND_PROFILE_MIX.stadium.master)
      .toBeLessThan(1);
  });
});

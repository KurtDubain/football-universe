// What the stand does when nothing goes in.
//
// A goal already had a roar. Everything else — a miss, a save, a card, a
// change — answered with the same filtered hiss, so a yellow card against
// your own centre-half and a routine save down the other end were one sound.
// They are not one sound. One is booed, one is applauded, and a shot into
// row Z is groaned at; which end it comes from tells you whose moment it was.
//
// Nothing here is a sample. Each reaction is synthesised from the same seeded
// noise the rest of the soundscape uses, so it costs no bytes, downloads
// nothing, and consumes no simulation randomness. The envelopes are baked
// into the buffers, so a reaction plays as one source and one gain and
// leaves nothing behind when it ends.

import type { MatchEvent } from '../types/match';
import { eventAttacksForHome } from '../engine/match/event-taxonomy';
import { bandpass, lowpass, normalizePeak, seededChantNoise } from './crowd-chant';

export type CrowdReactionKey = 'boo' | 'groan' | 'applause';
export type CrowdReactionSide = 'home' | 'away' | 'both';

export interface CrowdReaction {
  key: CrowdReactionKey;
  /** How much of the stand is in it, 0..1. */
  level: number;
  /** Which end it comes from. */
  side: CrowdReactionSide;
}

export const REACTION_KEYS: readonly CrowdReactionKey[] = ['boo', 'groan', 'applause'];

/** How long each reaction takes to say its piece. */
export const REACTION_SECONDS: Readonly<Record<CrowdReactionKey, number>> = {
  boo: 1.7,
  groan: 1.25,
  applause: 1.6,
};

/**
 * Where each reaction is allowed to peak.
 *
 * These are a decision, not an accident of the synthesis: the filters below
 * land wherever the maths puts them, so the level is declared here and
 * normalised onto, exactly as the chant layers are.
 */
export const REACTION_LAYER_PEAKS: Readonly<Record<CrowdReactionKey, number>> = {
  boo: 0.5,
  groan: 0.44,
  applause: 0.42,
};

/**
 * Bus level for a reaction at full strength.
 *
 * Measured against the goal roar, which puts 0.065 on the same bus: a boo at
 * full strength lands at 0.05 and a groan at a routine miss at 0.026, so a
 * reaction is always audible over the stand bed and the chant and always
 * under a goal.
 */
export const REACTION_PLAYBACK_GAIN = 0.1;

/** The away end is a few thousand people; the home end is the ground. */
const AWAY_END_SHARE = 0.58;
/** A neutral venue is split down the middle, so neither end owns it. */
const NEUTRAL_SHARE = 0.82;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * What the stand does about an event that did not end in a goal.
 *
 * `null` means the crowd has nothing to add: a goal has its own roar, and a
 * corner or a free kick is anticipation rather than a reaction. Everything
 * else answers, and the answer depends on whose moment it was — the same
 * save is a groan at one end and applause at the other.
 */
export function crowdReactionForEvent(
  event: MatchEvent,
  homeTeamId: string,
  neutralVenue: boolean,
): CrowdReaction | null {
  const belongsToHome = event.teamId === homeTeamId;
  const share = neutralVenue ? NEUTRAL_SHARE : belongsToHome ? 1 : AWAY_END_SHARE;
  const side = (isHome: boolean): CrowdReactionSide =>
    neutralVenue ? 'both' : isHome ? 'home' : 'away';

  switch (event.type) {
    case 'miss':
    case 'penalty_miss': {
      // A chance is a chance: the end that had it groans, and the closer it
      // came the louder it is. Woodwork is the loudest thing that is not a goal.
      const woodwork = event.type === 'penalty_miss' && event.shootout?.outcome === 'woodwork';
      const base = 0.58 + (woodwork ? 0.22 : 0) + (event.shootout ? 0.16 : 0);
      return { key: 'groan', level: clamp01(base * share), side: side(belongsToHome) };
    }
    case 'save':
    case 'gk_save':
    case 'df_block': {
      // `save` is a routine stop; the other two are a goal being taken away,
      // which is a different thing to hear.
      const denial = event.type === 'save' ? 0.42 : event.type === 'df_block' ? 0.58 : 0.72;
      if (neutralVenue) {
        // A split crowd does not pick a side. It gasps at the stop.
        return { key: 'groan', level: clamp01(denial * NEUTRAL_SHARE), side: 'both' };
      }
      if (eventAttacksForHome(event, homeTeamId)) {
        // The home end's chance has just died.
        return { key: 'groan', level: denial, side: 'home' };
      }
      // The visitors' chance died, and the home end saw its own defence do it.
      return { key: 'applause', level: clamp01(denial * 0.92), side: 'home' };
    }
    case 'yellow_card':
    case 'red_card': {
      const red = event.type === 'red_card';
      if (neutralVenue) return { key: 'boo', level: red ? 0.6 : 0.34, side: 'both' };
      // The home end reacts to the decision either way: it boos a card on its
      // own player and approves of one on the visitor.
      return belongsToHome
        ? { key: 'boo', level: red ? 0.96 : 0.52, side: 'home' }
        : { key: 'applause', level: red ? 0.8 : 0.42, side: 'home' };
    }
    case 'substitution':
      // A player coming off is clapped off by his own end.
      return { key: 'applause', level: clamp01(0.66 * share), side: side(belongsToHome) };
    default:
      return null;
  }
}

/**
 * One voice in the crowd: a soft three-harmonic tone whose pitch moves.
 *
 * The pitch, the arrival time and the level are all per-voice, because a
 * stand is never one sound. `body` decides whether the voice holds its level
 * to the end (a boo) or dies away as it goes (a groan).
 */
function addVoice(
  data: Float32Array,
  rate: number,
  voice: {
    base: number;
    /** Pitch at the end, as a multiple of the start. */
    endRatio: number;
    /** Seconds before this voice is in. */
    join: number;
    level: number;
    body: number;
    phase: number;
  },
): void {
  const seconds = data.length / rate;
  const span = Math.max(0.01, seconds - voice.join);
  let angle = voice.phase;
  for (let index = Math.floor(voice.join * rate); index < data.length; index += 1) {
    const t = index / rate;
    const local = clamp01((t - voice.join) / span);
    angle += (2 * Math.PI * voice.base * (1 + (voice.endRatio - 1) * local)) / rate;
    const attack = clamp01((t - voice.join) / 0.14);
    const release = clamp01((seconds - t) / (seconds * 0.3));
    const envelope = attack * release * (1 - (1 - voice.body) * local);
    const tone = Math.sin(angle) + 0.45 * Math.sin(angle * 2) + 0.2 * Math.sin(angle * 3);
    data[index] += tone * envelope * voice.level;
  }
}

/** Air moving through the same mouths, so a voice is never a pure tone. */
function addBreath(data: Float32Array, rate: number, random: () => number, level: number): void {
  const seconds = data.length / rate;
  let smoothed = 0;
  for (let index = 0; index < data.length; index += 1) {
    smoothed = smoothed * 0.9 + (random() * 2 - 1) * 0.1;
    const t = index / rate;
    const envelope = clamp01(t / 0.16) * clamp01((seconds - t) / (seconds * 0.34));
    data[index] += smoothed * envelope * level;
  }
}

/**
 * A boo: low, held, and sagging rather than falling.
 *
 * It is the dullest of the three on purpose. A boo is a closed mouth, and
 * the lowpass is what closes it.
 */
export function fillBooTrack(data: Float32Array, rate: number, seed: number): void {
  const random = seededChantNoise(seed);
  for (let voice = 0; voice < 10; voice += 1) {
    addVoice(data, rate, {
      base: 148 + random() * 96,
      endRatio: 0.86 + random() * 0.08,
      join: random() * 0.16,
      level: 0.55 + random() * 0.45,
      body: 0.9,
      phase: random() * Math.PI * 2,
    });
  }
  addBreath(data, rate, random, 5);
  lowpass(data, rate, 520, 0.7);
}

/**
 * A groan: the "ohhh" of a chance gone.
 *
 * Higher than a boo, and it falls a fifth and dies away as it goes, which is
 * the whole difference between hearing a miss and hearing a grievance.
 */
export function fillGroanTrack(data: Float32Array, rate: number, seed: number): void {
  const random = seededChantNoise(seed);
  for (let voice = 0; voice < 12; voice += 1) {
    addVoice(data, rate, {
      base: 196 + random() * 134,
      endRatio: 0.56 + random() * 0.12,
      join: random() * 0.1,
      level: 0.5 + random() * 0.5,
      body: 0.3,
      phase: random() * Math.PI * 2,
    });
  }
  addBreath(data, rate, random, 4);
  lowpass(data, rate, 900, 0.7);
}

/** Clapping, scattered the way a crowd is never quite together. */
export function fillApplauseTrack(data: Float32Array, rate: number, seed: number): void {
  const random = seededChantNoise(seed);
  const seconds = data.length / rate;
  const clapLength = Math.floor(rate * 0.06);
  for (let clapper = 0; clapper < 44; clapper += 1) {
    const perSecond = 3.4 + random() * 2.2;
    const level = 0.55 + random() * 0.45;
    for (let at = random() / perSecond; at < seconds; at += 1 / perSecond) {
      const start = Math.floor((at + (random() - 0.5) * 0.012) * rate);
      // Applause swells and then runs out; it does not switch on.
      const swell = clamp01(at / 0.26) * clamp01((seconds - at) / 0.5);
      for (let index = 0; index < clapLength; index += 1) {
        const position = start + index;
        if (position < 0 || position >= data.length) continue;
        const t = index / clapLength;
        data[position] += (random() * 2 - 1) * Math.exp(-t * 9) * (1 - t) * level * swell;
      }
    }
  }
  // The same band the chant claps in, so applause and clapping are one crowd.
  bandpass(data, rate, 1750, 0.8);
}

/** Fill one normalized reaction. Pure, so a test can measure what it built. */
export function buildReactionLayer(
  key: CrowdReactionKey,
  data: Float32Array,
  rate: number,
  seed: number,
): void {
  if (key === 'boo') fillBooTrack(data, rate, seed ^ 0x1d3f);
  else if (key === 'groan') fillGroanTrack(data, rate, seed ^ 0x4b27);
  else fillApplauseTrack(data, rate, seed ^ 0x7c9a);
  normalizePeak(data, REACTION_LAYER_PEAKS[key]);
}

const reactionCache = new WeakMap<AudioContext, Partial<Record<CrowdReactionKey, AudioBuffer>>>();

/**
 * One reaction buffer per key, per audio context, built the first time that
 * reaction is actually needed.
 *
 * Eagerly building all three would cost a match that never sees a card two
 * buffers it will never play.
 */
export function getReactionBuffer(
  context: AudioContext,
  seed: number,
  key: CrowdReactionKey,
): AudioBuffer {
  const cached = reactionCache.get(context) ?? {};
  const existing = cached[key];
  if (existing) return existing;
  // A boo is lowpassed at 520 Hz and a clap banded at 1750 Hz, so a compact
  // rate is resampled without losing anything the ear would have kept.
  const rate = Math.min(16_000, context.sampleRate);
  const buffer = context.createBuffer(1, Math.max(1, Math.floor(rate * REACTION_SECONDS[key])), rate);
  buildReactionLayer(key, buffer.getChannelData(0), rate, seed);
  cached[key] = buffer;
  reactionCache.set(context, cached);
  return buffer;
}

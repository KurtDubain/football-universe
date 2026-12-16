import type { MatchEvent, MatchResult } from '../types/match';
import { eventAttacksForHome, isShotEvent, playOriginForEvent } from '../engine/match/event-taxonomy';
import type {
  MatchBallTouchCue,
  MatchPresentationAtmosphere,
  MatchPresentationCue,
} from '../types/match-presentation';
import { getUnlockedGameAudioContext } from './game-feedback';
import {
  CHANT_BUS_TRIM,
  CHANT_PROFILE_GAIN,
  chantLayerGains,
  getChantBuffers,
  type ChantLayerKey,
} from './crowd-chant';
import {
  crowdReactionForEvent,
  getReactionBuffer,
  REACTION_KEYS,
  REACTION_PLAYBACK_GAIN,
  type CrowdReaction,
} from './crowd-reaction';
import type { SoundProfile } from './preferences';

export type MatchSoundCue =
  | 'goal_home'
  | 'goal_away'
  | 'goal_neutral'
  | 'save'
  | 'block'
  | 'miss'
  | 'woodwork'
  | 'card'
  | 'red_card'
  | 'substitution'
  | 'corner'
  | 'free_kick'
  | 'none';

export type MatchSoundEmphasis = 'equalizer' | 'turnaround' | 'late_winner';
export type MatchStageOutcome = 'standard' | 'advance' | 'champion';

export const STOPPAGE_WHISTLE_CUE = 'stoppage_whistle';
export const KICKOFF_WHISTLE_CUE = 'kickoff_whistle';

/** The minimum a routine beat needs for the stoppage whistle decision. */
export interface WhistleBeatLike {
  id: string;
  kind: string;
}

/**
 * Whether a routine beat warrants the stoppage whistle.
 *
 * Only a foul stops play, and each beat is a single moment: a re-render of
 * the same beat must not blow the whistle a second time.
 */
export function shouldWhistleForBeat(
  beat: WhistleBeatLike | null | undefined,
  lastWhistledId: string | null | undefined,
): boolean {
  return Boolean(beat && beat.kind === 'foul' && beat.id !== lastWhistledId);
}

export interface MatchAtmosphereSnapshot {
  minute: number;
  maxMinute: number;
  homeScore: number;
  awayScore: number;
  inShootout: boolean;
  paused: boolean;
}

export interface MatchSoundscape {
  readonly started: boolean;
  start: () => boolean;
  update: (snapshot: MatchAtmosphereSnapshot) => void;
  updatePresentation: (snapshot: MatchPresentationAtmosphere) => void;
  playEvent: (event: MatchEvent) => void;
  playPresentation: (cue: MatchPresentationCue) => void;
  playBallTouch: (cue: MatchBallTouchCue) => void;
  playStoppageWhistle: () => void;
  playKickoffWhistle: () => void;
  playEmphasis: (emphasis: MatchSoundEmphasis) => void;
  playStage: (stage: 'halftime' | 'extra_time' | 'shootout' | 'fulltime', outcome?: MatchStageOutcome) => void;
  setMuted: (muted: boolean) => void;
  setProfile: (profile: SoundProfile) => void;
  setLevels: (effectsVolume: number) => void;
  stop: () => void;
}

interface MatchSoundscapeOptions {
  result: Pick<MatchResult,
    'fixtureId' | 'homeTeamId' | 'awayTeamId' | 'competitionType' | 'roundLabel' | 'isNeutralVenue'
  > & Partial<Pick<MatchResult, 'competitionName'>>;
  featured: boolean;
  muted: boolean;
  profile: SoundProfile;
  effectsVolume?: number;
}

interface SoundProfileMix {
  master: number;
  crowd: number;
  reaction: number;
  action: number;
  accent: number;
}

export const MATCH_SOUND_PROFILE_MIX: Readonly<Record<SoundProfile, SoundProfileMix>> = {
  quiet: { master: 0.82, crowd: 0.64, reaction: 1.12, action: 1.58, accent: 0.76 },
  balanced: { master: 1, crowd: 1, reaction: 1.3, action: 1.58, accent: 0.88 },
  stadium: { master: 1.06, crowd: 1.3, reaction: 1.48, action: 1.64, accent: 0.94 },
};

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededNoise(seed: number): () => number {
  let value = seed || 1;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function reportSoundscape(detail: {
  type: 'start' | 'event' | 'stage' | 'stop';
  cue?: string;
  reaction?: string;
  moment?: MatchPresentationCue['moment'];
  presentationId?: string;
}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('football-match-soundscape', { detail }));
}

export function matchPrestige(
  result: MatchSoundscapeOptions['result'] & { featured?: boolean },
): number {
  const label = result.roundLabel.toLowerCase();
  let prestige = result.featured ? 0.18 : 0;
  if (label === 'final' || result.roundLabel === '决赛') prestige += 0.35;
  else if (label.includes('semi') || result.roundLabel.includes('半决')) prestige += 0.2;
  else if (label.includes('quarter') || result.roundLabel.includes('1/4')) prestige += 0.1;
  if (result.competitionType === 'world_cup' || result.competitionType === 'world_cup_group') prestige += 0.18;
  if (result.competitionType === 'continental_cup') prestige += 0.12;
  return clamp(prestige, 0, 0.7);
}

export function computeCrowdIntensity(
  snapshot: MatchAtmosphereSnapshot,
  prestige: number,
  crowd: CrowdContext = {},
): number {
  if (snapshot.paused) return 0.16;
  if (snapshot.inShootout) return 0.9;
  const progress = clamp(snapshot.minute / Math.max(1, snapshot.maxMinute));
  const closeMatch = Math.abs(snapshot.homeScore - snapshot.awayScore) <= 1;
  const lateTension = closeMatch ? clamp((progress - 0.55) / 0.45) * 0.34 : 0;
  const lean = crowdScorelineLean(snapshot, crowd.neutralVenue ?? false);
  return clamp(0.24 + prestige * 0.42 + progress * 0.12 + lateTension + lean, 0.16, 1);
}

/** How long a goal keeps the stand bed above its normal level. */
export const GOAL_AFTERGLOW_SECONDS = 9;
/** Extra bed intensity at the instant a goal goes in, before it decays. */
export const GOAL_AFTERGLOW_LIFT = 0.34;
/** Extra bed intensity at maximum presentation danger. */
export const CROWD_DANGER_LIFT = 0.2;

/**
 * Bed intensity per goal of difference, as the home end feels it.
 *
 * A home crowd is not a neutral meter: it is louder when its side is ahead
 * and flatter when it is behind. Capped at two goals so a rout does not turn
 * the stand into a whisper, and zero on a neutral venue where neither end is
 * the home end.
 */
export const CROWD_SCORELINE_LEAN = 0.04;
const CROWD_SCORELINE_LEAN_CAP = 2;

/** Which end a goal came from, as the stand hears it. */
export type CrowdGoalSide = 'home' | 'away' | 'neutral';

/**
 * Share of the full afterglow each kind of goal earns.
 *
 * The roar itself already differs by end; the bed underneath it did not, so
 * an away goal lifted the whole ground exactly as hard as a home one.
 */
export const GOAL_AFTERGLOW_SIDE_SCALE: Readonly<Record<CrowdGoalSide, number>> = {
  home: 1,
  neutral: 0.72,
  away: 0.46,
};

/** What the bed needs to know about the ground beyond the clock. */
export interface CrowdContext {
  /** A cup final on neutral ground has no home end to lean either way. */
  neutralVenue?: boolean;
}

/**
 * The scoreline's lean on the bed, in intensity.
 *
 * Pure and zero on a level score, so the baseline a quiet match sits on does
 * not move. Only a mood: it never claims anything the match has not done.
 */
export function crowdScorelineLean(
  snapshot: MatchAtmosphereSnapshot,
  neutralVenue = false,
): number {
  if (neutralVenue) return 0;
  const lead = snapshot.homeScore - snapshot.awayScore;
  if (lead === 0) return 0;
  return clamp(lead, -CROWD_SCORELINE_LEAN_CAP, CROWD_SCORELINE_LEAN_CAP) * CROWD_SCORELINE_LEAN;
}

export interface CrowdBedState {
  /** Presentation danger from the pitch, 0..1. */
  danger?: number;
  /** Seconds since the last goal cue, or null when no goal has been played. */
  secondsSinceGoal?: number | null;
  /** Which end scored the goal the afterglow belongs to. */
  goalSide?: CrowdGoalSide;
  /** A neutral venue has no home end, so the scoreline leans neither way. */
  neutralVenue?: boolean;
}

/**
 * The goal's lift on the stand bed, decaying back to zero over the afterglow.
 *
 * Full at the goal, gone by `GOAL_AFTERGLOW_SECONDS`, and eased out so the
 * sound falls away rather than switching off. Scaled by who scored, because
 * the ground belongs to one end. Pure, so a test can measure the curve
 * without an audio device.
 */
export function goalAfterglowLift(
  secondsSinceGoal: number | null,
  side: CrowdGoalSide = 'home',
): number {
  if (secondsSinceGoal === null || !Number.isFinite(secondsSinceGoal)) return 0;
  const scale = GOAL_AFTERGLOW_SIDE_SCALE[side];
  if (secondsSinceGoal <= 0) return GOAL_AFTERGLOW_LIFT * scale;
  if (secondsSinceGoal >= GOAL_AFTERGLOW_SECONDS) return 0;
  const remaining = 1 - secondsSinceGoal / GOAL_AFTERGLOW_SECONDS;
  return GOAL_AFTERGLOW_LIFT * scale * remaining * remaining;
}

/**
 * The bed's target intensity from the match clock, the pitch's danger,
 * how recently a goal was scored and which end it went to.
 *
 * Paused and shootout levels are decisions, not moods: they stay exactly at
 * 0.16 and 0.9 regardless of danger, afterglow or scoreline.
 */
export function computeCrowdBedIntensity(
  snapshot: MatchAtmosphereSnapshot,
  prestige: number,
  state: CrowdBedState = {},
): number {
  const base = computeCrowdIntensity(snapshot, prestige, { neutralVenue: state.neutralVenue });
  if (snapshot.paused || snapshot.inShootout) return base;
  const danger = clamp(state.danger ?? 0);
  const lift = danger * CROWD_DANGER_LIFT
    + goalAfterglowLift(state.secondsSinceGoal ?? null, state.goalSide ?? 'home');
  return clamp(base + lift, 0.16, 1);
}

/**
 * How a struck ball should sound, from how hard it was hit.
 *
 * A five-metre touch and a thirty-metre switch are the same gesture at
 * different efforts, and the effort is what the ear hears. Both sit well under
 * a shot, which is the whole reason a shot sounds like a shot.
 */
export function ballTouchTone(speedMps: number): { strength: number; brightness: number } {
  const effort = clamp((speedMps - 8) / 20, 0, 1);
  return {
    strength: 0.45 + effort * 0.4,
    brightness: 1150 + effort * 950,
  };
}

/** Chant bus level for a profile, after the headroom trim. */
export function chantBusGain(profile: SoundProfile, effectsVolume: number): number {
  return CHANT_PROFILE_GAIN[profile] * CHANT_BUS_TRIM * effectsVolume;
}

export function computeCrowdGainLevel(
  matchIntensity: number,
  presentationDanger: number,
  paused: boolean,
): number {
  const activeDanger = paused ? 0 : clamp(presentationDanger);
  return 0.046 + clamp(matchIntensity) * 0.13 + activeDanger * 0.078;
}

export function isPresentationSequencedSoundEvent(event: MatchEvent): boolean {
  return isShotEvent(event) || event.type === 'corner' || event.type === 'free_kick';
}

export function classifyMatchSoundEvent(
  event: MatchEvent,
  homeTeamId: string,
  neutralVenue: boolean,
): MatchSoundCue {
  if (event.type === 'goal' || event.type === 'own_goal' || event.type === 'penalty_goal') {
    if (neutralVenue) return 'goal_neutral';
    return event.teamId === homeTeamId ? 'goal_home' : 'goal_away';
  }
  if (event.type === 'penalty_miss' && event.shootout?.outcome === 'woodwork') return 'woodwork';
  if (event.type === 'gk_save' || event.type === 'save'
    || (event.type === 'penalty_miss' && event.shootout?.outcome === 'saved')) return 'save';
  if (event.type === 'df_block') return 'block';
  if (event.type === 'miss' || event.type === 'penalty_miss') return 'miss';
  if (event.type === 'red_card') return 'red_card';
  if (event.type === 'yellow_card') return 'card';
  if (event.type === 'substitution') return 'substitution';
  if (event.type === 'corner') return 'corner';
  if (event.type === 'free_kick') return 'free_kick';
  return 'none';
}

function supportsSoundscape(context: AudioContext): boolean {
  return typeof context.createBuffer === 'function'
    && typeof context.createBufferSource === 'function'
    && typeof context.createBiquadFilter === 'function';
}

function setGain(gain: GainNode, value: number, context: AudioContext, duration = 0.18): void {
  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, value), now + duration);
}

function scheduleOscillator(
  context: AudioContext,
  destination: AudioNode,
  frequency: number,
  offset: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
  endFrequency = frequency,
): void {
  const start = context.currentTime + offset;
  const end = start + duration;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), end);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.025, duration / 3));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  oscillator.connect(gain).connect(destination);
  oscillator.start(start);
  oscillator.stop(end + 0.01);
  oscillator.addEventListener('ended', () => {
    oscillator.disconnect();
    gain.disconnect();
  }, { once: true });
}

/** Crowd texture. Pure, so the bed's real level can be measured in a test. */
export function fillNoiseBuffer(data: Float32Array, sampleRate: number, seed: number): void {
  const random = seededNoise(seed);
  let smoothed = 0;
  for (let index = 0; index < data.length; index++) {
    const noise = random() * 2 - 1;
    smoothed = smoothed * 0.84 + noise * 0.16;
    const pulse = 0.72 + Math.sin(index / sampleRate * Math.PI * 3.1) * 0.12;
    data[index] = clamp(smoothed * pulse, -1, 1);
  }
}

function createNoiseBuffer(context: AudioContext, duration: number, seed: number): AudioBuffer {
  // Crowd texture does not need full output-rate fidelity. A compact buffer is
  // resampled by Web Audio and avoids a visible first-open task on slower phones.
  const sampleRate = Math.min(12_000, context.sampleRate);
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = context.createBuffer(1, length, sampleRate);
  fillNoiseBuffer(buffer.getChannelData(0), sampleRate, seed);
  return buffer;
}

/**
 * The three filtered layers that make up the stand's continuous hiss.
 *
 * Exported so a mix test can work out what the bed actually puts on the bus.
 * The bed used to sit 21 dB under the chant, which is not a balance: it is the
 * continuous sound of a football ground rendered inaudible.
 */
export const CROWD_BED_LAYERS: ReadonlyArray<{
  frequency: number;
  volume: number;
  playbackRate: number;
  filterType?: BiquadFilterType;
}> = [
  { frequency: 980, volume: 0.7, playbackRate: 0.97 },
  { frequency: 260, volume: 0.42, playbackRate: 0.71 },
  { frequency: 1680, volume: 0.2, playbackRate: 1.13, filterType: 'highpass' },
];

const noiseBufferCache = new WeakMap<AudioContext, { crowd: AudioBuffer; event: AudioBuffer }>();

function getNoiseBuffers(context: AudioContext): { crowd: AudioBuffer; event: AudioBuffer } {
  const cached = noiseBufferCache.get(context);
  if (cached) return cached;
  const buffers = {
    crowd: createNoiseBuffer(context, 1.8, 0x51f15e),
    event: createNoiseBuffer(context, 1.8, 0x9e3779b9),
  };
  noiseBufferCache.set(context, buffers);
  return buffers;
}

function scheduleNoiseBurst(
  context: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  volume: number,
  duration: number,
  frequency: number,
  offset = 0,
): void {
  const start = context.currentTime + offset;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = 0.65;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter).connect(gain).connect(destination);
  source.start(start);
  source.stop(start + duration + 0.02);
  source.addEventListener('ended', () => {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
  }, { once: true });
}

function scheduleWhistle(context: AudioContext, destination: AudioNode, offset = 0): void {
  scheduleOscillator(context, destination, 1880, offset, 0.16, 0.024, 'sine', 2140);
  scheduleOscillator(context, destination, 2310, offset + 0.02, 0.13, 0.014, 'sine', 2050);
}

/** The two buses a strike or a reaction can be panned onto. */
type PannableBus = 'action' | 'crowd';

/**
 * A panned tap on one of the two buses.
 *
 * This used to build a fresh `StereoPannerNode` on every single cue and never
 * disconnect it. The audio context is a module-level singleton that is never
 * closed, so a match leaked two nodes per cue for the life of the page. There
 * are only four combinations in a match, so they are built once and cached.
 */
function pannedBusKey(bus: PannableBus, pan: number): string {
  return bus + ':' + pan.toFixed(2);
}

function scheduleKickContact(
  context: AudioContext,
  destination: AudioNode,
  noise: AudioBuffer,
  offset = 0,
  strength = 1,
  brightness = 1550,
): void {
  scheduleNoiseBurst(context, destination, noise, 0.025 * strength, 0.09, brightness, offset);
  scheduleOscillator(context, destination, 96, offset, 0.075, 0.018 * strength, 'sine', 62);
}

/**
 * One reaction buffer, played as it was built.
 *
 * The swell and the fade are baked into the buffer, so there is no envelope
 * to schedule here and nothing left running when it ends.
 */
function scheduleReaction(
  context: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  volume: number,
  offset: number,
): void {
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = buffer;
  gain.gain.value = volume;
  source.connect(gain).connect(destination);
  source.start(context.currentTime + offset);
  source.addEventListener('ended', () => {
    source.disconnect();
    gain.disconnect();
  }, { once: true });
}

class BrowserMatchSoundscape implements MatchSoundscape {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private chantGain: GainNode | null = null;
  private chantLayers: Array<[ChantLayerKey, GainNode]> | null = null;
  private crowdReactionGain: GainNode | null = null;
  private actionGain: GainNode | null = null;
  private accentGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private panners = new Map<string, StereoPannerNode>();
  private eventNoise: AudioBuffer | null = null;
  private lastTouchAt = -1;
  private muted: boolean;
  private profile: SoundProfile;
  private lastCrowdIntensity = 0.24;
  private lastSnapshot: MatchAtmosphereSnapshot | null = null;
  private lastGoalAt: number | null = null;
  private lastGoalSide: CrowdGoalSide = 'home';
  private presentationDanger = 0;
  private macroPaused = false;
  private fixturePulse = 1;
  private dangerWasHigh = false;
  private effectsVolume: number;
  private readonly seed: number;
  private readonly prestige: number;
  private readonly neutralVenue: boolean;

  constructor(private readonly options: MatchSoundscapeOptions) {
    this.muted = options.muted;
    this.profile = options.profile;
    this.effectsVolume = clamp(options.effectsVolume ?? 1);
    this.seed = hashSeed(options.result.fixtureId);
    this.prestige = matchPrestige({ ...options.result, featured: options.featured });
    this.neutralVenue = Boolean(options.result.isNeutralVenue);
  }

  get started(): boolean {
    return this.context !== null && this.master !== null;
  }

  start(): boolean {
    if (this.started) return true;
    const context = getUnlockedGameAudioContext();
    if (!context || !supportsSoundscape(context)) return false;
    const master = context.createGain();
    const crowdGain = context.createGain();
    const crowdReactionGain = context.createGain();
    const actionGain = context.createGain();
    const accentGain = context.createGain();
    const mix = MATCH_SOUND_PROFILE_MIX[this.profile];
    master.gain.value = this.muted ? 0.0001 : mix.master;
    crowdGain.gain.value = computeCrowdGainLevel(this.lastCrowdIntensity, 0, false) * mix.crowd * this.effectsVolume;
    crowdReactionGain.gain.value = mix.reaction * this.effectsVolume;
    actionGain.gain.value = mix.action * this.effectsVolume;
    accentGain.gain.value = mix.accent * this.effectsVolume;
    crowdGain.connect(master);
    crowdReactionGain.connect(master);
    actionGain.connect(master);
    accentGain.connect(master);

    let compressor: DynamicsCompressorNode | null = null;
    if (typeof context.createDynamicsCompressor === 'function') {
      compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.24;
      master.connect(compressor).connect(context.destination);
    } else {
      master.connect(context.destination);
    }

    const buffers = getNoiseBuffers(context);
    const createLayer = (
      frequency: number,
      volume: number,
      playbackRate: number,
      filterType: BiquadFilterType = frequency < 400 ? 'lowpass' : 'bandpass',
    ) => {
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      source.buffer = buffers.crowd;
      source.loop = true;
      source.playbackRate.value = playbackRate;
      filter.type = filterType;
      filter.frequency.value = frequency;
      filter.Q.value = 0.55;
      gain.gain.value = volume;
      source.connect(filter).connect(gain).connect(crowdGain);
      source.start(0, (this.seed % 1400) / 1000);
      this.sources.push(source);
    };
    for (const layer of CROWD_BED_LAYERS) {
      createLayer(layer.frequency, layer.volume, layer.playbackRate, layer.filterType);
    }

    // The pulse under the hiss: four loops, each behind its own gain, faded
    // in one at a time as the match gets bigger. Built once per context and
    // looped, so the whole chant costs one buffer set and no scheduling.
    const chantGain = context.createGain();
    chantGain.gain.value = chantBusGain(this.profile, this.effectsVolume);
    chantGain.connect(master);
    const chantBuffers = getChantBuffers(context, this.seed);
    const chantLayers: Array<[ChantLayerKey, GainNode]> = [];
    const chantKeys: ChantLayerKey[] = ['sparse', 'dense', 'thump', 'voice'];
    for (const key of chantKeys) {
      const source = context.createBufferSource();
      const layerGain = context.createGain();
      source.buffer = chantBuffers[key];
      source.loop = true;
      layerGain.gain.value = 0.0001;
      source.connect(layerGain).connect(chantGain);
      source.start(0, (this.seed % 900) / 1000);
      this.sources.push(source);
      chantLayers.push([key, layerGain]);
    }
    this.chantGain = chantGain;
    this.chantLayers = chantLayers;

    // The reactions are built here rather than on the first card. Building a
    // boo is a few milliseconds of synthesis, and a match is exactly the
    // wrong place to spend those: the first yellow card would drop a frame.
    for (const key of REACTION_KEYS) getReactionBuffer(context, this.seed, key);

    this.context = context;
    this.master = master;
    this.crowdGain = crowdGain;
    this.crowdReactionGain = crowdReactionGain;
    this.actionGain = actionGain;
    this.accentGain = accentGain;
    this.compressor = compressor;
    this.eventNoise = buffers.event;
    this.refreshChantGain(0.6);
    this.playOpeningWhistle();
    reportSoundscape({ type: 'start' });
    return true;
  }

  update(snapshot: MatchAtmosphereSnapshot): void {
    if (!this.started && !this.start()) return;
    if (!this.context || !this.crowdGain) return;
    const intensity = computeCrowdIntensity(snapshot, this.prestige, {
      neutralVenue: this.neutralVenue,
    });
    this.fixturePulse = 0.96 + Math.sin((snapshot.minute + this.seed % 29) * 0.41) * 0.04;
    this.lastCrowdIntensity = intensity;
    this.lastSnapshot = snapshot;
    this.macroPaused = snapshot.paused;
    this.refreshCrowdGain(0.45);
    this.refreshChantGain(0.45);
  }

  updatePresentation(snapshot: MatchPresentationAtmosphere): void {
    if (!this.started && !this.start()) return;
    if (!this.context || !this.crowdReactionGain || !this.eventNoise) return;
    const previousDanger = this.presentationDanger;
    this.presentationDanger = clamp(snapshot.danger);
    this.refreshCrowdGain(0.16);
    this.refreshChantGain(0.16);

    const dangerIsHigh = !this.macroPaused && this.presentationDanger >= 0.72;
    if (dangerIsHigh && !this.dangerWasHigh && previousDanger < 0.72) {
      scheduleNoiseBurst(
        this.context,
        this.crowdReactionGain,
        this.eventNoise,
        0.032,
        0.72,
        snapshot.inFlight ? 1120 : 860,
      );
    }
    this.dangerWasHigh = dangerIsHigh;
  }

  playEvent(event: MatchEvent): void {
    const cue = classifyMatchSoundEvent(
      event,
      this.options.result.homeTeamId,
      Boolean(this.options.result.isNeutralVenue),
    );
    this.playClassifiedEvent(event, cue, true);
  }

  /** A panned tap on one of the two buses, built once and reused. */
  private pannedOutput(bus: PannableBus, pan: number): AudioNode | null {
    const destination = bus === 'action' ? this.actionGain : this.crowdReactionGain;
    if (!this.context || !destination) return null;
    if (typeof this.context.createStereoPanner !== 'function' || Math.abs(pan) < 0.01) {
      return destination;
    }
    const key = pannedBusKey(bus, pan);
    const cached = this.panners.get(key);
    if (cached) return cached;
    const panner = this.context.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1);
    panner.connect(destination);
    this.panners.set(key, panner);
    return panner;
  }

  /**
   * The stand's answer to an event.
   *
   * A reaction is a recognisable sound — a boo, a groan, applause — and it
   * comes from the end that is doing it, which is not always the end that
   * had the ball: the home end applauds its own keeper for stopping a shot
   * the visitors took. Events the crowd has nothing to add to keep the
   * generic swell they always had.
   */
  private playCrowdReaction(
    reaction: CrowdReaction | null,
    fallback: {
      output: AudioNode;
      volume: number;
      duration: number;
      frequency: number;
      offset: number;
    },
  ): void {
    if (!this.context || !this.eventNoise) return;
    if (!reaction) {
      scheduleNoiseBurst(
        this.context,
        fallback.output,
        this.eventNoise,
        fallback.volume,
        fallback.duration,
        fallback.frequency,
        fallback.offset,
      );
      return;
    }
    const pan = reaction.side === 'home' ? 0.12 : reaction.side === 'away' ? -0.12 : 0;
    const output = this.pannedOutput('crowd', pan);
    if (!output) return;
    scheduleReaction(
      this.context,
      output,
      getReactionBuffer(this.context, this.seed, reaction.key),
      reaction.level * REACTION_PLAYBACK_GAIN,
      fallback.offset,
    );
  }

  /**
   * A pass being struck.
   *
   * A five-metre touch and a thirty-metre switch are the same gesture at
   * different efforts, and the effort is what the ear hears: the short one is
   * a dull knock, the long one a brighter, harder strike. Both sit well under
   * a shot, which is the whole reason a shot sounds like a shot.
   */
  playBallTouch(cue: MatchBallTouchCue): void {
    if ((!this.started && !this.start()) || !this.context || !this.eventNoise) return;
    // A rapid sequence must not stack into a rattle.
    const now = this.context.currentTime;
    if (now - this.lastTouchAt < 0.07) return;
    this.lastTouchAt = now;
    const { strength, brightness } = ballTouchTone(cue.speedMps);
    const output = this.pannedOutput('action', cue.attackingHome ? 0.24 : -0.24);
    if (!output) return;
    scheduleKickContact(this.context, output, this.eventNoise, 0, strength, brightness);
  }

  playStoppageWhistle(): void {
    if ((!this.started && !this.start()) || !this.context || !this.actionGain) return;
    const output = this.pannedOutput('action', 0);
    if (!output) return;
    scheduleWhistle(this.context, output, 0.02);
    reportSoundscape({ type: 'event', cue: STOPPAGE_WHISTLE_CUE });
  }

  /**
   * The whistle that restarts play after a break.
   *
   * The opening whistle starts the soundscape with the match. Every later
   * restart — the second half, extra time, the first kick of a shootout —
   * used to be a line of text and nothing else, so play simply resumed in
   * silence. Same sound as the opening whistle, because it is the same act.
   */
  playKickoffWhistle(): void {
    if ((!this.started && !this.start()) || !this.context || !this.actionGain) return;
    const output = this.pannedOutput('action', 0);
    if (!output) return;
    scheduleWhistle(this.context, output, 0.08);
    reportSoundscape({ type: 'event', cue: KICKOFF_WHISTLE_CUE });
  }

  playPresentation(cue: MatchPresentationCue): void {
    if ((!this.started && !this.start()) || !this.context || !this.actionGain
      || !this.crowdReactionGain || !this.eventNoise) return;
    const context = this.context;
    const noise = this.eventNoise;
    const actionOutput = this.pannedOutput('action', cue.attackingHome ? 0.24 : -0.24);
    const crowdOutput = this.pannedOutput('crowd', cue.attackingHome ? 0.12 : -0.12);
    if (!actionOutput || !crowdOutput) return;

    if (cue.moment === 'setup') {
      // The raw `playOrigin` is absent on an open-play free kick, which is
      // most of them: the referee still blows the whistle, so the whistle has
      // to come from the same defaulting the rest of the engine uses.
      const origin = playOriginForEvent(cue.event);
      if (origin === 'direct_free_kick' || origin === 'crossed_free_kick'
        || origin === 'penalty' || cue.event.shootout) {
        scheduleWhistle(context, actionOutput, 0.02);
      }
      scheduleNoiseBurst(context, crowdOutput, noise, 0.026, 0.58, 720, 0.04);
      reportSoundscape({
        type: 'event',
        cue: 'set_piece_setup',
        moment: cue.moment,
        presentationId: cue.id,
      });
      return;
    }

    if (cue.moment === 'contact') {
      const strength = cue.action === 'shot' ? 1.3 : 0.84;
      scheduleKickContact(context, actionOutput, noise, 0, strength);
      if (cue.action === 'shot') {
        scheduleOscillator(context, actionOutput, 106, 0.01, 0.1, 0.026, 'sine', 68);
      }
      reportSoundscape({
        type: 'event',
        cue: cue.action === 'shot' ? 'shot_contact' : 'delivery_contact',
        moment: cue.moment,
        presentationId: cue.id,
      });
      return;
    }

    if (cue.outcome === 'delivery') {
      const retained = cue.event.setPiece?.resolution === 'retained';
      scheduleNoiseBurst(context, crowdOutput, noise, retained ? 0.034 : 0.025, 0.52, retained ? 980 : 650);
      reportSoundscape({
        type: 'event',
        cue: retained ? 'delivery_retained' : 'delivery_cleared',
        moment: cue.moment,
        presentationId: cue.id,
      });
      return;
    }

    const classified = classifyMatchSoundEvent(
      cue.event,
      this.options.result.homeTeamId,
      Boolean(this.options.result.isNeutralVenue),
    );
    this.playClassifiedEvent(cue.event, classified, false, cue);
  }

  private playClassifiedEvent(
    event: MatchEvent,
    cue: MatchSoundCue,
    includeContact: boolean,
    presentation?: MatchPresentationCue,
  ): void {
    if (cue === 'none'
      || (!this.started && !this.start())
      || !this.context
      || !this.actionGain
      || !this.crowdReactionGain
      || !this.accentGain
      || !this.eventNoise) return;
    const context = this.context;
    const noise = this.eventNoise;
    const attackingHome = eventAttacksForHome(event, this.options.result.homeTeamId);
    const actionOutput = this.pannedOutput('action', attackingHome ? 0.24 : -0.24);
    const crowdOutput = this.pannedOutput('crowd', attackingHome ? 0.12 : -0.12);
    if (!actionOutput || !crowdOutput) return;

    const reaction = crowdReactionForEvent(
      event,
      this.options.result.homeTeamId,
      Boolean(this.options.result.isNeutralVenue),
    );
    reportSoundscape({
      type: 'event',
      cue,
      reaction: reaction?.key,
      moment: presentation?.moment,
      presentationId: presentation?.id,
    });
    if (cue.startsWith('goal_')) {
      if (includeContact) scheduleKickContact(context, actionOutput, noise, 0, 1.15);
      scheduleOscillator(context, actionOutput, 112, 0.02, 0.16, 0.05, 'sine', 72);
      scheduleNoiseBurst(context, actionOutput, noise, 0.044, 0.38, 2450, 0.03);
      const volume = cue === 'goal_home' ? 0.205 : cue === 'goal_neutral' ? 0.165 : 0.095;
      scheduleNoiseBurst(context, crowdOutput, noise, volume, 1.8, cue === 'goal_away' ? 720 : 1040, 0.03);
      scheduleOscillator(context, this.accentGain, 392, 0.14, 0.24, 0.018, 'triangle', 523);
      scheduleOscillator(context, this.accentGain, 523, 0.32, 0.32, 0.017, 'triangle', 659);
      this.lastGoalSide = cue === 'goal_home' ? 'home' : cue === 'goal_away' ? 'away' : 'neutral';
      this.armGoalAfterglow();
      return;
    }
    if (cue === 'woodwork') {
      if (includeContact) scheduleKickContact(context, actionOutput, noise, 0, 1.05);
      scheduleOscillator(context, actionOutput, 1480, 0.02, 0.1, 0.052, 'triangle', 890);
      this.playCrowdReaction(reaction, {
        output: crowdOutput, volume: 0.072, duration: 0.62, frequency: 760, offset: 0.04,
      });
      return;
    }
    if (cue === 'save' || cue === 'block') {
      const routineSave = event.type === 'save';
      if (includeContact) scheduleKickContact(context, actionOutput, noise, 0, cue === 'save' ? 0.9 : 1.08);
      scheduleOscillator(
        context,
        actionOutput,
        routineSave ? 168 : cue === 'save' ? 128 : 104,
        0.01,
        routineSave ? 0.1 : 0.15,
        routineSave ? 0.026 : 0.046,
        'sine',
        routineSave ? 108 : 68,
      );
      this.playCrowdReaction(reaction, {
        output: crowdOutput,
        volume: routineSave ? 0.04 : cue === 'save' ? 0.082 : 0.068,
        duration: routineSave ? 0.42 : 0.72,
        frequency: routineSave ? 1050 : 820,
        offset: 0.02,
      });
      return;
    }
    if (cue === 'miss') {
      if (includeContact) scheduleKickContact(context, actionOutput, noise);
      scheduleOscillator(context, actionOutput, 118, 0.02, 0.1, 0.025, 'sine', 78);
      this.playCrowdReaction(reaction, {
        output: crowdOutput, volume: 0.064, duration: 0.58, frequency: 680, offset: 0.03,
      });
      return;
    }
    if (cue === 'card' || cue === 'red_card') {
      scheduleWhistle(context, actionOutput);
      this.playCrowdReaction(reaction, {
        output: crowdOutput,
        volume: cue === 'red_card' ? 0.075 : 0.04,
        duration: 0.72,
        frequency: 620,
        offset: 0.12,
      });
      return;
    }
    if (cue === 'substitution') {
      this.playCrowdReaction(reaction, {
        output: crowdOutput, volume: 0.032, duration: 0.48, frequency: 1320, offset: 0,
      });
      return;
    }
    if (cue === 'corner') {
      if (includeContact) scheduleKickContact(context, actionOutput, noise, 0.02, 0.9);
      this.playCrowdReaction(reaction, {
        output: crowdOutput, volume: 0.034, duration: 0.58, frequency: 980, offset: 0.05,
      });
      return;
    }
    if (cue === 'free_kick') {
      if (includeContact) {
        scheduleWhistle(context, actionOutput, 0.02);
        scheduleKickContact(context, actionOutput, noise, 0.2, 1.05);
      }
      this.playCrowdReaction(reaction, {
        output: crowdOutput, volume: 0.036, duration: 0.62, frequency: 900, offset: 0.1,
      });
    }
  }

  playEmphasis(emphasis: MatchSoundEmphasis): void {
    if ((!this.started && !this.start()) || !this.context || !this.accentGain
      || !this.crowdReactionGain || !this.eventNoise) return;
    const context = this.context;
    const accent = this.accentGain;
    if (emphasis === 'equalizer') {
      scheduleOscillator(context, accent, 330, 0.08, 0.18, 0.014, 'triangle', 440);
      scheduleOscillator(context, accent, 440, 0.24, 0.2, 0.016, 'triangle', 554);
    } else if (emphasis === 'turnaround') {
      scheduleOscillator(context, accent, 294, 0.08, 0.16, 0.014, 'triangle', 392);
      scheduleOscillator(context, accent, 392, 0.22, 0.18, 0.016, 'triangle', 494);
      scheduleOscillator(context, accent, 494, 0.38, 0.24, 0.018, 'triangle', 659);
    } else {
      scheduleWhistle(context, accent, 0.08);
      scheduleOscillator(context, accent, 330, 0.18, 0.2, 0.016, 'triangle', 494);
      scheduleOscillator(context, accent, 494, 0.36, 0.24, 0.019, 'triangle', 659);
      scheduleOscillator(context, accent, 659, 0.56, 0.3, 0.018, 'triangle', 784);
      scheduleNoiseBurst(context, this.crowdReactionGain, this.eventNoise, 0.075, 1.15, 980, 0.1);
    }
    reportSoundscape({ type: 'event', cue: emphasis });
  }

  playStage(
    stage: 'halftime' | 'extra_time' | 'shootout' | 'fulltime',
    outcome: MatchStageOutcome = 'standard',
  ): void {
    if ((!this.started && !this.start()) || !this.context || !this.actionGain
      || !this.crowdReactionGain || !this.eventNoise) return;
    scheduleWhistle(this.context, this.actionGain);
    if (stage === 'fulltime') scheduleWhistle(this.context, this.actionGain, 0.28);
    if (stage === 'shootout') {
      scheduleNoiseBurst(this.context, this.crowdReactionGain, this.eventNoise, 0.07, 1.2, 540, 0.12);
    }
    if (stage === 'fulltime' && this.accentGain) {
      if (outcome === 'advance' || outcome === 'champion') {
        scheduleOscillator(this.context, this.accentGain, 392, 0.5, 0.2, 0.015, 'triangle', 523);
        scheduleOscillator(this.context, this.accentGain, 523, 0.68, 0.24, 0.017, 'triangle', 659);
      }
      if (outcome === 'champion') {
        scheduleOscillator(this.context, this.accentGain, 659, 0.9, 0.34, 0.019, 'triangle', 784);
        scheduleNoiseBurst(this.context, this.crowdReactionGain, this.eventNoise, 0.08, 1.5, 1050, 0.22);
      }
    }
    reportSoundscape({ type: 'stage', cue: outcome === 'standard' ? stage : `${stage}_${outcome}` });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.context || !this.master) {
      if (!muted) this.start();
      return;
    }
    setGain(
      this.master,
      muted ? 0.0001 : MATCH_SOUND_PROFILE_MIX[this.profile].master,
      this.context,
      muted ? 0.1 : 0.25,
    );
  }

  setProfile(profile: SoundProfile): void {
    this.profile = profile;
    if (!this.context || !this.master || !this.crowdGain || !this.crowdReactionGain
      || !this.actionGain || !this.accentGain) return;
    const mix = MATCH_SOUND_PROFILE_MIX[profile];
    setGain(this.master, this.muted ? 0.0001 : mix.master, this.context, 0.2);
    this.refreshCrowdGain(0.25);
    setGain(this.crowdReactionGain, mix.reaction * this.effectsVolume, this.context, 0.25);
    if (this.chantGain) {
      setGain(this.chantGain, chantBusGain(this.profile, this.effectsVolume), this.context, 0.25);
    }
    setGain(this.actionGain, mix.action * this.effectsVolume, this.context, 0.2);
    setGain(this.accentGain, mix.accent * this.effectsVolume, this.context, 0.2);
  }

  setLevels(effectsVolume: number): void {
    this.effectsVolume = clamp(effectsVolume);
    this.setProfile(this.profile);
  }

  stop(): void {
    const wasStarted = this.started;
    if (this.context && this.master) setGain(this.master, 0.0001, this.context, 0.12);
    for (const source of this.sources) {
      try {
        source.stop((this.context?.currentTime ?? 0) + 0.14);
      } catch {
        // An already-stopped optional source is harmless.
      }
    }
    this.sources = [];
    // Every bus this match built has to come down. Only the chant gain and the
    // compressor used to be disconnected, which left the master, the stand
    // bed, both reaction buses and the accent bus wired into a context that is
    // never closed — so closing a match and opening the next one stacked a
    // second copy of all of it onto the same output.
    for (const panner of this.panners.values()) panner.disconnect();
    this.panners.clear();
    this.crowdGain?.disconnect();
    this.crowdReactionGain?.disconnect();
    this.actionGain?.disconnect();
    this.accentGain?.disconnect();
    this.chantGain?.disconnect();
    this.compressor?.disconnect();
    this.master?.disconnect();
    this.context = null;
    this.master = null;
    this.crowdGain = null;
    this.chantGain = null;
    this.chantLayers = null;
    this.crowdReactionGain = null;
    this.actionGain = null;
    this.accentGain = null;
    this.compressor = null;
    this.eventNoise = null;
    this.lastTouchAt = -1;
    this.presentationDanger = 0;
    this.lastSnapshot = null;
    this.lastGoalAt = null;
    this.lastGoalSide = 'home';
    this.dangerWasHigh = false;
    if (wasStarted) reportSoundscape({ type: 'stop' });
  }

  /** Fade each chant layer to where the match currently sits. */
  private refreshChantGain(duration: number): void {
    if (!this.context || !this.chantLayers) return;
    const gains = chantLayerGains(this.lastCrowdIntensity, this.macroPaused);
    for (const [key, node] of this.chantLayers) {
      setGain(node, Math.max(0.0001, gains[key]), this.context, duration);
    }
  }

  private refreshCrowdGain(duration: number): void {
    if (!this.context || !this.crowdGain) return;
    setGain(
      this.crowdGain,
      this.crowdBedGainValue(this.elapsedSinceGoal()),
      this.context,
      duration,
    );
  }

  private elapsedSinceGoal(): number | null {
    if (this.lastGoalAt === null || !this.context) return null;
    return Math.max(0, this.context.currentTime - this.lastGoalAt);
  }

  private crowdBedIntensity(secondsSinceGoal: number | null): number {
    if (this.lastSnapshot) {
      return computeCrowdBedIntensity(this.lastSnapshot, this.prestige, {
        danger: this.presentationDanger,
        secondsSinceGoal,
        goalSide: this.lastGoalSide,
        neutralVenue: this.neutralVenue,
      });
    }
    // Before the first clock tick, keep the same shape without inventing a minute.
    if (this.macroPaused) return 0.16;
    return clamp(
      clamp(this.lastCrowdIntensity, 0.16, 1)
        + this.presentationDanger * CROWD_DANGER_LIFT
        + goalAfterglowLift(secondsSinceGoal, this.lastGoalSide),
      0.16,
      1,
    );
  }

  private crowdBedGainValue(secondsSinceGoal: number | null): number {
    const mix = MATCH_SOUND_PROFILE_MIX[this.profile];
    return computeCrowdGainLevel(
      this.crowdBedIntensity(secondsSinceGoal),
      this.presentationDanger,
      this.macroPaused,
    ) * mix.crowd * this.effectsVolume * this.fixturePulse;
  }

  /**
   * Lift the bed at the goal and let Web Audio carry the decay even if no
   * further atmosphere update arrives. Later refreshes recompute the same
   * curve from `elapsedSinceGoal`, so a refresh mid-decay does not jump.
   */
  private armGoalAfterglow(): void {
    if (!this.context || !this.crowdGain) return;
    const now = this.context.currentTime;
    this.lastGoalAt = now;
    this.refreshCrowdGain(0.24);
    const gain = this.crowdGain.gain;
    const start = now + 0.26;
    const end = now + GOAL_AFTERGLOW_SECONDS;
    if (end <= start) return;
    gain.cancelScheduledValues(start);
    gain.setValueAtTime(Math.max(0.0001, this.crowdBedGainValue(start - now)), start);
    gain.exponentialRampToValueAtTime(
      Math.max(0.0001, this.crowdBedGainValue(GOAL_AFTERGLOW_SECONDS)),
      end,
    );
  }

  private playOpeningWhistle(): void {
    if (!this.context || !this.actionGain) return;
    scheduleWhistle(this.context, this.actionGain, 0.08);
  }
}

export function createMatchSoundscape(options: MatchSoundscapeOptions): MatchSoundscape {
  return new BrowserMatchSoundscape(options);
}

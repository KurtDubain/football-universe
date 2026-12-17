import { memo, useEffect, useRef, useMemo, useState } from 'react';
import type { MatchdaySnapshot, MatchEvent } from '../types/match';
import type { CoachFormation, MatchApproach } from '../types/coach';
import { isSetPieceOrigin, playOriginForEvent } from '../engine/match/event-taxonomy';
import { clamp, lerp, seededRand } from './pitch-canvas/math';
import { generateSequence, rerouteOffFieldPhases, retargetPassToReceiver, type SequenceOptions } from './pitch-canvas/sequence';
import { actorsForEvent, findEventScene, findEventScenes, sceneForEvent, type EventActors, type EventScene, type SceneOutcome, type ShotOutcome } from './pitch-canvas/event-scene';
import { selectSceneToStart } from './pitch-canvas/scene-start';
import { nextShootoutKick, shootoutHoldFor, shootoutKickScenesFor } from './pitch-canvas/shootout-camera';
import { BEAT_MAX_FRAMES, drawBroadcastBeat } from './pitch-canvas/broadcast-beat';
import { beatLabelsFor } from './pitch-canvas/beat-label';
import { activePitchPlayers, buildPitchRoster, type PitchRosterPlayer } from './pitch-canvas/lineup';
import { presentationAtmosphereForPhase } from './pitch-canvas/presentation';
import type { BroadcastCameraMoment } from './pitch-canvas/camera';
import { CAMERA_RIGS, rigForMoment, type CameraRig, type CameraRigId } from './pitch-canvas/projection';
import { INITIAL_SHOT_LENS, stepShotLens } from './pitch-canvas/shot-lens';
import { strikeActionProgress } from './pitch-canvas/strike';
import { idleCruiseShotAt, isIdleCruiseWindow } from './pitch-canvas/idle-cruise';
import { goalFrameShake } from './pitch-canvas/goal-impact';
import {
  ballTrailAlpha,
  ballTrailGain,
  ballTrailStartIndex,
  ballTrailStep,
} from './pitch-canvas/ball-trail';
import { crowdPulseTarget, easeCrowdPulse } from './pitch-canvas/crowd-pulse';
import {
  CHALLENGE_FRAMES,
  challengeProgress,
  pickChallenge,
  type ChallengeCandidate,
} from './pitch-canvas/challenge';
import { refereeTarget, stepReferee } from './pitch-canvas/officials';
import {
  BEAT_WALK_ARRIVE_FRAMES,
  BEAT_WALK_LEAVE_FRAMES,
  beatWalkStep,
} from './pitch-canvas/beat-walk';
import {
  stoppageForBeat,
  stoppageGatherProgress,
  stoppageGatherTarget,
  stoppageHoldFrames,
  type StoppagePlan,
} from './pitch-canvas/stoppage';
import type { RoutineBeat } from './match-live/routine-timeline';
import {
  createBroadcastView,
  rigFollowCenterX,
  RIG_SETTLE,
  type BroadcastView,
} from './pitch-canvas/broadcast-view';
import { drawBroadcastPitch } from './pitch-canvas/broadcast-pitch';
import { drawBroadcastStadium, SEAT_BLOCKS } from './pitch-canvas/broadcast-stadium';
import { drawBroadcastGrade } from './pitch-canvas/broadcast-grade';
import { scoreAfterEvents } from './pitch-canvas/live-score';
import { matchTension } from './pitch-canvas/tension';
import { keeperCommitProgress, keeperDivePlan, keeperKitColor, keeperSetPosition, keeperWatchesShot } from './pitch-canvas/keeper-action';
import { celebrationColorFor, venueIdentity } from './pitch-canvas/venue-identity';
import { teamBadgeParts } from './team-badge-geometry';
import {
  drawBroadcastPlayer,
  drawBroadcastBall,
  drawBroadcastGoalCelebration,
  drawBroadcastShotOutcome,
  strideRateFor,
} from './pitch-canvas/broadcast-figures';
import {
  canvasAspectRatio,
  canvasLogicalSize,
  createPitchGeometry,
  LOGICAL_PITCH_HEIGHT,
  LOGICAL_PITCH_WIDTH,
  PITCH_PADDING,
  playerSeparationDistance,
  STANDARD_PITCH_LENGTH_METERS,
  STANDARD_PITCH_WIDTH_METERS,
  type PitchOrientation,
} from './pitch-canvas/geometry';
import {
  spawnGoalBurst, spawnTackleSparks, spawnGrassKick,
  updateAndCullParticles, renderParticles,
} from './pitch-canvas/particles';
import { buildTacticalAssignments, computeCarryTarget, computePostShotBallPosition, computeReceptionTouchOffset, getBaseSlot, computeBallPosition, resolvePhasePoints, ROLE_MOTION, separateActivePlayers, updatePlayerPositions, type TacticalAssignments } from './pitch-canvas/physics';
import {
  drawHalftime, drawShotOutcomeLabel,
  applyCameraShake, applyWhiteFlash, cameraPointToScreen,
  GOAL_CELEB_MAX_FRAMES, FLASH_MAX_FRAMES, CAMERA_SHAKE_MAX_FRAMES, SHOT_OUTCOME_MAX_FRAMES,
  type BroadcastCameraState,
} from './pitch-canvas/renderer';
import {
  getTacticalFormationSlots,
  type MatchBallTouchCue,
  type MatchPresentationAtmosphere,
  type MatchPresentationCue,
  type Particle,
  type PassPhase,
  type PlayerState,
} from './pitch-canvas/types';
import {
  degradeRenderBudget,
  easeVisualScale,
  frameTempoScale,
  restoreRenderBudget,
  selectRenderBudget,
  shouldDegradeRenderBudget,
  shouldRestoreRenderBudget,
  visualScaleForQuality,
  type FramePressure,
  type RenderBudget,
  type RenderEnvironment,
} from './pitch-canvas/render-budget';
import {
  contactFrameFor,
  releaseDelayFramesFor,
  shouldEmitContactCue,
  shouldEmitSetupCue,
} from './pitch-canvas/cue-timing';
import { PENALTY_SOURCE_X, SET_PIECE_SETUP_FRAMES, setPiecePlayerTarget, stageSetPieceActor } from './pitch-canvas/set-pieces';
import { mountPitchRuntime } from './pitch-canvas/runtime';
import { playbackMotionRate, routineBeatHoldMs, type PlaybackMode } from './match-live/playback-mode';
import { isWaitingForEvent, shouldHoldClock } from './pitch-canvas/playback-gates';
import {
  decayBallLiftCarry,
  LIFT_CARRY_FLOOR,
} from './pitch-canvas/physics';
import {
  createRenderMetricsTracker,
  EMPTY_RENDER_METRICS,
  type RenderMetricsSnapshot,
} from './pitch-canvas/render-metrics';

/**
 * Portrait framing for phones held upright.
 *
 * A 105 x 68 m pitch squeezed across a 390 px-wide landscape canvas leaves
 * 3.2 px per metre — measured on device, an 8.7 px player body and a 4.9 px
 * jersey number, which is not small but unreadable. Turning the pitch a
 * quarter turn lets the full pitch run down the screen's long axis instead:
 * 5.7 px per metre, nothing cropped, and every marker 1.77x larger.
 */
const PORTRAIT_MAX_VIEWPORT_WIDTH = 560;

/**
 * Below this the viewport-height cap on the canvas shrinks a portrait pitch
 * past what the landscape letterbox already delivered. Measured at 320x568:
 * 1.9 px per metre portrait against 2.8 landscape, because the surrounding
 * chrome claims roughly 260 px of a 568 px screen either way. The crossover
 * sits near 760 px, where portrait reaches 3.7 px per metre against 3.6.
 */
const PORTRAIT_MIN_VIEWPORT_HEIGHT = 760;

function resolvePitchOrientation(): PitchOrientation {
  if (typeof window === 'undefined') return 'landscape';
  const { innerWidth, innerHeight } = window;
  if (innerWidth > PORTRAIT_MAX_VIEWPORT_WIDTH) return 'landscape';
  if (innerHeight <= innerWidth) return 'landscape';
  if (innerHeight < PORTRAIT_MIN_VIEWPORT_HEIGHT) return 'landscape';
  return 'portrait';
}

/**
 * Screen-space headroom a nameplate needs above its player, in logical canvas
 * units: the box is drawn 11 units up and its ascent reaches 7 beyond that.
 */
const LABEL_SCREEN_TOP_MARGIN = 20;

/**
 * Decide which side of a player their nameplate goes on.
 *
 * This has to be answered in screen space. The draw-time guard inside
 * `drawPlayer` works in drawing coordinates, and the portrait rotation maps
 * drawing y onto the screen's horizontal axis, so it could not see a player
 * pushed against the top edge at all — which is precisely where a portrait
 * pitch puts the attacking goal, making the scorer's name the first casualty.
 */
function resolveLabelPlacement(
  ground: { x: number; y: number },
  W: number, H: number,
  transform: ReturnType<typeof applyCameraShake>,
): 'above' | 'below' {
  const screen = cameraPointToScreen(ground.x, ground.y, W, H, transform);
  return screen.y < LABEL_SCREEN_TOP_MARGIN ? 'below' : 'above';
}

interface Props {
  minute: number;
  maxMinute: number;
  homeColor: string;
  awayColor: string;
  homeTeamId: string;
  awayTeamId: string;
  homeShortName: string;
  awayShortName: string;
  /** Neutral venues carry neither club's ground. See venue-identity.ts. */
  isNeutralVenue?: boolean;
  /** World Cup host. Buys atmosphere, not a home match. */
  hostTeamId?: string;
  flashEvent: MatchEvent | null;
  allEvents: MatchEvent[];
  /**
   * How many events the playback has committed.
   *
   * The scoreboard on the stadium screen is cut from this rather than from
   * the match minute, so it moves at the instant the ball crosses the line
   * — the same instant the scoreboard in the page chrome moves. Slicing by
   * minute had the two disagreeing for six to ten seconds on every goal,
   * with both numbers on screen at once.
   */
  consumedEventCount: number;
  /**
   * The routine beat landing on the current minute, if the mode plays one.
   * Only a foul uses it: it is the one beat that stops the match.
   */
  routineBeat?: RoutineBeat | null;
  homeMatchday?: MatchdaySnapshot;
  awayMatchday?: MatchdaySnapshot;
  finished: boolean;
  halftime: boolean;
  breakLabel?: { label: string; sublabel: string };
  active: boolean;
  playbackMode: PlaybackMode;
  shootout?: boolean;
  possession?: [number, number];
  featuredPlayerIds?: readonly string[];
  homeApproach?: MatchApproach;
  awayApproach?: MatchApproach;
  onPlaybackHoldChange?: (holding: boolean) => void;
  onPlaybackAvailabilityChange?: (available: boolean) => void;
  onPresentationCue?: (cue: MatchPresentationCue) => void;
  onBallTouch?: (cue: MatchBallTouchCue) => void;
  onPresentationAtmosphereChange?: (snapshot: MatchPresentationAtmosphere) => void;
}

interface PitchDebugState {
  coordinateSystem: string;
  minute: number;
  playbackMode: PlaybackMode;
  phase: 'passing' | 'holding' | 'shooting';
  attackingSide: 'home' | 'away';
  event: ({
    type: MatchEvent['type'];
    outcome: SceneOutcome;
    target: { x: number; y: number };
  } & EventActors) | null;
  atmosphere: MatchPresentationAtmosphere;
  ball: { x: number; y: number; elevation: number };
  camera: { focusX: number; focusY: number; zoom: number };
  /** Which broadcast rig the frame is shot on; `camera` above is the parked legacy pan and zoom. */
  rig: string;
  /** Where that rig is pointed along the pitch length, 0..1. */
  viewCenterX: number;
  /** The frame is the wait between two kicks of a penalty shootout. */
  shootoutBreak: boolean;
  /** No kick is playing, so the renderer is holding the frame rather than loading open play. */
  shootoutHold: boolean;
  /** Key of the shootout kick whose two men are on the pitch, or null. */
  shootoutScene: string | null;
  ballHolderId: string | null;
  lastTouchPlayerId: string | null;
  playback: {
    holdingClock: boolean;
    sceneMinute: number | null;
    queuedScenes: number;
  };
  /** What the picture is doing to the goal and the stand this frame. */
  impact: {
    goalShakeFrames: number;
    crowdPulse: number;
  };
  /** The staging that is not the ball: the referee, a challenge, a walk. */
  staging: {
    referee: { x: number; y: number };
    challenge: { challengerIndex: number; tackledIndex: number | null; frames: number } | null;
    walking: Array<{ stateIndex: number; kind: 'leaving' | 'arriving'; frames: number; maxFrames: number; x: number; y: number }>;
  };
  formations: {
    home: { formation: CoachFormation; approach: MatchApproach };
    away: { formation: CoachFormation; approach: MatchApproach };
  };
  action: {
    kind: PassPhase['kind'];
    setPiece?: PassPhase['setPiece'];
    restart?: PassPhase['restart'];
    pattern?: PassPhase['pattern'];
    stage?: PassPhase['stage'];
    passerIdx: number;
    receiverIdx: number;
    sourceOverride?: { x: number; y: number };
    targetOverride?: { x: number; y: number };
    progress: number;
  } | null;
  homeOnField: Array<{ id: string; number: number; slot: number; x: number; y: number; featured: boolean }>;
  awayOnField: Array<{ id: string; number: number; slot: number; x: number; y: number; featured: boolean }>;
  rendering: RenderMetricsSnapshot & {
    active: boolean;
    pauseReason: 'none' | 'hidden' | 'covered' | 'paused' | 'break' | 'completed';
    quality: RenderBudget['quality'];
    dpr: number;
    particleCount: number;
    particleCap: number;
  };
}

type PitchDebugWindow = Window & {
  render_game_to_text?: () => string;
  advanceTime?: (milliseconds: number) => void;
};

function slotForPlayer(roster: PitchRosterPlayer[], playerId?: string): number | undefined {
  return playerId ? roster.find(player => player.playerId === playerId)?.slotIndex : undefined;
}

function nearestPlayerSlot(
  roster: PitchRosterPlayer[],
  playerPositions: PlayerState[],
  offset: number,
  x: number,
  y: number,
): number {
  const nearest = roster.reduce<PitchRosterPlayer | undefined>((best, player) => {
    if (!best) return player;
    const position = playerPositions[offset + player.slotIndex];
    const bestPosition = playerPositions[offset + best.slotIndex];
    return Math.hypot(position.x - x, position.y - y)
      < Math.hypot(bestPosition.x - x, bestPosition.y - y)
      ? player
      : best;
  }, undefined);
  return nearest?.slotIndex ?? 6;
}

function sequenceOptionsForScene(
  scene: EventScene,
  events: MatchEvent[],
  homeRoster: PitchRosterPlayer[],
  awayRoster: PitchRosterPlayer[],
  homePossessionShare: number,
  homeFormation: CoachFormation,
  awayFormation: CoachFormation,
  homeApproach: MatchApproach,
  awayApproach: MatchApproach,
  continuity?: { source: { x: number; y: number }; startingPlayerIdx: number; transition?: boolean },
  playerPositions?: ReadonlyArray<{ x: number; y: number }>,
): SequenceOptions {
  const actors = actorsForEvent(scene.event, events);
  const attackingRoster = scene.attackingHome ? homeRoster : awayRoster;
  const origin = playOriginForEvent(scene.event);
  const setPiece = isSetPieceOrigin(origin) ? origin : undefined;
  const eventActorSlot = slotForPlayer(attackingRoster, actors.attackerId);
  return {
    attackingHome: scene.attackingHome,
    forceShot: scene.outcome !== 'delivery',
    setPiece,
    setPieceSide: scene.event.setPiece?.side,
    setPieceDelivery: scene.event.setPiece?.delivery,
    shooterIdx: scene.outcome === 'delivery' ? undefined : eventActorSlot,
    creatorIdx: scene.outcome === 'delivery'
      ? eventActorSlot
      : slotForPlayer(attackingRoster, actors.creatorId),
    chanceStyle: origin === 'counter' ? 'through_ball' : undefined,
    ...(!setPiece && continuity ? {
      sourceOverride: continuity.source,
      startingPlayerIdx: continuity.startingPlayerIdx,
      transition: continuity.transition,
    } : {}),
    homePossessionShare,
    homeFormation,
    awayFormation,
    homeApproach,
    awayApproach,
    // A directed attack is built from where the players actually are. Without
    // this the route is planned against formation slots, and the receiver of
    // a pass can be twenty metres from the ball when it is played to them.
    playerPositions,
  };
}

const FIXED_FRAME_MS = 1000 / 60;

/** How long a goal frame rattles, in 60 fps frames. */
const GOAL_FRAME_SHAKE_FRAMES = 22;
/** Peak displacement of that rattle, in drawing pixels. */
const GOAL_FRAME_SHAKE_PX = 2.4;
/** A ball off the post is a smaller hit than a ball in the net. */
const WOODWORK_SHAKE_FRAMES = 16;
const WOODWORK_SHAKE_PX = 1.8;

/**
 * A referee, in the black most of them wear.
 *
 * He is the one figure on the pitch who belongs to neither side, so he gets
 * no shirt number, no nameplate and no kit pattern — and a colour neither
 * side can be wearing.
 */
const REFEREE_KIT_COLOR = '#111827';

/** Frames a walking figure takes to fade in or out, at 60 fps. */
const BEAT_WALK_FADE_FRAMES = 24;

/** State indices the roster must not draw, when nobody is walking. */
const NO_HIDDEN_INDICES: ReadonlySet<number> = new Set();

/**
 * How dangerous the wait between two shootout kicks reads.
 *
 * A penalty is worth 1 while it is being struck, and the soundscape reacts to
 * `danger` crossing 0.72 — that crossing is the crowd noise burst, and it is
 * the only thing `danger` still drives once a shootout has pinned the bed. So
 * the wait has to sit clearly below it: tense enough that the stands are not
 * silent, far enough down that the burst belongs to the kick and not to the
 * walk up to it.
 */
const SHOOTOUT_WAIT_DANGER = 0.45;

interface BeatWalkFigure {
  stateIndex: number;
  /** Which way he is going, which is also what tells two walks apart. */
  kind: 'leaving' | 'arriving';
  /**
   * Skin, hair and stride phase all derive from this. A player coming off
   * gets one of his own, so he is not a copy of the substitute who has
   * already taken his slot.
   */
  seed: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** An arriving substitute walks toward wherever his slot is now. */
  followState: boolean;
  frames: number;
  maxFrames: number;
  stridePhase: number;
  teamSide: 'home' | 'away';
  playerNumber: number;
  isKeeper: boolean;
  /** The roster still lists him, so it must not draw him a second time. */
  hideRoster: boolean;
  /** A sent-off player stays hidden until the roster drops him. */
  keepWhileActive: boolean;
}

function PitchCanvas(props: Props) {
  const {
    minute, maxMinute, homeColor, awayColor, homeTeamId, awayTeamId, flashEvent, allEvents,
    consumedEventCount,
    routineBeat = null,
    homeShortName, awayShortName, isNeutralVenue = false, hostTeamId,
    homeMatchday, awayMatchday, halftime, breakLabel, finished, active, playbackMode, shootout = false,
    possession = [50, 50], featuredPlayerIds = [], homeApproach = 'balanced', awayApproach = 'balanced',
    onPlaybackHoldChange, onPlaybackAvailabilityChange, onPresentationCue, onBallTouch, onPresentationAtmosphereChange,
  } = props;

  const homeFormation: CoachFormation = homeMatchday?.formation ?? '4-3-3';
  const awayFormation: CoachFormation = awayMatchday?.formation ?? '4-3-3';
  const formationLayouts = useMemo(() => ({
    home: getTacticalFormationSlots(homeFormation, homeApproach),
    away: getTacticalFormationSlots(awayFormation, awayApproach),
  }), [awayApproach, awayFormation, homeApproach, homeFormation]);
  const featuredPlayerIdSet = useMemo(() => new Set(featuredPlayerIds), [featuredPlayerIds]);

  // The kit borrows the crest's background pattern, so a club's shirt and its
  // badge always agree, and two clubs that share a colour still read apart.
  const homeKitPattern = useMemo(
    () => teamBadgeParts(homeTeamId, homeShortName).patternIndex,
    [homeShortName, homeTeamId],
  );
  const awayKitPattern = useMemo(
    () => teamBadgeParts(awayTeamId, awayShortName).patternIndex,
    [awayShortName, awayTeamId],
  );
  const homeCrest = useMemo(
    () => ({ teamId: homeTeamId, shortName: homeShortName, color: homeColor }),
    [homeColor, homeShortName, homeTeamId],
  );
  const awayCrest = useMemo(
    () => ({ teamId: awayTeamId, shortName: awayShortName, color: awayColor }),
    [awayColor, awayShortName, awayTeamId],
  );
  const venue = useMemo(
    () => venueIdentity({
      isNeutralVenue,
      hostTeamId,
      homeTeamId,
      awayTeamId,
      homeCrest,
      awayCrest,
      seatBlocks: SEAT_BLOCKS,
    }),
    [awayCrest, awayTeamId, homeCrest, homeTeamId, hostTeamId, isNeutralVenue],
  );
  const liveScore = useMemo(
    () => scoreAfterEvents(allEvents, homeTeamId, consumedEventCount),
    [allEvents, consumedEventCount, homeTeamId],
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(0);
  const ballPos = useRef({ x: 0.5, y: 0.5 });
  const ballHistory = useRef<{ x: number; y: number; size: number }[]>([]);
  /** Eased trail strength, so a ball that accelerates does not pop a trail on. */
  const trailGainRef = useRef(0);
  const postShotRestingBallRef = useRef<{ x: number; y: number } | null>(null);
  const cameraRef = useRef<BroadcastCameraState>({
    focusX: LOGICAL_PITCH_WIDTH / 2,
    focusY: LOGICAL_PITCH_HEIGHT / 2,
    zoom: 1,
  });
  // Broadcast rig state. The rig id is what the cut keys off; the eased centre
  // is the only part of the camera that moves continuously.
  const viewRigIdRef = useRef<CameraRigId>('tactical');
  /**
   * Which end the tight camera is pointed at, so a change of ends can cut.
   *
   * The lens alone is not the whole shot: a 2.45x camera on the left goal and
   * the same camera on the right one are two different pictures, and between
   * two shootout kicks the camera has to arrive at the next kick's goal rather
   * than pan across the whole pitch to reach it.
   */
  const viewRigEndRef = useRef<'left' | 'right' | 'none'>('none');
  const viewCenterXRef = useRef(0.5);
  /** Frames of quiet the director has been free to move the camera for. */
  const idleFramesRef = useRef(0);
  /** Match minute that quiet stretch began at; fixes the cruise rotation. */
  const idleStartMinuteRef = useRef(0);
  /** Whether the tight camera owns the shot, so its release can lag. */
  const shotLensRef = useRef(INITIAL_SHOT_LENS);
  /**
   * Latched the moment a shot starts and released when its outcome clears.
   *
   * Without it the moment fell back to open play in the gap between the
   * shot landing and the outcome frame starting, so every shot cut to the
   * main camera and straight back to the tight one.
   */
  const shotCameraRef = useRef(false);
  /** The whistle currently holding the match still, if any. */
  const stoppageRef = useRef<{ plan: StoppagePlan; frame: number } | null>(null);
  const attackingRightRef = useRef(true);
  const viewRef = useRef<BroadcastView | null>(null);
  const goalCelebFrame = useRef(0);
  const goalCelebColor = useRef('#facc15'); // team color of most recent goal — for ring tinting
  const goalCelebRightSide = useRef(true); // which goal mouth the celebration is anchored to
  const goalCelebScoringHome = useRef(true); // which side scored, read from the event itself
  const cameraShakeRef = useRef(0);
  const cameraShakeMax = useRef(35); // remember peak so attenuation is correct
  const flashWhiteRef = useRef(0);
  const shotOutcomeFrameRef = useRef(0);
  const shotOutcomeRef = useRef<Exclude<ShotOutcome, 'goal'>>('save');
  const shotOutcomeTargetRef = useRef({ x: 0, y: 0 });
  const shotOutcomeAttackingHomeRef = useRef(true);
  const shotOutcomeSeedRef = useRef(0);
  const shotOutcomeHeldRef = useRef(false);
  /**
   * The result came off the frame, as the match data says it did.
   *
   * Only a penalty shootout records a woodwork hit. A miss in open play can
   * finish just outside a post, but it has no such fact, so it may not ring
   * the frame or come back off it — the picture would be claiming a contact
   * the result never recorded.
   */
  const shotOutcomeWoodworkRef = useRef(false);
  const particlesRef = useRef<Particle[]>([]);
  const pendingImpactSceneRef = useRef<EventScene | null>(null);
  /** The card or substitution currently being shown, if any. */
  const beatSceneRef = useRef<EventScene | null>(null);
  const beatFrameRef = useRef(0);
  /**
   * How far the stand is on its feet for something that is not the ball.
   * Eased rather than set, so a beat starting does not pop the whole tier.
   */
  const crowdPulseRef = useRef(0);
  /** The goal frame currently ringing, if any. */
  const goalShakeRef = useRef<{ end: 0 | 1; frames: number; maxFrames: number; strengthPx: number } | null>(null);
  /** Which shot result has already rung the woodwork, so it rings once. */
  const woodworkRungKeyRef = useRef('');
  /** Where the referee is standing, once a frame has put him somewhere. */
  const refereeRef = useRef<{ x: number; y: number } | null>(null);
  const refereeStrideRef = useRef(0);
  /** The two bodies a turnover belongs to, while the challenge is drawn. */
  const challengeRef = useRef<{ challengerIndex: number; tackledIndex: number | null; frames: number } | null>(null);
  /** Players walking on and off, staged by a card or a substitution beat. */
  const beatWalkRef = useRef<BeatWalkFigure[]>([]);
  const triggeredImpactKeyRef = useRef<string | null>(null);
  const emittedPresentationCueIdsRef = useRef(new Set<string>());
  const lastAtmosphereRef = useRef<MatchPresentationAtmosphere & { frame: number }>({
    danger: -1,
    attackingHome: true,
    inFlight: false,
    frame: -100,
  });
  /**
   * The atmosphere as computed this frame, for the renderer only.
   *
   * `lastAtmosphereRef` is throttled to a 0.08 change or twelve frames because
   * it feeds a React callback, but the grade, the stand brightness and the
   * tension curve are continuous functions of it. Reading the throttled copy
   * made all three move in steps, and the write happens after they are read,
   * so every frame was a step behind as well.
   */
  const renderAtmosphereRef = useRef<MatchPresentationAtmosphere>({
    danger: 0,
    attackingHome: true,
    inFlight: false,
  });
  const wakeRenderLoopRef = useRef<() => void>(() => undefined);

  // Per-player live positions (smoothed) — 22 players (11 home + 11 away)
  const playerPosRef = useRef<PlayerState[]>(
    Array.from({ length: 22 }, (_, i) => {
      const isHome = i < 11;
      const base = (isHome ? formationLayouts.home : formationLayouts.away)[i % 11];
      return {
        x: isHome ? base.x : 1 - base.x,
        y: base.y,
        vx: 0,
        vy: 0,
        sprintT: 0,
      };
    }),
  );

  // Sequence state
  const sequenceRef = useRef<PassPhase[]>([]);
  const phaseIdxRef = useRef(0);
  const phaseFrameRef = useRef(0);
  const phaseStateRef = useRef<'passing' | 'holding' | 'shooting'>('passing');
  const sequenceSeedRef = useRef(0);
  const activeSceneKeyRef = useRef<string | null>(null);
  const sequenceSceneRef = useRef<EventScene | null>(null);
  /**
   * The shootout kick that was played last.
   *
   * Nothing replaces a kick once its sequence has run out, so the slot keeps
   * pointing at it — but a beat or the next kick can still take the slot, and
   * the outcome and the celebration have to keep reading the kick they belong
   * to rather than whatever happens to be loaded now.
   */
  const lastShootoutSceneRef = useRef<EventScene | null>(null);
  /**
   * How many scenes the queue holds before the oldest is dropped.
   *
   * Sized to clear a busy minute rather than to bound memory: the played
   * set stops anything being queued twice, so the queue only ever holds one
   * minute's scenes, and dropping one of those loses an event the scoreline
   * has already counted.
   */
  const QUEUED_SCENE_CAP = 8;
  const queuedScenesRef = useRef<EventScene[]>([]);
  /** Scenes already played, so a minute holding two shots plays each once. */
  const playedSceneKeysRef = useRef<Set<string>>(new Set());
  /** Slots whose player is on the pitch, for the ball layer to respect. */
  const activeIndicesRef = useRef<ReadonlySet<number> | null>(null);
  const ballSourceRef = useRef({ x: 0.5, y: 0.5 });
  const ballArcLiftRef = useRef(0);
  /**
   * Height the ball still had when the sequence under it was replaced.
   *
   * A pass cut out at the top of its arc used to drop to the grass in a single
   * frame, because the new sequence starts with the ball at the interceptor's
   * feet and no lift of its own. That one-frame drop was the most visible cut
   * in a match, and it landed exactly on the turnovers the viewer is watching.
   */
  const ballLiftCarryRef = useRef(0);
  const interceptedRef = useRef(false);
  const tacticalAssignmentsRef = useRef<TacticalAssignments | null>(null);
  const tacticalAssignmentKeyRef = useRef('');
  const playbackHoldRef = useRef(false);
  const ballSpinRef = useRef(0);
  /**
   * Per-player stride cycle, integrated at the rate that player's own pace
   * asks for. It lives here rather than being derived from the frame counter
   * because cadence depends on speed and speed changes every frame, so
   * `frame * rate(speed)` would snap the legs to a new place on every change.
   */
  const stridePhaseRef = useRef<number[]>([]);
  /** Id of the last open-play strike reported, so a replayed frame cannot double it. */
  const lastBallTouchIdRef = useRef('');
  /**
   * Wall-clock animation time, in 60 fps frames.
   *
   * Everything that is a function of time rather than of the render cadence
   * reads this instead of the frame counter. A stride, a shake, a trail sample
   * and a pulse all used to advance once per rendered frame, so the moment the
   * budget dropped to 30 fps they all slowed to half speed together — on the
   * machine that could least afford to look wrong.
   */
  const animClockRef = useRef(0);
  /** Trail sampling is a period, not a frame index, so it needs its own clock. */
  const trailClockRef = useRef(0);
  const lastTrailPushRef = useRef(0);
  const lastTrailShiftRef = useRef(0);
  const debugStateRef = useRef<PitchDebugState>({
    coordinateSystem: 'normalized pitch: origin top-left, x right, y down',
    minute,
    playbackMode,
    phase: 'passing',
    attackingSide: 'home',
    event: null,
    atmosphere: { danger: 0, attackingHome: true, inFlight: false },
    ball: { x: 0.5, y: 0.5, elevation: 0 },
    camera: { focusX: 0.5, focusY: 0.5, zoom: 1 },
    rig: 'tactical',
    viewCenterX: 0.5,
    shootoutBreak: false,
    shootoutHold: false,
    shootoutScene: null,
    ballHolderId: null,
    lastTouchPlayerId: null,
    playback: { holdingClock: false, sceneMinute: null, queuedScenes: 0 },
    impact: { goalShakeFrames: 0, crowdPulse: 0 },
    staging: { referee: { x: 0.5, y: 0.5 }, challenge: null, walking: [] },
    formations: {
      home: { formation: homeFormation, approach: homeApproach },
      away: { formation: awayFormation, approach: awayApproach },
    },
    action: null,
    homeOnField: [],
    awayOnField: [],
    rendering: {
      active: true,
      pauseReason: 'none',
      quality: 'full',
      dpr: 1,
      particleCount: 0,
      particleCap: 350,
      ...EMPTY_RENDER_METRICS,
    },
  });

  /**
   * The frame loop used to rebuild the whole debug snapshot — two maps over
   * twenty-two players and a few dozen fields — on every rendered frame, for
   * a reader that only exists while something is driving the page. The loop
   * now hands over a builder and `render_game_to_text` calls it, so a normal
   * viewer pays one closure per frame instead of twenty-two objects.
   */
  const debugFrameBuilderRef = useRef<(() => PitchDebugState) | null>(null);

  const eventScene = useMemo(() => {
    // Shootout kicks start after minute 120. Do not preload one while extra
    // time is still being rendered with the full outfield shape.
    const stageEvents = shootout
      ? allEvents
      : allEvents.filter(event => event.minute <= maxMinute);
    return findEventScene(stageEvents, minute, homeTeamId, flashEvent);
  }, [allEvents, flashEvent, homeTeamId, maxMinute, minute, shootout]);

  /**
   * Every scene this minute can show, best first.
   *
   * A minute can carry more than one shot and the scoreline counts all of
   * them, so the ones behind the first are queued rather than dropped —
   * which is how a minute where the ball went in came to be drawn as the
   * miss beside it. The frame loop drains the queue one scene at a time.
   */
  const minuteScenes = useMemo(() => {
    const stageEvents = shootout
      ? allEvents
      : allEvents.filter(event => event.minute <= maxMinute);
    return findEventScenes(stageEvents, minute, homeTeamId, flashEvent);
  }, [allEvents, flashEvent, homeTeamId, maxMinute, minute, shootout]);

  /**
   * Every shootout kick, in the order they are taken, as scenes.
   *
   * The queue only ever holds the minute that is playing, so for most of the
   * wait between two kicks it is empty and the camera has nothing to read the
   * next kick's end from. The match data has it, and `shootout-camera.ts` is
   * where that lookup lives so it can be tested without a canvas.
   */
  const shootoutKickScenes = useMemo(() => (
    shootout ? shootoutKickScenesFor(allEvents, homeTeamId) : []
  ), [allEvents, homeTeamId, shootout]);

  useEffect(() => {
    for (const scene of minuteScenes) {
      if (playedSceneKeysRef.current.has(scene.key)) continue;
      if (activeSceneKeyRef.current === scene.key) continue;
      if (queuedScenesRef.current.some(queued => queued.key === scene.key)) continue;
      queuedScenesRef.current.push(scene);
      // The cap has to clear a whole minute's worth of scenes. At three, a
      // minute carrying four events pushed the first one straight back off
      // the queue, and nothing ever played it — the scoreboard counted the
      // goal and the picture never showed it.
      if (queuedScenesRef.current.length > QUEUED_SCENE_CAP) queuedScenesRef.current.shift();
    }
  }, [minuteScenes]);
  const homeRoster = useMemo(() => buildPitchRoster(homeMatchday), [homeMatchday]);
  const awayRoster = useMemo(() => buildPitchRoster(awayMatchday), [awayMatchday]);

  const targetShift = useMemo(() => {
    if (eventScene) return eventScene.attackingHome ? 0.055 : -0.055;
    return clamp((possession[0] - 50) / 50 * 0.025, -0.025, 0.025);
  }, [eventScene, possession]);

  const shiftRef = useRef(0);

  // Live snapshot of props for the long-running rAF loop to read from.
  // Avoids restarting the rAF chain on every minute / flashEvent change.
  const liveRef = useRef({
    minute, maxMinute, homeColor, awayColor, homeTeamId, allEvents, routineBeat, halftime, breakLabel, finished, active, targetShift,
    eventScene, flashEvent, homeRoster, awayRoster, playbackMode, shootout, possession,
    homeFormation, awayFormation, homeApproach, awayApproach, formationLayouts, featuredPlayerIdSet,
    homeCrest, awayCrest, homeKitPattern, awayKitPattern, liveScore, venue, shootoutKickScenes,
    onPlaybackHoldChange, onPlaybackAvailabilityChange, onPresentationCue, onBallTouch, onPresentationAtmosphereChange,
  });
  useEffect(() => {
    liveRef.current = {
      minute, maxMinute, homeColor, awayColor, homeTeamId, allEvents, routineBeat, halftime, breakLabel, finished, active, targetShift,
      eventScene, flashEvent, homeRoster, awayRoster, playbackMode, shootout, possession,
      homeFormation, awayFormation, homeApproach, awayApproach, formationLayouts, featuredPlayerIdSet,
      homeCrest, awayCrest, homeKitPattern, awayKitPattern, liveScore, venue, shootoutKickScenes,
      onPlaybackHoldChange, onPlaybackAvailabilityChange, onPresentationCue, onBallTouch, onPresentationAtmosphereChange,
    };
    wakeRenderLoopRef.current();
  }, [
    minute, maxMinute, homeColor, awayColor, homeTeamId, allEvents, routineBeat, halftime, breakLabel, finished, active,
    targetShift, eventScene, flashEvent, homeRoster, awayRoster, playbackMode, shootout, possession,
    homeFormation, awayFormation, homeApproach, awayApproach, formationLayouts, featuredPlayerIdSet,
    homeCrest, awayCrest, homeKitPattern, awayKitPattern, liveScore, venue, shootoutKickScenes,
    onPlaybackHoldChange, onPlaybackAvailabilityChange, onPresentationCue, onBallTouch, onPresentationAtmosphereChange,
  ]);

  useEffect(() => () => {
    playbackHoldRef.current = false;
    onPlaybackHoldChange?.(false);
  }, [onPlaybackHoldChange]);

  useEffect(() => {
    const debugWindow = window as PitchDebugWindow;
    const renderState = () => JSON.stringify(
      debugFrameBuilderRef.current ? debugFrameBuilderRef.current() : debugStateRef.current,
    );
    debugWindow.render_game_to_text = renderState;
    return () => {
      if (debugWindow.render_game_to_text === renderState) delete debugWindow.render_game_to_text;
    };
  }, []);

  // Queue the event impact. The rAF loop triggers it only when the directed
  // sequence's final shot reaches the goal, keeping ball and feedback aligned.
  useEffect(() => {
    if (!flashEvent) return;
    const eventIndex = allEvents.indexOf(flashEvent);
    const scene = sceneForEvent(flashEvent, homeTeamId, eventIndex >= 0 ? eventIndex : undefined);
    if (!scene || scene.outcome === 'delivery' || triggeredImpactKeyRef.current === scene.key) return;
    pendingImpactSceneRef.current = scene;
  }, [allEvents, flashEvent, homeTeamId]);

  // Orientation drives the canvas element's aspect ratio, so it is React
  // state; the render loop reads the ref instead, so a device rotation
  // re-frames the pitch without restarting the loop.
  const [orientation, setOrientation] = useState<PitchOrientation>(resolvePitchOrientation);
  const orientationRef = useRef(orientation);
  const canvasSizeAttr = canvasLogicalSize(orientation);

  useEffect(() => {
    orientationRef.current = orientation;
  }, [orientation]);

  useEffect(() => {
    const sync = () => setOrientation(resolvePitchOrientation());
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  // Main rAF loop — starts once on mount, reads from liveRef. No restarts.
  useEffect(() => {
    const canvasElement = canvasRef.current;
    if (!canvasElement) return;
    const canvas: HTMLCanvasElement = canvasElement;
    const ctx = canvas.getContext('2d')!;
    const W = LOGICAL_PITCH_WIDTH, H = LOGICAL_PITCH_HEIGHT;
    const P = PITCH_PADDING;
    const pitchGeometry = createPitchGeometry(W, H, P);
    const fw = pitchGeometry.fieldWidth, fh = pitchGeometry.fieldHeight;
    // Read once at mount, then kept live: a viewer who turns reduced motion on
    // mid-match used to keep the goal shake, the camera impulse and the stand's
    // flash until the next match, because the preference was only sampled when
    // the loop started.
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const renderEnvironment: RenderEnvironment = {
      cssWidth: canvas.clientWidth || LOGICAL_PITCH_WIDTH,
      devicePixelRatio: window.devicePixelRatio || 1,
      reducedMotion,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory,
    };
    let renderBudget = selectRenderBudget(renderEnvironment);
    // A device sitting on the boundary can degrade and restore repeatedly.
    // After two cycles the downgrade is treated as real and stays put.
    const MAX_DEGRADE_CYCLES = 2;
    let degradeCycles = 0;
    // Eased instead of snapped: a tier change used to resize every marker
    // between two frames, which reads as a glitch rather than a quality change.
    const initialVisualScale = visualScaleForQuality(renderBudget.quality);
    let visualPlayerScale = initialVisualScale.player;
    let visualBallScale = initialVisualScale.ball;
    let currentDpr = 1;
    const renderMetrics = createRenderMetricsTracker();
    // The active roster only changes when the minute or the squad does, but it
    // was rebuilt — two filters, two maps and a Set — on every rendered frame.
    let rosterCache: {
      minute: number;
      homeRoster: PitchRosterPlayer[];
      awayRoster: PitchRosterPlayer[];
      activeHome: PitchRosterPlayer[];
      activeAway: PitchRosterPlayer[];
      activePlayerIndices: Set<number>;
    } | null = null;
    // Emptied each frame rather than reallocated. The draw closures inside it
    // are still per-frame, but the array that holds them is not.
    const drawables: { depth: number; draw: () => void }[] = [];

    function updateRenderingDebug(
      activeNow: boolean,
      pauseReason: PitchDebugState['rendering']['pauseReason'],
    ): void {
      debugStateRef.current.rendering = {
        active: activeNow,
        pauseReason,
        quality: renderBudget.quality,
        dpr: currentDpr,
        particleCount: particlesRef.current.length,
        particleCap: renderBudget.particleCap,
        ...renderMetrics.snapshot(),
      };
    }

    function resizeCanvas(): void {
      // clientWidth is layout-space width and is unaffected by the modal's
      // scale-in transform, so the initial backing buffer reaches full DPR.
      const canvasSize = canvasLogicalSize(orientationRef.current);
      const cssWidth = canvas.clientWidth || canvasSize.width;
      const cssHeight = cssWidth * canvasSize.height / canvasSize.width;
      const dpr = Math.min(window.devicePixelRatio || 1, renderBudget.dprCap);
      currentDpr = dpr;
      const nextWidth = Math.round(cssWidth * dpr);
      const nextHeight = Math.round(cssHeight * dpr);
      if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
        canvas.width = nextWidth;
        canvas.height = nextHeight;
      }
      ctx.setTransform(
        nextWidth / canvasSize.width,
        0,
        0,
        nextHeight / canvasSize.height,
        0,
        0,
      );
      updateRenderingDebug(debugStateRef.current.rendering.active, debugStateRef.current.rendering.pauseReason);
    }

    resizeCanvas();
    const resizeObserver = new ResizeObserver(resizeCanvas);
    resizeObserver.observe(canvas.parentElement ?? canvas);

    /**
     * Follow the motion preference for as long as the match is open.
     *
     * The tier is re-derived rather than patched, because 'reduced' is not a
     * step down from 'full' — it is the tier the preference asks for, with its
     * own backing-store cap. The adaptive downgrade counter starts again so a
     * machine that had degraded is not told it may never restore.
     */
    const handleMotionPreferenceChange = (event: MediaQueryListEvent) => {
      if (event.matches === reducedMotion) return;
      reducedMotion = event.matches;
      renderEnvironment.reducedMotion = reducedMotion;
      renderBudget = selectRenderBudget(renderEnvironment);
      degradeCycles = 0;
      if (reducedMotion) {
        // What is already in flight is stopped rather than left to run out. A
        // shake that began before the preference changed would otherwise keep
        // shaking for its remaining frames, which is precisely what the viewer
        // has just asked to stop — and the flash is eight frames that cannot
        // be taken back once they are on screen.
        goalShakeRef.current = null;
        cameraShakeRef.current = 0;
        flashWhiteRef.current = 0;
        particlesRef.current = [];
        ballHistory.current.length = 0;
        trailGainRef.current = 0;
      } else {
        particlesRef.current = particlesRef.current.slice(-renderBudget.particleCap);
      }
      resizeCanvas();
    };
    motionQuery.addEventListener?.('change', handleMotionPreferenceChange);

    /**
     * Project a flat drawing coordinate through the camera that is live right
     * now. Particle spawns fire from a few places outside the render frame,
     * and they still have to land on the pitch the viewer is looking at.
     */
    function projectDrawingPoint(x: number, y: number): { x: number; y: number } {
      const view = viewRef.current;
      if (!view) return { x, y };
      const point = view.fromDrawing(x, y);
      return { x: point.x, y: point.y };
    }

    /** Same, for a direction: rotated by the camera, magnitude preserved. */
    function projectDrawingVector(
      x: number, y: number, dx: number, dy: number,
    ): { dx: number; dy: number } {
      const length = Math.hypot(dx, dy);
      if (length < 1e-6) return { dx: 0, dy: 0 };
      const from = projectDrawingPoint(x, y);
      const to = projectDrawingPoint(x + dx, y + dy);
      const projectedLength = Math.hypot(to.x - from.x, to.y - from.y);
      if (projectedLength < 1e-6) return { dx, dy };
      const k = length / projectedLength;
      return { dx: (to.x - from.x) * k, dy: (to.y - from.y) * k };
    }

    /** Record one trail sample, already projected so it tracks the camera. */
    function pushBallTrail(bx: number, by: number, arcLift: number): void {
      const view = viewRef.current;
      const ground = view ? view.fromDrawing(bx, by) : { x: bx, y: by, scale: 1 };
      const lift = view ? view.liftPixels(arcLift, ground.scale) : arcLift;
      ballHistory.current.push({
        x: ground.x,
        y: ground.y - lift,
        size: clamp(ground.scale * 1.5, 0.55, 2.2),
      });
      if (ballHistory.current.length > 10) ballHistory.current.shift();
    }

    function addParticles(spawned: Particle[]): void {
      const density = Math.min(1, renderBudget.particleCap / 350);
      const keep = Math.max(1, Math.round(spawned.length * density));
      if (keep >= spawned.length) {
        particlesRef.current.push(...spawned);
      } else {
        const stride = spawned.length / keep;
        for (let index = 0; index < keep; index++) {
          particlesRef.current.push(spawned[Math.floor(index * stride)]);
        }
      }
      if (particlesRef.current.length > renderBudget.particleCap) {
        particlesRef.current = particlesRef.current.slice(-renderBudget.particleCap);
      }
    }

    function presentationCueId(
      scene: EventScene,
      moment: MatchPresentationCue['moment'],
      phaseOrdinal: number,
    ): string {
      return `${scene.key}:${moment}:${moment === 'contact' ? phaseOrdinal : 'scene'}`;
    }

    function hasEmittedPresentationCue(
      scene: EventScene,
      moment: MatchPresentationCue['moment'],
      phaseOrdinal = phaseIdxRef.current,
    ): boolean {
      return emittedPresentationCueIdsRef.current.has(
        presentationCueId(scene, moment, phaseOrdinal),
      );
    }

    function emitPresentationCue(
      scene: EventScene,
      moment: MatchPresentationCue['moment'],
      detail: Pick<MatchPresentationCue, 'action' | 'outcome'> = {},
      phaseOrdinal = phaseIdxRef.current,
    ): void {
      const id = presentationCueId(scene, moment, phaseOrdinal);
      if (emittedPresentationCueIdsRef.current.has(id)) return;
      emittedPresentationCueIdsRef.current.add(id);
      liveRef.current.onPresentationCue?.({
        id,
        moment,
        event: scene.event,
        attackingHome: scene.attackingHome,
        ...detail,
      });
    }

    function recordRenderDuration(duration: number): void {
      renderMetrics.recordRenderDuration(duration);
      updateRenderingDebug(true, 'none');
    }

    function recordFrameInterval(interval: number): void {
      renderMetrics.recordFrameInterval(interval);
      if (renderBudget.quality === 'reduced') return;
      const metrics = renderMetrics.snapshot();
      const pressure: FramePressure = {
        renderedFrames: metrics.renderedFrames,
        consecutiveSlowFrames: metrics.consecutiveSlowFrames,
        consecutiveFastFrames: metrics.consecutiveFastFrames,
        p95FrameIntervalMs: metrics.p95FrameIntervalMs,
        p95RenderMs: metrics.p95RenderMs,
      };
      const debugActive = debugStateRef.current.rendering.active;
      const debugPause = debugStateRef.current.rendering.pauseReason;

      if (renderBudget.quality === 'degraded') {
        if (degradeCycles >= MAX_DEGRADE_CYCLES) return;
        if (!shouldRestoreRenderBudget(pressure)) return;
        renderBudget = restoreRenderBudget(renderBudget, renderEnvironment);
        updateRenderingDebug(debugActive, debugPause);
        return;
      }

      if (!shouldDegradeRenderBudget(pressure)) return;
      degradeCycles++;
      renderBudget = degradeRenderBudget(renderBudget);
      particlesRef.current = particlesRef.current.slice(-renderBudget.particleCap);
      // No resizeCanvas() here: the tier change keeps dprCap, so the backing
      // store and every marker stay exactly where they were.
      updateRenderingDebug(debugActive, debugPause);
    }

    /** Take this frame's carried height and decay what is left of it. */
    function takeLiftCarry(): number {
      const step = decayBallLiftCarry(ballLiftCarryRef.current);
      ballLiftCarryRef.current = step.remaining;
      return step.applied;
    }

    /**
     * Aim the ball at the receiver as they are now, not as the plan assumed.
     *
     * The route is built once when the possession starts; the players keep
     * moving for the whole move. Without this the fifth pass of an attack is
     * aimed at where a player used to be.
     */
    function retargetPhase(phase: PassPhase): PassPhase {
      // Re-aiming reads the live position of whoever the phase names, and a
      // player who has left the pitch still has one: the physics array keeps
      // every slot. Remap first, or a move is re-aimed at a slot with nobody
      // standing in it and the next pass leaves from that patch of grass.
      const aware = offFieldAware([phase], phase.attackingHome)[0] ?? phase;
      const offset = aware.attackingHome ? 0 : 11;
      const live = playerPosRef.current[offset + aware.receiverIdx];
      // A player who has been sent off is not on the pitch to receive a
      // pass. The roster and the drawing layer both know that; the ball
      // layer has to as well, or a move is re-aimed at a slot with nobody
      // standing in it and the next pass leaves from that patch of grass.
      const onField = activeIndicesRef.current;
      const teammates = playerPosRef.current
        .slice(offset, offset + 11)
        .map((entry, index) => (
          onField && !onField.has(offset + index) ? null : { x: entry.x, y: entry.y }
        ));
      const ball = {
        x: clamp((ballPos.current.x - P) / fw, 0.03, 0.97),
        y: clamp((ballPos.current.y - P) / fh, 0.05, 0.95),
      };
      return retargetPassToReceiver(
        aware,
        live ? { x: live.x, y: live.y } : null,
        { teammates, ball },
      );
    }

    /**
     * Keep a generated move away from slots whose player has left the pitch.
     *
     * A route is picked from formation slots and live positions, and neither
     * of those knows about a red card: a sent-off player keeps their slot in
     * both. The passes the event names keep their players — those are facts.
     */
    function offFieldAware(phases: PassPhase[], attackingHome: boolean): PassPhase[] {
      const active = activeIndicesRef.current;
      if (!active) return phases;
      const offset = attackingHome ? 0 : 11;
      const offField = new Set<number>();
      for (let slot = 0; slot < 11; slot++) {
        if (!active.has(offset + slot)) offField.add(slot);
      }
      if (offField.size === 0) return phases;
      const layout = attackingHome
        ? liveRef.current.formationLayouts.home
        : liveRef.current.formationLayouts.away;
      return rerouteOffFieldPhases(phases, offField, layout, playerPosRef.current);
    }

    function loadSequence(phases: PassPhase[], seed: number): void {
      // Every route enters the pitch through here, so this is the one place
      // that has to know who is still on it. Two of the four callers used to
      // filter and two did not, and the unfiltered ones — a possession rolling
      // on and a turnover — put the ball back on a player who had been sent
      // off forty minutes earlier: 144 frames of a real replay aimed at the
      // slot a 31st-minute red card had emptied.
      const aware = offFieldAware(phases, phases[0]?.attackingHome ?? true);
      // A sequence can be replaced while the ball is still in the air: a pass
      // cut out, a scene resolving into a restart. Carry the height it had and
      // let it settle rather than dropping it between one frame and the next.
      if (ballArcLiftRef.current > LIFT_CARRY_FLOOR) {
        ballLiftCarryRef.current = ballArcLiftRef.current;
      }
      sequenceSeedRef.current = seed;
      sequenceRef.current = aware;
      phaseIdxRef.current = 0;
      phaseFrameRef.current = 0;
      phaseStateRef.current = aware[0]?.kind === 'shot' ? 'shooting' : 'passing';
      interceptedRef.current = false;
      tacticalAssignmentKeyRef.current = '';
      tacticalAssignmentsRef.current = null;
      const firstPhase = aware[0] ? retargetPhase(aware[0]) : undefined;
      if (!firstPhase) return;
      sequenceRef.current[0] = firstPhase;
      const layout = firstPhase.attackingHome
        ? liveRef.current.formationLayouts.home
        : liveRef.current.formationLayouts.away;
      const { source } = resolvePhasePoints(firstPhase, shiftRef.current, P, fw, fh, layout);
      ballSourceRef.current = source;
      ballPos.current = { ...source };
      // The taker is placed on the ball. The simulation names who took the
      // corner, so that player has to be the one it leaves the foot of and
      // cannot be swapped for someone closer.
      //
      // The other twenty-one are staged just outside their marks and walk the
      // last few metres in. They used to be written straight onto their marks,
      // which moved a whole team tens of metres between two frames. Walking
      // the whole way instead was worse: measured on real replays the average
      // outfield player was still 17-38 m short of their mark when the ball was
      // struck, because the scene a corner follows can be at the far end of the
      // pitch. A dead ball is a cut in a real broadcast, so the team assembles
      // across the cut and the approach that is left is the part worth showing.
      if (firstPhase.setPiece) {
        const takerOffset = firstPhase.attackingHome ? 0 : 11;
        const takerIndex = takerOffset + firstPhase.passerIdx;
        const runUp = setPiecePlayerTarget(
          takerIndex,
          firstPhase.attackingHome,
          layout[firstPhase.passerIdx].role,
          firstPhase,
          layout,
          0,
        );
        const taker = playerPosRef.current[takerIndex];
        if (taker && runUp) {
          taker.x = runUp.x;
          taker.y = runUp.y;
          taker.vx = 0;
          taker.vy = 0;
        }
        for (let i = 0; i < 22; i++) {
          if (i === takerIndex) continue;
          const isHomeTeam = i < 11;
          const formation = isHomeTeam
            ? liveRef.current.formationLayouts.home
            : liveRef.current.formationLayouts.away;
          const role = formation[i % 11].role;
          // Staged to the start of their run, not to the mark: the setup
          // window is when the box assembles, and the run-up is when they go.
          const mark = setPiecePlayerTarget(i, isHomeTeam, role, firstPhase, formation, 1, 0);
          const actor = playerPosRef.current[i];
          if (!mark || !actor) continue;
          const staged = stageSetPieceActor(actor, mark, ROLE_MOTION[role].speed);
          actor.x = staged.x;
          actor.y = staged.y;
          actor.vx = staged.vx;
          actor.vy = staged.vy;
        }
      } else if (firstPhase.restart && firstPhase.sourceOverride) {
        const takerOffset = firstPhase.attackingHome ? 0 : 11;
        const taker = playerPosRef.current[takerOffset + firstPhase.passerIdx];
        taker.x = firstPhase.sourceOverride.x;
        taker.y = firstPhase.sourceOverride.y;
        taker.vx = 0;
        taker.vy = 0;
      }
    }

    function triggerShotImpact(scene: EventScene, currentHomeColor: string, currentAwayColor: string): void {
      if (scene.outcome === 'delivery' || scene.outcome === 'beat') return;
      const targetX = P + scene.target.x * fw;
      const targetY = P + scene.target.y * fh;
      triggeredImpactKeyRef.current = scene.key;
      pendingImpactSceneRef.current = null;
      postShotRestingBallRef.current = null;
      shotOutcomeHeldRef.current = scene.outcome === 'save' && scene.event.type === 'save';
      emitPresentationCue(scene, 'outcome', { outcome: scene.outcome });

      if (scene.outcome === 'goal') {
        goalCelebFrame.current = GOAL_CELEB_MAX_FRAMES;
        // The frame rings as well as the net. A goal that leaves the woodwork
        // perfectly still reads as a sticker; a viewer who asked for less
        // motion gets the net and none of the rattle.
        if (!reducedMotion) {
          goalShakeRef.current = {
            end: scene.attackingHome ? 1 : 0,
            frames: GOAL_FRAME_SHAKE_FRAMES,
            maxFrames: GOAL_FRAME_SHAKE_FRAMES,
            strengthPx: GOAL_FRAME_SHAKE_PX,
          };
        }
        // 18 frames of draw offset is cheap. Gating it on 'full' meant every
        // phone and every 4-core machine never got a goal impact at all, and a
        // degraded match lost it permanently.
        const allowGoalImpulse = !reducedMotion;
        cameraShakeRef.current = allowGoalImpulse ? CAMERA_SHAKE_MAX_FRAMES : 0;
        cameraShakeMax.current = allowGoalImpulse ? CAMERA_SHAKE_MAX_FRAMES : 1;
        // The one effect on this frame that is light rather than motion: a
        // full-frame white wash over eight frames. Everything else here can be
        // shortened after the fact; this cannot, so it does not start at all
        // for a viewer who asked for less motion.
        flashWhiteRef.current = allowGoalImpulse ? FLASH_MAX_FRAMES : 0;
        // Read from the event rather than from the attack direction. The two
        // agree for a goal today, and the celebration should keep following
        // the scorer if that ever stops being true.
        const scoringHome = scene.event.teamId === liveRef.current.homeTeamId;
        const goalColor = scoringHome ? currentHomeColor : currentAwayColor;
        goalCelebColor.current = goalColor;
        goalCelebRightSide.current = scene.attackingHome;
        goalCelebScoringHome.current = scoringHome;
        // The burst is the largest thing that moves on a goal — up to the
        // particle cap, flying the length of the pitch. Under reduced motion
        // the goal is still a goal; it just arrives without the fireworks.
        if (!reducedMotion) {
          const portraitBurst = orientationRef.current === 'portrait';
          const burstAt = projectDrawingPoint(targetX, targetY);
          addParticles(spawnGoalBurst(
            burstAt.x,
            burstAt.y,
            goalColor,
            portraitBurst ? P : H - P,
            scene.seed,
            portraitBurst,
          ));
        }
        return;
      }

      shotOutcomeFrameRef.current = SHOT_OUTCOME_MAX_FRAMES;
      shotOutcomeRef.current = scene.outcome;
      shotOutcomeTargetRef.current = { x: targetX, y: targetY };
      shotOutcomeAttackingHomeRef.current = scene.attackingHome;
      shotOutcomeSeedRef.current = scene.seed;
      shotOutcomeWoodworkRef.current = scene.woodwork === true;
      if (scene.outcome === 'save' || scene.outcome === 'block') {
        const impactAt = projectDrawingPoint(targetX, targetY);
        addParticles(spawnTackleSparks(impactAt.x, impactAt.y, scene.seed + 17));
      }
    }

    // Bootstrap sequence if empty
    if (sequenceRef.current.length === 0) {
      const initialLive = liveRef.current;
      const initialScene = initialLive.eventScene;
      const initialSeed = initialScene?.seed ?? initialLive.minute * 137 + frameRef.current;
      const homePossessionShare = initialLive.possession[0] / 100;
      const generated = generateSequence(initialSeed, initialScene
        ? sequenceOptionsForScene(
          initialScene,
          initialLive.allEvents,
          initialLive.homeRoster,
          initialLive.awayRoster,
          homePossessionShare,
          initialLive.homeFormation,
          initialLive.awayFormation,
          initialLive.homeApproach,
          initialLive.awayApproach,
          undefined,
          playerPosRef.current,
        )
        : {
          playerPositions: playerPosRef.current,
          homePossessionShare,
          homeFormation: initialLive.homeFormation,
          awayFormation: initialLive.awayFormation,
          homeApproach: initialLive.homeApproach,
          awayApproach: initialLive.awayApproach,
        });
      loadSequence(generated.phases, initialSeed);
      activeSceneKeyRef.current = initialScene?.key ?? null;
      sequenceSceneRef.current = initialScene;
    }

    /**
     * Stage the walk a card or a substitution implies.
     *
     * A substitution used to happen between two frames: the outgoing player
     * left the roster and the incoming one was already standing in his slot.
     * The beat that shows the board is the natural place to stage the walk,
     * and the walk outlives the board — a player jogs off in five seconds and
     * the board is only up for under two.
     *
     * Nothing here decides who is on the pitch. The roster already did that;
     * this only decides where the two bodies are drawn while they cross.
     */
    function stageBeatWalk(scene: EventScene): void {
      if (scene.outcome !== 'beat' || !scene.beat) return;
      const live = liveRef.current;
      const roster = scene.attackingHome ? live.homeRoster : live.awayRoster;
      const teamSide: 'home' | 'away' = scene.attackingHome ? 'home' : 'away';
      const active = activePitchPlayers(roster, live.minute, live.maxMinute);
      // The physics array holds twenty-two slots, home first. A roster slot
      // index is not a state index for the away side, and reading it as one
      // walks off a player from the other team.
      const stateOffset = scene.attackingHome ? 0 : 11;
      const boardX = clamp(scene.target.x, 0.08, 0.92);
      const figures: BeatWalkFigure[] = [];
      const leaving = (player: PitchRosterPlayer, hideRoster: boolean): void => {
        const stateIndex = stateOffset + player.slotIndex;
        const state = playerPosRef.current[stateIndex];
        figures.push({
          stateIndex,
          kind: 'leaving',
          seed: 22 + stateIndex,
          from: { x: state.x, y: state.y },
          // The far touchline, a few metres along from the board so the two
          // bodies never end up standing on the same blade of grass.
          to: { x: clamp(boardX + 0.035, 0.04, 0.96), y: 0 },
          followState: false,
          frames: 0,
          maxFrames: BEAT_WALK_LEAVE_FRAMES,
          stridePhase: 0,
          teamSide,
          playerNumber: player.playerNumber,
          isKeeper: player.position === 'GK',
          hideRoster,
          keepWhileActive: hideRoster,
        });
      };
      if (scene.beat === 'substitution') {
        const outgoing = roster.find(player => player.playerId === scene.event.playerOutId);
        const incoming = roster.find(player => player.playerId === scene.event.playerInId);
        // The outgoing player has already left the roster for this minute, so
        // he is an extra figure; the incoming one is in it, so he is drawn in
        // place of the roster figure until the walk has finished.
        if (outgoing) leaving(outgoing, false);
        if (incoming) {
          const stateIndex = stateOffset + incoming.slotIndex;
          figures.push({
            stateIndex,
            kind: 'arriving',
            seed: stateIndex,
            from: { x: clamp(boardX - 0.035, 0.04, 0.96), y: 0 },
            to: { x: 0, y: 0 },
            followState: true,
            frames: 0,
            maxFrames: BEAT_WALK_ARRIVE_FRAMES,
            stridePhase: 0,
            teamSide,
            playerNumber: incoming.playerNumber,
            isKeeper: incoming.position === 'GK',
            hideRoster: true,
            keepWhileActive: false,
          });
        }
      } else if (scene.beat === 'red_card') {
        const dismissed = roster.find(player => player.playerId === scene.event.playerId);
        // A sent-off player is still on the roster for the minute he was shown
        // the card in, so the walk has to hide the roster figure as well.
        if (dismissed) {
          leaving(dismissed, active.some(player => player.playerId === dismissed.playerId));
        }
      }
      if (figures.length > 0) {
        // A second beat can start while the first walk is still running — the
        // clock holds for the board, not for the walk — so these join the
        // figures already crossing rather than replacing them.
        const staged = new Set(figures.map(figure => `${figure.stateIndex}:${figure.kind}`));
        beatWalkRef.current = [
          ...beatWalkRef.current.filter(figure => !staged.has(`${figure.stateIndex}:${figure.kind}`)),
          ...figures,
        ];
      }
    }

    /**
     * Decide which two bodies a turnover belongs to.
     *
     * The turnover is already in the picture as a spray of sparks where the
     * ball was won. What was missing was a body on either side of it. This
     * picks them from geometry the frame already has — a challenger close
     * enough to have reached the ball, and the player who had it close enough
     * to have lost it — and stages nothing when the geometry says no.
     *
     * Possession is not touched: the sequence that follows is built exactly as
     * it was before this existed.
     */
    function stageChallenge(
      winningHome: boolean,
      ballX: number,
      ballY: number,
      previousPhase: PassPhase,
    ): void {
      const live = liveRef.current;
      const winningSide: 'home' | 'away' = winningHome ? 'home' : 'away';
      const candidates: Array<ChallengeCandidate & { stateIndex: number }> = [];
      for (const player of activePitchPlayers(live.homeRoster, live.minute, live.maxMinute)) {
        if (player.position === 'GK') continue;
        const state = playerPosRef.current[player.slotIndex];
        candidates.push({ x: state.x, y: state.y, teamSide: 'home', stateIndex: player.slotIndex });
      }
      for (const player of activePitchPlayers(live.awayRoster, live.minute, live.maxMinute)) {
        if (player.position === 'GK') continue;
        const state = playerPosRef.current[11 + player.slotIndex];
        candidates.push({ x: state.x, y: state.y, teamSide: 'away', stateIndex: 11 + player.slotIndex });
      }
      const holderSlot = phaseStateRef.current === 'holding'
        ? previousPhase.receiverIdx
        : previousPhase.passerIdx;
      const holderStateIndex = (previousPhase.attackingHome ? 0 : 11) + holderSlot;
      const holderCandidate = candidates.findIndex(candidate => candidate.stateIndex === holderStateIndex);
      const plan = pickChallenge({
        ball: { x: ballX, y: ballY },
        players: candidates,
        winningSide,
        previousHolderIndex: holderCandidate >= 0 ? holderCandidate : null,
      });
      challengeRef.current = plan
        ? {
            challengerIndex: candidates[plan.challengerIndex].stateIndex,
            tackledIndex: plan.tackledIndex === null ? null : candidates[plan.tackledIndex].stateIndex,
            frames: CHALLENGE_FRAMES,
          }
        : null;
    }

    function renderFrame() {
      const renderStarted = performance.now();
      frameRef.current++;
      // Every match-tempo counter below advances once per rendered frame, but
      // the render budget drops the cadence from 60 to 30 fps under sustained
      // frame pressure. Without this the whole match plays at half speed on a
      // machine that degraded: a two-pass attack was survivable at 2x, a
      // ten-pass one is not, and a ninety-minute broadcast doubles with it.
      // Tempo is a function of wall-clock time; the cadence only decides how
      // smoothly that time is drawn.
      const frameScale = frameTempoScale(renderBudget.frameStepMs);
      const clock = (animClockRef.current += frameScale);
      // Read live props from ref (no closure capture → no rAF restart on prop change)
      const live = liveRef.current;
      const {
        minute, maxMinute, homeColor, awayColor, halftime, breakLabel: liveBreakLabel, targetShift,
        eventScene, homeRoster, awayRoster, playbackMode: livePlaybackMode, shootout: liveShootout,
        possession: livePossession, homeFormation: liveHomeFormation, awayFormation: liveAwayFormation,
        homeApproach: liveHomeApproach, awayApproach: liveAwayApproach,
        formationLayouts: liveFormationLayouts, featuredPlayerIdSet: liveFeaturedPlayerIds,
        homeCrest, awayCrest, homeKitPattern, awayKitPattern, liveScore, venue, shootoutKickScenes,
      } = live;
      const homePossessionShare = livePossession[0] / 100;

      const activeDirectedPhase = sequenceSceneRef.current
        ? sequenceRef.current[phaseIdxRef.current]
        : undefined;
      const resultPresentationBusy = shotOutcomeFrameRef.current > 30 || goalCelebFrame.current > 50;
      const shouldHoldPlayback = shouldHoldClock({
        active: live.active,
        hasScene: Boolean(sequenceSceneRef.current) || beatFrameRef.current > 0,
        eventMinute: sequenceSceneRef.current?.event.minute ?? 0,
        minute,
        hasActivePhase: Boolean(activeDirectedPhase),
        resultBusy: resultPresentationBusy,
      });
      if (playbackHoldRef.current !== shouldHoldPlayback) {
        playbackHoldRef.current = shouldHoldPlayback;
        live.onPlaybackHoldChange?.(shouldHoldPlayback);
      }
      if (
        eventScene
        && (activeDirectedPhase || resultPresentationBusy)
        && sequenceSceneRef.current?.key !== eventScene.key
        // A scene that has played can never start again, so putting one back in
        // the queue leaves it at the head blocking everything behind it.
        && !playedSceneKeysRef.current.has(eventScene.key)
        && !queuedScenesRef.current.some(scene => scene.key === eventScene.key)
      ) {
        queuedScenesRef.current.push(eventScene);
        if (queuedScenesRef.current.length > QUEUED_SCENE_CAP) queuedScenesRef.current.shift();
      }
      const canStartScene = !activeDirectedPhase && !resultPresentationBusy;
      // Each scene is played once, and a scene whose event the playback is not
      // waiting on must not start: its outcome cue is the only thing that
      // commits the event, so an early start draws a goal the score never
      // counts. scene-start.ts records what v4.84.0 did without this.
      const startDecision = selectSceneToStart({
        queue: queuedScenesRef.current,
        eventScene,
        playedKeys: playedSceneKeysRef.current,
        pendingEvent: live.flashEvent ?? null,
        canStart: canStartScene,
      });
      if (startDecision.dropFromQueue > 0) {
        queuedScenesRef.current.splice(0, startDecision.dropFromQueue);
      }
      const sceneToStart = startDecision.scene;
      // A beat has no ball path, so it never enters the sequence machinery:
      // it takes the frame for its own length and then gets out of the way.
      if (
        sceneToStart && sceneToStart.outcome === 'beat' && sceneToStart.beat
        && activeSceneKeyRef.current !== sceneToStart.key
      ) {
        beatSceneRef.current = sceneToStart;
        beatFrameRef.current = BEAT_MAX_FRAMES;
        stageBeatWalk(sceneToStart);
        activeSceneKeyRef.current = sceneToStart.key;
        playedSceneKeysRef.current.add(sceneToStart.key);
        sequenceSceneRef.current = null;
        emitPresentationCue(sceneToStart, 'outcome', { action: 'beat' });
        queuedScenesRef.current = queuedScenesRef.current.filter(scene => scene.key !== sceneToStart.key);
      } else if (sceneToStart && activeSceneKeyRef.current !== sceneToStart.key) {
        // A new attack replaces any lingering cue from the previous chance.
        shotOutcomeFrameRef.current = 0;
        goalCelebFrame.current = 0;
        flashWhiteRef.current = 0;
        postShotRestingBallRef.current = null;
        shotOutcomeHeldRef.current = false;
        const ballX = clamp((ballPos.current.x - P) / fw, 0.03, 0.97);
        const ballY = clamp((ballPos.current.y - P) / fh, 0.05, 0.95);
        const attackingRoster = activePitchPlayers(sceneToStart.attackingHome ? homeRoster : awayRoster, minute, maxMinute);
        const attackingOffset = sceneToStart.attackingHome ? 0 : 11;
        const previousPhase = sequenceRef.current[phaseIdxRef.current]
          ?? sequenceRef.current[sequenceRef.current.length - 1];
        const possessionTurnover = !isSetPieceOrigin(playOriginForEvent(sceneToStart.event))
          && previousPhase !== undefined
          && previousPhase.attackingHome !== sceneToStart.attackingHome;
        if (possessionTurnover && previousPhase) {
          addParticles(spawnTackleSparks(ballPos.current.x, ballPos.current.y, sceneToStart.seed + 31));
          stageChallenge(sceneToStart.attackingHome, ballX, ballY, previousPhase);
        }
        const continuity = {
          source: { x: ballX, y: ballY },
          startingPlayerIdx: nearestPlayerSlot(
            attackingRoster,
            playerPosRef.current,
            attackingOffset,
            ballX,
            ballY,
          ),
          transition: possessionTurnover,
        };
        const directed = generateSequence(
          sceneToStart.seed,
          sequenceOptionsForScene(
            sceneToStart,
            live.allEvents,
            homeRoster,
            awayRoster,
            homePossessionShare,
            liveHomeFormation,
            liveAwayFormation,
            liveHomeApproach,
            liveAwayApproach,
            continuity,
            playerPosRef.current,
          ),
        );
        loadSequence(directed.phases, sceneToStart.seed);
        activeSceneKeyRef.current = sceneToStart.key;
        playedSceneKeysRef.current.add(sceneToStart.key);
        sequenceSceneRef.current = sceneToStart;
        if (sceneToStart.event.shootout) lastShootoutSceneRef.current = sceneToStart;
        if (
          sceneToStart.outcome !== 'delivery'
          && minute >= sceneToStart.event.minute
          && triggeredImpactKeyRef.current !== sceneToStart.key
        ) {
          pendingImpactSceneRef.current = sceneToStart;
        }
        queuedScenesRef.current = queuedScenesRef.current.filter(scene => scene.key !== sceneToStart.key);
      } else if (!eventScene && !sequenceSceneRef.current) {
        activeSceneKeyRef.current = null;
      }

      const activeImpactScene = sequenceSceneRef.current
        && sequenceSceneRef.current.outcome !== 'delivery'
        && minute >= sequenceSceneRef.current.event.minute
        && triggeredImpactKeyRef.current !== sequenceSceneRef.current.key
        ? sequenceSceneRef.current
        : null;
      const livePhase = sequenceRef.current[phaseIdxRef.current];

      const shotOutcomeBusy = shotOutcomeFrameRef.current > 0 || goalCelebFrame.current > 0;
      // Whether a shootout kick owns the frame right now: its scene is loaded
      // and its own sequence still has a phase to play. A kick that has run out
      // of phases stops owning anything even though its scene stays loaded,
      // because nothing takes its place — between two kicks there is no open
      // play to continue into.
      const kickOwnsFrame = Boolean(sequenceSceneRef.current?.event.shootout)
        && Boolean(livePhase);
      // A live shootout with no kick on the pitch: the outcome of the kick that
      // just finished, or the wait before the next one. What follows from it is
      // that nothing underneath belongs to the shootout — no continuation is
      // loaded, so there is no phase and no direction that could steer the
      // camera off the goal.
      const shootoutWait = liveShootout && !kickOwnsFrame;
      const shootoutBreak = shootoutWait && !shotOutcomeBusy && beatFrameRef.current <= 0;
      if (livePhase?.kind === 'shot') shotCameraRef.current = true;
      else if (shotCameraRef.current && !shotOutcomeBusy) shotCameraRef.current = false;
      const cameraMoment: BroadcastCameraMoment = halftime
        ? 'wide'
        : shotOutcomeBusy
          ? 'outcome'
          : shotCameraRef.current
            ? 'finish'
            // Between two kicks of a shootout the wait belongs to the goal, not
            // to anything the renderer might otherwise be showing. This has to
            // sit above the live-phase branches, because the moment a kick runs
            // out of phases there is no live phase left to ask.
            : shootoutBreak
              ? 'set_piece'
              : livePhase?.setPiece
                ? 'set_piece'
                : livePhase?.stage === 'create' || livePhase?.stage === 'finish'
                  ? 'attack'
                  // Any phase that is still live is open play. Keying this on
                  // `stage === build` sent progress and transition to `wide`,
                  // which is the high camera — so a possession cut to the main
                  // camera and straight back again between two passes.
                  : livePhase
                    ? 'build'
                    : 'wide';
      // Which camera this moment is shot on.
      //
      // A broadcast cuts between a fixed set of positions rather than flying
      // between them, so the rig is a lookup and the only continuous motion is
      // the operator tracking the ball sideways inside the shot they picked.
      // A shootout alternates ends here, so between two kicks the camera has to
      // already be looking at the goal the next kick is taken at — otherwise
      // the wait is spent watching the goal nobody is about to shoot at. The
      // next kick is the first one the match data still has to play. The queue
      // can only confirm it: it holds the minute that is playing, so for most
      // of the wait between two kicks it is empty and the camera would fall
      // back to the end the last kick was taken at — the wrong goal.
      const nextKick = shootoutBreak
        ? queuedScenesRef.current.find(scene => scene.event.shootout)
          ?? nextShootoutKick(shootoutKickScenes, playedSceneKeysRef.current, activeSceneKeyRef.current)
        : undefined;
      // Nothing is played between two kicks. This is what makes that true: with
      // no phase left and a shootout running, the sequence loader is stood down
      // and the frame holds where the kick left it. `shootoutHoldScene` is who
      // the frame belongs to while it does — the kick that has just been taken
      // while its outcome or celebration is still playing, and the kick that is
      // coming for the whole of the wait before it. `shootoutWaitScene` is the
      // narrower stretch where the ball goes back on the spot.
      const {
        hold: shootoutHold,
        scene: shootoutHoldScene,
        waitScene: shootoutWaitScene,
      } = shootoutHoldFor({
        liveShootout,
        kickOwnsFrame,
        hasLivePhase: Boolean(livePhase),
        resultBusy: shotOutcomeBusy,
        beatFrames: beatFrameRef.current,
        lastKick: lastShootoutSceneRef.current,
        nextKick: nextKick ?? null,
      });
      const attackingRight = shootoutBreak
        ? (nextKick?.attackingHome ?? attackingRightRef.current)
        : shootoutWait
          // The outcome and the celebration of the kick that just finished
          // belong to the goal it was taken at, and nothing underneath them has
          // a say in it: reading a direction from anywhere else cut the camera
          // to the far end while the ball was still in the net.
          ? attackingRightRef.current
          : livePhase?.attackingHome
            ?? sequenceSceneRef.current?.attackingHome
            ?? attackingRightRef.current;
      attackingRightRef.current = attackingRight;
      const ballLengthFraction = clamp((ballPos.current.x - P) / fw, 0, 1);
      // Nothing is being directed, so the director keeps the broadcast moving
      // on a cadence of its own rather than holding whatever position the
      // play stage happens to map to. It yields the instant anything is
      // directed, and it does not touch the first moment and a half of quiet.
      const cruiseWindow = isIdleCruiseWindow({
        hasScene: Boolean(sequenceSceneRef.current),
        hasBeat: beatFrameRef.current > 0,
        resultBusy: shotOutcomeFrameRef.current > 0 || goalCelebFrame.current > 0,
        halftime,
        shootout: liveShootout,
      });
      if (cruiseWindow) {
        if (idleFramesRef.current === 0) idleStartMinuteRef.current = minute;
        if (live.active) idleFramesRef.current += frameScale;
      } else {
        idleFramesRef.current = 0;
      }
      const cruiseShot = idleCruiseShotAt(idleFramesRef.current, idleStartMinuteRef.current);
      // The tight camera engages and releases on different thresholds, so a
      // ball sitting on the boundary cannot flip the lens every frame — and
      // once a shot has taken it, it holds until the outcome has played.
      const urgentMoment = cameraMoment === 'set_piece'
        || cameraMoment === 'finish'
        || cameraMoment === 'outcome';
      const shotLens = stepShotLens(shotLensRef.current, {
        shotLive: livePhase?.kind === 'shot',
        resultBusy: shotOutcomeBusy,
        urgent: urgentMoment,
        attackingRight,
        ballLengthFraction,
      });
      shotLensRef.current = shotLens;
      // The lens engages on the ball being near a goal, which between two
      // kicks of a shootout it is not: the ball sits on the spot and the
      // operator is still looking at the goal. For as long as no kick owns the
      // frame the box camera holds, rather than falling back to the main one
      // when the continuation wanders off.
      const boxEngaged = shotLens.engaged || shootoutWait;
      const baseRig = cruiseShot
        ? CAMERA_RIGS[cruiseShot.rigId]
        : rigForMoment(cameraMoment, attackingRight, ballLengthFraction, boxEngaged);
      const followTargetX = rigFollowCenterX(
        baseRig,
        ballLengthFraction,
        // A locked-off camera, which the follow scale already expresses: the
        // outcome of a kick and the wait before the next one are spent on the
        // goal, not on the open-play ball the renderer happens to be passing
        // around behind it. Following it here is what took the goal mouth out
        // of frame while the celebration was still playing on it.
        shootoutWait ? 0 : (cruiseShot?.followScale ?? 1),
      );
      const rigEnd = baseRig.id !== 'box' ? 'none' : (baseRig.centerX < 0.5 ? 'left' : 'right');
      if (viewRigIdRef.current !== baseRig.id || viewRigEndRef.current !== rigEnd) {
        // Hard cut. Easing across a lens change would smear the pitch through
        // every intermediate framing, which is the one thing a real cut never
        // does — and the one thing that would make this read as a slow zoom.
        // A change of ends on the same lens cuts for the same reason: the
        // frame has to be on the goal, not travelling to it.
        viewRigIdRef.current = baseRig.id;
        viewRigEndRef.current = rigEnd;
        viewCenterXRef.current = followTargetX;
      } else {
        // Easing is per unit of time, not per frame: the same constant settles
        // in half the wall-clock time once the cadence drops.
        const settle = 1 - Math.pow(1 - RIG_SETTLE[baseRig.id], frameScale);
        viewCenterXRef.current += (followTargetX - viewCenterXRef.current) * settle;
      }
      const rig: CameraRig = { ...baseRig, centerX: viewCenterXRef.current };
      const view = createBroadcastView(rig, W, H, orientationRef.current);
      viewRef.current = view;

      // The rig owns the framing now, so the legacy pan and zoom stay parked
      // and only the impact shake moves the drawing space.
      cameraRef.current.focusX = W / 2;
      cameraRef.current.focusY = H / 2;
      cameraRef.current.zoom = 1;
      cameraRef.current.frame = undefined;

      // Broadcast camera and restrained impact shake share one transform so
      // the pitch never receives competing scale/translation operations.
      const frameCanvasSize = canvasLogicalSize(orientationRef.current);
      const portraitMode = orientationRef.current === 'portrait';
      const cameraTransform = applyCameraShake(
        ctx,
        cameraShakeRef,
        cameraShakeMax,
        W,
        H,
        cameraRef.current,
        orientationRef.current,
        frameCanvasSize.width,
        frameCanvasSize.height,
        frameScale,
      );

      shiftRef.current = lerp(shiftRef.current, targetShift, 1 - Math.pow(0.97, frameScale));

      // How loud the ground is right now. A goal floods it; a dangerous attack
      // gets a scatter of phones out on its own.
      const goalFlash = goalCelebFrame.current > 0
        ? clamp((goalCelebFrame.current / GOAL_CELEB_MAX_FRAMES) * 1.6, 0, 1)
        : 0;
      const crowdFlash = Math.max(goalFlash, renderAtmosphereRef.current.danger * 0.2);
      // Whoever scored, not whoever is nominally at home. On a neutral ground
      // there is no home colour to wash the frame in at all.
      const celebrationColor = goalFlash > 0.02
        ? celebrationColorFor(goalCelebScoringHome.current, homeColor, awayColor) ?? undefined
        : undefined;

      // How much this moment is worth, which is not the same question as how
      // loud it is. `danger` only knows about the ball; a shot in the last
      // ten minutes of a level game and the same shot in a settled one are
      // identical to it and nothing like identical to a viewer.
      const tension = matchTension({
        danger: renderAtmosphereRef.current.danger,
        minute,
        homeScore: liveScore.home,
        awayScore: liveScore.away,
        durationMinutes: maxMinute,
      });

      // The stand answers the moments the ball does not cover: a card on the
      // touchline, a corner being set up, a save that kept it out. Every input
      // is a window already running, so this can only ever react to something
      // the match already produced.
      crowdPulseRef.current = easeCrowdPulse(
        crowdPulseRef.current,
        crowdPulseTarget({
          beatFrames: beatFrameRef.current,
          beatMaxFrames: BEAT_MAX_FRAMES,
          setPieceSetup: Boolean(livePhase?.setPiece)
            && phaseStateRef.current !== 'holding'
            && phaseFrameRef.current <= SET_PIECE_SETUP_FRAMES,
          outcomeFrames: shotOutcomeFrameRef.current,
          outcomeMaxFrames: SHOT_OUTCOME_MAX_FRAMES,
        }),
        frameScale,
      );

      let goalShake: { end: 0 | 1; x: number; y: number } | undefined;
      const ringing = goalShakeRef.current;
      if (ringing) {
        goalShake = {
          end: ringing.end,
          ...goalFrameShake({
            framesRemaining: ringing.frames,
            maxFrames: ringing.maxFrames,
            frame: clock,
            strengthPx: ringing.strengthPx,
          }),
        };
        ringing.frames = Math.max(0, ringing.frames - frameScale);
        if (ringing.frames <= 0) goalShakeRef.current = null;
      }

      drawBroadcastStadium(ctx, view, {
        homeColor,
        awayColor,
        venue,
        density: renderBudget.quality === 'full' ? 1 : 0.55,
        excitement: renderAtmosphereRef.current.danger,
        tension,
        flash: crowdFlash,
        pulse: crowdPulseRef.current,
        reducedMotion,
        celebrationColor,
        scoreboard: {
          minute,
          homeScore: liveScore.home,
          awayScore: liveScore.away,
          home: homeCrest,
          away: awayCrest,
        },
        frame: clock,
        seed: 20260722,
      });
      drawBroadcastPitch(ctx, view, {
        flagColor: venue.flagColor ?? undefined,
        crest: venue.centreCrest ?? undefined,
        goalShake,
      });

      if (halftime) {
        drawHalftime(ctx, W, H, liveBreakLabel?.label, liveBreakLabel?.sublabel, orientationRef.current);
        ctx.restore();
        recordRenderDuration(performance.now() - renderStarted);
        return;
      }

      // ── Stoppage ──
      // A whistle stops the match. Every branch below assumes the ball is in
      // play, so the whole block sits out while a stoppage is being shown —
      // which is the point: the ball has to stop for a foul to read as one.
      //
      // The hold is the length of the beat that asked for it, read from the
      // same table the playback clock ticks from. A fixed 104 frames outlived
      // a live beat by a quarter of a second, ended 0.4 s before an immersive
      // one, and outlasted a reduced-motion beat almost three times over.
      const stoppagePlan = stoppageForBeat(
        live.routineBeat,
        stoppageHoldFrames(routineBeatHoldMs('foul', livePlaybackMode, reducedMotion)),
      );
      const runningStoppage = stoppageRef.current;
      if (runningStoppage) {
        runningStoppage.frame += frameScale;
        // The whistle belongs to the beat that asked for it. When that beat is
        // over — the tick fired early for a flash event, the viewer skipped,
        // the mode changed — play has already moved on and a ball frozen on
        // the spot is the wrong picture. With the hold derived from the beat
        // the two normally end on the same frame; this catches the rest.
        const beatStillCurrent = live.routineBeat?.id === runningStoppage.plan.key;
        if (!beatStillCurrent || runningStoppage.frame >= runningStoppage.plan.holdFrames) {
          stoppageRef.current = null;
        }
      } else if (
        stoppagePlan
        // A directed moment owns the frame. A whistle must never cut away
        // from a goal, a card, or a shot still resolving.
        && !sequenceSceneRef.current
        && !beatSceneRef.current
        && !resultPresentationBusy
        && !halftime
      ) {
        stoppageRef.current = { plan: stoppagePlan, frame: 0 };
      }
      const stoppage = stoppageRef.current;

      // ── Sequence advancement ──
      const phase = sequenceRef.current[phaseIdxRef.current];
      if (stoppage) {
        // Play is dead.
      } else if (!phase && !resultPresentationBusy && !shootoutHold) {
        // Continue from the prior ball location. Event scenes use a football-
        // specific restart instead of teleporting into another formation slot.
        // A shootout is the one place this does not happen: between two kicks
        // there is no open play to continue into, so nothing replaces the
        // sequence and the frame holds where the kick left it.
        sequenceSeedRef.current += 1;
        const completedScene = sequenceSceneRef.current;
        let continuationOptions: SequenceOptions;
        if (completedScene) {
          const attackingSecondBall = (
            completedScene.outcome === 'block'
            || (completedScene.outcome === 'save' && completedScene.event.type === 'gk_save')
          ) && seededRand(completedScene.seed + 401) < (completedScene.outcome === 'block' ? 0.36 : 0.28);
          const retainedDelivery = completedScene.outcome === 'delivery'
            && completedScene.event.setPiece?.resolution === 'retained';
          const restartingHome = completedScene.outcome === 'delivery'
            ? retainedDelivery ? completedScene.attackingHome : !completedScene.attackingHome
            : attackingSecondBall
              ? completedScene.attackingHome
              : !completedScene.attackingHome;
          const restart = completedScene.outcome === 'goal'
            ? 'kickoff'
            : completedScene.outcome === 'miss'
              ? 'goal_kick'
              : completedScene.outcome === 'save' && completedScene.event.type === 'save'
                ? 'keeper_release'
                : attackingSecondBall
                  ? 'second_ball'
                  : 'clearance';
          const restartingRoster = restartingHome ? homeRoster : awayRoster;
          const activeRestartingRoster = activePitchPlayers(restartingRoster, minute, maxMinute);
          const actors = actorsForEvent(completedScene.event, live.allEvents);
          const preferredRestartSlot = completedScene.outcome === 'delivery'
            ? retainedDelivery
              ? slotForPlayer(restartingRoster, actors.attackerId)
              : undefined
            : completedScene.outcome === 'goal'
            ? 9
            : completedScene.outcome === 'miss'
              ? 0
              : attackingSecondBall
                ? slotForPlayer(restartingRoster, actors.attackerId)
                : slotForPlayer(restartingRoster, actors.defenderId) ?? 0;
          const restingBall = postShotRestingBallRef.current;
          const restartSource = completedScene.outcome === 'goal'
            ? { x: 0.5, y: 0.5 }
            : completedScene.outcome === 'miss'
              ? { x: restartingHome ? 0.08 : 0.92, y: 0.5 }
              : restingBall
                ? {
                  x: clamp((restingBall.x - P) / fw, 0.04, 0.96),
                  y: clamp((restingBall.y - P) / fh, 0.08, 0.92),
                }
              : {
                x: clamp(completedScene.target.x, 0.04, 0.96),
                y: clamp(completedScene.target.y, 0.08, 0.92),
              };
          const restartSlot = preferredRestartSlot !== undefined
            && activeRestartingRoster.some(player => player.slotIndex === preferredRestartSlot)
            ? preferredRestartSlot
            : nearestPlayerSlot(
              activeRestartingRoster,
              playerPosRef.current,
              restartingHome ? 0 : 11,
              restartSource.x,
              restartSource.y,
            );
          continuationOptions = {
            attackingHome: restartingHome,
            startingPlayerIdx: restartSlot,
            sourceOverride: restartSource,
            restart,
            homePossessionShare,
            homeFormation: liveHomeFormation,
            awayFormation: liveAwayFormation,
            homeApproach: liveHomeApproach,
            awayApproach: liveAwayApproach,
            playerPositions: playerPosRef.current,
          };
          postShotRestingBallRef.current = null;
          shotOutcomeHeldRef.current = false;
        } else {
          const completedPhase = sequenceRef.current[sequenceRef.current.length - 1];
          const nextAttackingHome = completedPhase?.attackingHome ?? true;
          const nextRoster = activePitchPlayers(nextAttackingHome ? homeRoster : awayRoster, minute, maxMinute);
          const nextOffset = nextAttackingHome ? 0 : 11;
          const ballX = clamp((ballPos.current.x - P) / fw, 0.03, 0.97);
          const ballY = clamp((ballPos.current.y - P) / fh, 0.05, 0.95);
          // Now and then the ball has simply gone out. A throw-in is how it
          // comes back, and it was the one restart a quiet stretch never
          // showed: every continuation started from wherever the ball happened
          // to be, which after a few minutes reads as a passing drill.
          const throwIn = seededRand(sequenceSeedRef.current * 53 + 11) < 0.3;
          continuationOptions = {
            attackingHome: nextAttackingHome,
            startingPlayerIdx: nearestPlayerSlot(nextRoster, playerPosRef.current, nextOffset, ballX, ballY),
            sourceOverride: throwIn
              ? { x: clamp(ballX, 0.12, 0.88), y: ballY < 0.5 ? 0.025 : 0.975 }
              : { x: ballX, y: ballY },
            ...(throwIn ? { restart: 'throw_in' as const } : {}),
            homePossessionShare,
            homeFormation: liveHomeFormation,
            awayFormation: liveAwayFormation,
            homeApproach: liveHomeApproach,
            awayApproach: liveAwayApproach,
            playerPositions: playerPosRef.current,
          };
        }
          const gen = generateSequence(sequenceSeedRef.current, continuationOptions);
        loadSequence(gen.phases, sequenceSeedRef.current);
        sequenceSceneRef.current = null;
      } else if (phase) {
        phaseFrameRef.current += playbackMotionRate(livePlaybackMode) * frameScale;
        if (phaseStateRef.current !== 'holding') {
          // Check for interception mid-pass
          let turnoverLoaded = false;
          if (phase.kind === 'pass' && phase.intercepted && phaseFrameRef.current >= phase.duration * 0.55 && !interceptedRef.current) {
            interceptedRef.current = true;
            const interceptionAt = projectDrawingPoint(ballPos.current.x, ballPos.current.y);
            addParticles(spawnTackleSparks(
              interceptionAt.x,
              interceptionAt.y,
              sequenceSeedRef.current * 31 + phaseIdxRef.current,
            ));
            const turnoverHome = !phase.attackingHome;
            const turnoverOffset = turnoverHome ? 0 : 11;
            const turnoverRoster = activePitchPlayers(turnoverHome ? homeRoster : awayRoster, minute, maxMinute)
              .filter(player => player.position !== 'GK');
            const ballNX = (ballPos.current.x - P) / fw;
            const ballNY = (ballPos.current.y - P) / fh;
            stageChallenge(turnoverHome, clamp(ballNX, 0, 1), clamp(ballNY, 0, 1), phase);
            const interceptor = turnoverRoster.reduce<PitchRosterPlayer | undefined>((nearest, player) => {
              if (!nearest) return player;
              const playerPosition = playerPosRef.current[turnoverOffset + player.slotIndex];
              const nearestPosition = playerPosRef.current[turnoverOffset + nearest.slotIndex];
              return Math.hypot(playerPosition.x - ballNX, playerPosition.y - ballNY)
                < Math.hypot(nearestPosition.x - ballNX, nearestPosition.y - ballNY)
                ? player
                : nearest;
            }, undefined);
            sequenceSeedRef.current += 1;
            const turnover = generateSequence(sequenceSeedRef.current, {
              attackingHome: turnoverHome,
              startingPlayerIdx: interceptor?.slotIndex ?? 6,
              sourceOverride: { x: ballNX, y: ballNY },
              homePossessionShare,
              transition: true,
              homeFormation: liveHomeFormation,
              awayFormation: liveAwayFormation,
              homeApproach: liveHomeApproach,
              awayApproach: liveAwayApproach,
            });
            loadSequence(turnover.phases, sequenceSeedRef.current);
            sequenceSceneRef.current = null;
            activeSceneKeyRef.current = null;
            turnoverLoaded = true;
          }
          if (!turnoverLoaded && phaseFrameRef.current >= phase.duration) {
            phaseStateRef.current = 'holding';
            phaseFrameRef.current = 0;
            // Ball arrival = grass kick effect
            const arrivalAt = projectDrawingPoint(ballPos.current.x, ballPos.current.y);
            const arrivalDir = projectDrawingVector(ballPos.current.x, ballPos.current.y, 0, 24);
            addParticles(spawnGrassKick(
              arrivalAt.x,
              arrivalAt.y,
              arrivalDir.dx,
              arrivalDir.dy,
              sequenceSeedRef.current * 37 + phaseIdxRef.current,
            ));
          }
        } else if (phaseStateRef.current === 'holding' && phaseFrameRef.current >= phase.hold) {
          let newPhase = sequenceRef.current[phaseIdxRef.current + 1];
          const scene = sequenceSceneRef.current;
          const impactFired = scene
            ? pendingImpactSceneRef.current?.key === scene.key
            : false;
          const waitingForEvent = isWaitingForEvent({
            nextPhaseIsShot: newPhase?.kind === 'shot',
            hasScene: Boolean(scene),
            eventMinute: scene?.event.minute ?? 0,
            minute,
            impactFired,
          });
          const waitingForDelivery = scene?.outcome === 'delivery'
            && minute < scene.event.minute;

          if (waitingForEvent || waitingForDelivery) {
            phaseFrameRef.current = phase.hold;
          } else {
            if (scene?.outcome === 'delivery' && !newPhase) {
              emitPresentationCue(scene, 'outcome', { outcome: 'delivery' });
            }
            phaseIdxRef.current++;
            phaseFrameRef.current = 0;
            if (newPhase) {
              // Whoever actually received the last ball plays the next one.
              // The previous phase may have been re-aimed at a different
              // player when it started, and this phase's passer was written
              // from the plan — so without this the ball leaves one player's
              // foot while the picture credits another twenty metres away.
              // Set before the retarget, which excludes the passer from its
              // own receiver search.
              const previousPhase = sequenceRef.current[phaseIdxRef.current - 1];
              if (previousPhase?.kind === 'pass'
                && previousPhase.receiverIdx !== newPhase.passerIdx) {
                newPhase = { ...newPhase, passerIdx: previousPhase.receiverIdx };
              }
              newPhase = retargetPhase(newPhase);
              sequenceRef.current[phaseIdxRef.current] = newPhase;
              phaseStateRef.current = newPhase.kind === 'shot' ? 'shooting' : 'passing';
              const newPhaseLayout = newPhase.attackingHome
                ? liveFormationLayouts.home
                : liveFormationLayouts.away;
              const resolved = resolvePhasePoints(newPhase, shiftRef.current, P, fw, fh, newPhaseLayout);
              const source = newPhase.sourceOverride ? resolved.source : { ...ballPos.current };
              if (!newPhase.sourceOverride) {
                newPhase.sourceOverride = {
                  x: clamp((source.x - P) / fw, 0.03, 0.97),
                  y: clamp((source.y - P) / fh, 0.05, 0.95),
                };
              }
              ballSourceRef.current = source;
              const destination = newPhase.targetOverride
                ?? getBaseSlot(newPhase.receiverIdx, newPhase.attackingHome, shiftRef.current, newPhaseLayout);
              const sourceNX = (source.x - P) / fw;
              const sourceNY = (source.y - P) / fh;
              // Grass kick on pass start
              const kickAt = projectDrawingPoint(source.x, source.y);
              const kickDir = projectDrawingVector(
                source.x,
                source.y,
                (destination.x - sourceNX) * fw,
                (destination.y - sourceNY) * fh,
              );
              addParticles(spawnGrassKick(
                kickAt.x,
                kickAt.y,
                kickDir.dx,
                kickDir.dy,
                sequenceSeedRef.current * 41 + phaseIdxRef.current,
              ));
            }
          }
        }
      }

      const currentPhase = sequenceRef.current[phaseIdxRef.current] ?? sequenceRef.current[sequenceRef.current.length - 1];
      const isAttHome = currentPhase.attackingHome;
      const attackingFormationLayout = isAttHome
        ? liveFormationLayouts.home
        : liveFormationLayouts.away;
      const receiverSlot = currentPhase.targetOverride
        ?? getBaseSlot(currentPhase.receiverIdx, isAttHome, shiftRef.current, attackingFormationLayout);

      const defaultShotTarget = {
        x: isAttHome ? 0.985 : 0.015,
        y: 0.43 + seededRand(sequenceSeedRef.current + 71) * 0.14,
      };
      const directedShotScene = sequenceSceneRef.current;
      const directedActors = directedShotScene
        ? actorsForEvent(directedShotScene.event, live.allEvents)
        : {};
      const shotTarget = currentPhase.kind === 'shot'
        ? directedShotScene?.target ?? defaultShotTarget
        : null;
      const baseBallTarget = shotTarget ?? receiverSlot;
      const receiverRole = attackingFormationLayout[currentPhase.receiverIdx]?.role;
      const maxCarry = receiverRole === 'GK' ? 0.006 : receiverRole === 'DF' ? 0.014 : receiverRole === 'MF' ? 0.022 : 0.026;
      const canCarry = phaseStateRef.current === 'holding'
        && currentPhase.kind === 'pass'
        && sequenceRef.current[phaseIdxRef.current + 1]?.kind !== 'shot';
      const ballTarget = canCarry
        ? computeCarryTarget(
          baseBallTarget,
          isAttHome,
          phaseFrameRef.current / Math.max(1, currentPhase.hold),
          maxCarry,
        )
        : baseBallTarget;
      const finalTargetX = P + ballTarget.x * fw;
      const finalTargetY = P + ballTarget.y * fh;
      // Which way the carrier is facing while the ball sits at their feet:
      // toward the next pass when there is one, otherwise toward the goal they
      // are attacking. The touch cycle in `computeBallPosition` rolls the ball
      // along this direction instead of jittering it in place.
      const nextPhaseForFacing = sequenceRef.current[phaseIdxRef.current + 1];
      const holdFacingTarget = nextPhaseForFacing?.targetOverride
        ?? { x: isAttHome ? 0.98 : 0.02, y: ballTarget.y };
      const holdFacing = {
        dx: (holdFacingTarget.x - ballTarget.x) * fw,
        dy: (holdFacingTarget.y - ballTarget.y) * fh,
      };
      const releaseDelayFrames = releaseDelayFramesFor(currentPhase);
      const setupFrames = currentPhase.setPiece ? SET_PIECE_SETUP_FRAMES : 0;
      if (
        directedShotScene
        && shouldEmitSetupCue({
          scene: directedShotScene,
          isSetPiece: Boolean(currentPhase.setPiece),
          phaseIndex: phaseIdxRef.current,
          isHolding: phaseStateRef.current === 'holding',
        })
      ) {
        emitPresentationCue(directedShotScene, 'setup');
      }
      const contactFrame = contactFrameFor(currentPhase);
      // Ordinary passes are not match events, so they cannot travel as a
      // presentation cue — but they are the most frequent sound in a match by
      // an order of magnitude, and a possession sequence playing out in silence
      // is the giveaway that none of this is real. A set piece already has its
      // own contact cue, so it stays out of this path.
      if (
        currentPhase.kind === 'pass'
        && !currentPhase.setPiece
        && !stoppage
        && !shootoutHold
        && phaseStateRef.current !== 'holding'
        && phaseFrameRef.current >= contactFrame
      ) {
        const touchId = sequenceSeedRef.current + ':' + phaseIdxRef.current;
        if (lastBallTouchIdRef.current !== touchId) {
          lastBallTouchIdRef.current = touchId;
          const travelMeters = Math.hypot(
            ((finalTargetX - ballSourceRef.current.x) / fw) * STANDARD_PITCH_LENGTH_METERS,
            ((finalTargetY - ballSourceRef.current.y) / fh) * STANDARD_PITCH_WIDTH_METERS,
          );
          // The model already sized the flight from the speed it wanted, so
          // reading it back off the duration is the same number rather than a
          // second guess at it.
          const speedMps = travelMeters / Math.max(0.05, currentPhase.duration / 60);
          liveRef.current.onBallTouch?.({
            id: touchId,
            distanceMeters: travelMeters,
            speedMps,
            // At the contact frame the ball is still on the passer's foot,
            // so the strike point is the source rather than the solved position.
            lengthFraction: clamp((ballSourceRef.current.x - P) / fw, 0, 1),
            attackingHome: isAttHome,
          });
        }
      }
      if (
        directedShotScene
        && shouldEmitContactCue({
          scene: directedShotScene,
          isHolding: phaseStateRef.current === 'holding',
          phaseFrame: phaseFrameRef.current,
          contactFrame,
          isShotOrSetPiece: currentPhase.kind === 'shot' || Boolean(currentPhase.setPiece),
          alreadyEmitted: hasEmittedPresentationCue(directedShotScene, 'contact'),
        })
      ) {
        emitPresentationCue(
          directedShotScene,
          'contact',
          { action: currentPhase.kind === 'shot' ? 'shot' : 'delivery' },
        );
      }
      const phaseProgress = phaseStateRef.current === 'holding'
        ? 1
        : clamp(
          (phaseFrameRef.current - releaseDelayFrames) / Math.max(1, currentPhase.duration - releaseDelayFrames),
          0,
          1,
        );

      // Compute ball position
      const ballResult = computeBallPosition({
        passing: phaseStateRef.current !== 'holding',
        phaseFrame: phaseFrameRef.current,
        duration: currentPhase.duration,
        arc: currentPhase.arc,
        source: ballSourceRef.current,
        target: { x: finalTargetX, y: finalTargetY },
        frame: clock,
        flightKind: currentPhase.kind,
        releaseDelayFrames,
        swerve: currentPhase.swerve,
        holdFacing,
      });
      let bx = ballResult.bx;
      let by = ballResult.by;
      const receptionFrames = Math.min(10, Math.max(1, currentPhase.hold));
      if (phaseStateRef.current === 'holding' && currentPhase.kind === 'pass'
        && phaseFrameRef.current <= receptionFrames) {
        const receptionOffset = computeReceptionTouchOffset(
          ballSourceRef.current,
          { x: finalTargetX, y: finalTargetY },
          phaseFrameRef.current / receptionFrames,
        );
        bx += receptionOffset.x;
        by += receptionOffset.y;
      }
      ballArcLiftRef.current = ballResult.arcLift;
      ballSpinRef.current += ballResult.spinDelta * frameScale;

      ballPos.current.x = bx;
      ballPos.current.y = by;
      if (stoppage) {
        ballPos.current.x = P + stoppage.plan.spot.x * fw;
        ballPos.current.y = P + stoppage.plan.spot.y * fh;
        ballArcLiftRef.current = 0;
      }
      if (shootoutWaitScene) {
        // Nothing is in play between two kicks. The ball sits on the spot the
        // next one is struck from — the same point the penalty phase uses as
        // its source — so the kick starts without the ball moving at all.
        bx = P + (shootoutWaitScene.attackingHome ? PENALTY_SOURCE_X : 1 - PENALTY_SOURCE_X) * fw;
        by = P + 0.5 * fh;
        ballPos.current.x = bx;
        ballPos.current.y = by;
        ballArcLiftRef.current = 0;
        // The ball did not travel here; it was carried back. Any motion blur
        // left over from the kick that just finished would draw the journey.
        ballHistory.current.length = 0;
      }

      const pendingImpact = activeImpactScene
        ?? (pendingImpactSceneRef.current?.key === directedShotScene?.key
          ? pendingImpactSceneRef.current
          : null);
      if (
        currentPhase.kind === 'shot'
        && phaseStateRef.current === 'holding'
        && pendingImpact
        && directedShotScene?.key === pendingImpact.key
      ) {
        triggerShotImpact(pendingImpact, homeColor, awayColor);
      }

      let displayBx = bx;
      let displayBy = by;
      const liftCarry = takeLiftCarry();
      let displayArcLift = ballArcLiftRef.current + liftCarry;
      if (shootoutWaitScene) displayArcLift = 0;
      if (shotOutcomeFrameRef.current > 0) {
        // The ball leaves the frame, or the body, it actually came off: a miss
        // that clipped a post comes back out, and a parry goes the way the
        // keeper was already diving rather than the way a coin lands.
        const outcomeTargetNY = (shotOutcomeTargetRef.current.y - P) / fh;
        const outcomeBodyY = (() => {
          if (shotOutcomeRef.current !== 'save' && shotOutcomeRef.current !== 'block') return undefined;
          const defenderId = directedActors.defenderId;
          if (!defenderId) return undefined;
          const defendingHome = directedShotScene?.event.shootout
            ? directedShotScene.event.teamId !== live.homeTeamId
            : directedShotScene?.event.teamId === live.homeTeamId;
          const defender = (defendingHome ? homeRoster : awayRoster)
            .find(entry => entry.playerId === defenderId);
          if (!defender) return undefined;
          const defenderIndex = defender.slotIndex + (defendingHome ? 0 : 11);
          const defenderState = playerPosRef.current[defenderIndex];
          if (!defenderState) return undefined;
          // A keeper spills the ball outward from where they set themselves,
          // which is the dive the picture has just drawn.
          const bodyNY = shotOutcomeRef.current === 'save'
            ? keeperSetPosition(defenderState.y, outcomeTargetNY)
            : defenderState.y;
          return P + bodyNY * fh;
        })();
        const offTheWoodwork = shotOutcomeRef.current === 'miss' && shotOutcomeWoodworkRef.current;
        const rebound = computePostShotBallPosition({
          outcome: shotOutcomeRef.current,
          target: shotOutcomeTargetRef.current,
          attackingHome: shotOutcomeAttackingHomeRef.current,
          progress: 1 - shotOutcomeFrameRef.current / SHOT_OUTCOME_MAX_FRAMES,
          seed: shotOutcomeSeedRef.current,
          held: shotOutcomeHeldRef.current,
          woodwork: offTheWoodwork,
          bodyY: outcomeBodyY,
        });
        if (offTheWoodwork && !reducedMotion) {
          // The ball is at the post on the first frame of the result window and
          // comes back out from there, so the frame rings once, here.
          const rungKey = shotOutcomeSeedRef.current + ':' + outcomeTargetNY.toFixed(4);
          if (woodworkRungKeyRef.current !== rungKey) {
            woodworkRungKeyRef.current = rungKey;
            goalShakeRef.current = {
              end: shotOutcomeAttackingHomeRef.current ? 1 : 0,
              frames: WOODWORK_SHAKE_FRAMES,
              maxFrames: WOODWORK_SHAKE_FRAMES,
              strengthPx: WOODWORK_SHAKE_PX,
            };
          }
        }
        displayBx = rebound.bx;
        displayBy = rebound.by;
        displayArcLift = rebound.arcLift + liftCarry;
        postShotRestingBallRef.current = { x: rebound.bx, y: rebound.by };
        ballSpinRef.current += rebound.spinDelta * frameScale;
      }

      // Ball trail (motion blur). A `frame % 2` gate samples half as often per
      // second once the cadence drops, which silently doubles the length of
      // the trail on a machine that is already struggling.
      //
      // A smear behind the ball is motion by definition, so a viewer who asked
      // for less of it gets the ball and none of the blur. The history is
      // emptied rather than merely not extended: a preference turned on in the
      // middle of a pass would otherwise leave a streak hanging in the air for
      // as long as the samples take to age out.
      trailClockRef.current += frameScale;
      const trailNow = trailClockRef.current;
      if (reducedMotion) {
        if (ballHistory.current.length > 0) ballHistory.current.length = 0;
        trailGainRef.current = 0;
      } else if (phaseStateRef.current !== 'holding') {
        if (trailNow - lastTrailPushRef.current >= 2) {
          lastTrailPushRef.current = trailNow;
          pushBallTrail(displayBx, displayBy, displayArcLift);
        }
      } else if (shotOutcomeFrameRef.current > 0) {
        if (trailNow - lastTrailPushRef.current >= 3) {
          lastTrailPushRef.current = trailNow;
          pushBallTrail(displayBx, displayBy, displayArcLift);
        }
      } else if (ballHistory.current.length > 0 && trailNow - lastTrailShiftRef.current >= 3) {
        lastTrailShiftRef.current = trailNow;
        ballHistory.current.shift();
      }

      // ── Update player positions with tactical AI ──
      const ballHolderTeamSide: 'home' | 'away' = isAttHome ? 'home' : 'away';
      const ballHolderIdx = phaseStateRef.current === 'holding' ? currentPhase.receiverIdx : currentPhase.passerIdx;
      const cachedRoster = rosterCache
        && rosterCache.minute === minute
        && rosterCache.homeRoster === homeRoster
        && rosterCache.awayRoster === awayRoster
        ? rosterCache
        : null;
      let activeHome: PitchRosterPlayer[];
      let activeAway: PitchRosterPlayer[];
      let activePlayerIndices: Set<number>;
      if (cachedRoster) {
        activeHome = cachedRoster.activeHome;
        activeAway = cachedRoster.activeAway;
        activePlayerIndices = cachedRoster.activePlayerIndices;
      } else {
        activeHome = activePitchPlayers(homeRoster, minute, maxMinute);
        activeAway = activePitchPlayers(awayRoster, minute, maxMinute);
        activePlayerIndices = new Set([
          ...activeHome.map(player => player.slotIndex),
          ...activeAway.map(player => 11 + player.slotIndex),
        ]);
        rosterCache = {
          minute,
          homeRoster,
          awayRoster,
          activeHome,
          activeAway,
          activePlayerIndices,
        };
      }
      // The ball layer reads this from outside the frame loop: a sequence is
      // built and re-aimed between frames, and both have to know who is
      // actually on the pitch.
      activeIndicesRef.current = activePlayerIndices;

      // The on-field roster, not the full one. A substitute inherits the slot
      // of the player they replaced and the outgoing player keeps it too, so
      // searching the full roster for a slot returned whichever of the two
      // came first — usually the one who had already left the pitch, which
      // left the ball glow and the receiving touch with nobody to attach to.
      const ballHolderRoster = isAttHome ? activeHome : activeAway;
      const lastTouchPlayerId = ballHolderRoster.find(player => player.slotIndex === currentPhase.passerIdx)?.playerId ?? null;
      const ballHolderId = phaseStateRef.current === 'holding' && currentPhase.kind === 'pass'
        ? ballHolderRoster.find(player => player.slotIndex === ballHolderIdx)?.playerId ?? null
        : null;

      // Normalize ball + override to 0-1 for AI calcs
      const ballNX = (bx - P) / fw;
      const ballNY = (by - P) / fh;
      const pressureTarget = currentPhase.kind === 'pass' && phaseStateRef.current === 'passing'
        ? receiverSlot
        : { x: ballNX, y: ballNY };
      const tacticalMoment = currentPhase.setPiece
        ? `set-piece:${phaseIdxRef.current}`
        : currentPhase.stage === 'create' || currentPhase.stage === 'finish'
          ? 'final-third'
          : currentPhase.stage === 'transition'
            ? 'transition'
            : 'possession';
      const atmosphere = shootoutWaitScene
        // The wait between two kicks reads from the phase that just finished
        // unless it is told otherwise, and a penalty phase is worth a full 1.
        // Nothing is being struck, so the stands get the middle value instead —
        // tense, but short of the crossing that fires the crowd burst.
        ? {
          danger: SHOOTOUT_WAIT_DANGER,
          attackingHome: shootoutWaitScene.attackingHome,
          setPiece: 'penalty' as const,
          inFlight: false,
        }
        : presentationAtmosphereForPhase(
          currentPhase,
          clamp(ballNX, 0, 1),
          phaseStateRef.current !== 'holding',
        );
      // The renderer reads this one every frame; the throttled copy below is
      // only for the React callback.
      renderAtmosphereRef.current = atmosphere;
      const previousAtmosphere = lastAtmosphereRef.current;
      const atmosphereChanged = atmosphere.attackingHome !== previousAtmosphere.attackingHome
        || atmosphere.stage !== previousAtmosphere.stage
        || atmosphere.setPiece !== previousAtmosphere.setPiece
        || atmosphere.inFlight !== previousAtmosphere.inFlight
        || Math.abs(atmosphere.danger - previousAtmosphere.danger) >= 0.08;
      if (atmosphereChanged || clock - previousAtmosphere.frame >= 12) {
        lastAtmosphereRef.current = { ...atmosphere, frame: clock };
        live.onPresentationAtmosphereChange?.(atmosphere);
      }
      const assignmentKey = `${sequenceSeedRef.current}:${phaseIdxRef.current}:${tacticalMoment}:${isAttHome ? 'H' : 'A'}:${activeHome.length}:${activeAway.length}`;
      if (tacticalAssignmentKeyRef.current !== assignmentKey) {
        tacticalAssignmentKeyRef.current = assignmentKey;
        tacticalAssignmentsRef.current = buildTacticalAssignments(
          playerPosRef.current,
          !isAttHome,
          pressureTarget.x,
          pressureTarget.y,
          activePlayerIndices,
          liveFormationLayouts,
        );
      }
      updatePlayerPositions(
        playerPosRef.current,
        ballNX, ballNY,
        ballHolderTeamSide,
        ballHolderIdx,
        currentPhase,
        phaseStateRef.current,
        shotTarget,
        shiftRef.current,
        (() => {
          if (!directedShotScene || (directedShotScene.outcome !== 'save' && directedShotScene.outcome !== 'block')) return undefined;
          const eventPlayerId = directedActors.defenderId;
          if (!eventPlayerId) return undefined;
          const defendingHome = directedShotScene.event.shootout
            ? directedShotScene.event.teamId !== live.homeTeamId
            : directedShotScene.event.teamId === live.homeTeamId;
          const roster = defendingHome ? homeRoster : awayRoster;
          const player = roster.find(entry => entry.playerId === eventPlayerId);
          if (!player) return undefined;
          return {
            playerIndex: player.slotIndex + (defendingHome ? 0 : 11),
            target: directedShotScene.target,
          };
        })(),
        activePlayerIndices,
        phaseProgress,
        tacticalAssignmentsRef.current ?? undefined,
        liveFormationLayouts,
        clock,
        // A set piece holds the run-up at zero through its setup window, so
        // every target on the pitch is a fixed point while the players walk to
        // it. Ramping from the first frame instead gave them a target that moved
        // as fast as they did, and nobody ever arrived.
        releaseDelayFrames > 0
          ? clamp(
              (phaseFrameRef.current - setupFrames)
                / Math.max(1, releaseDelayFrames - setupFrames),
              0,
              1,
            )
          : 1,
        frameScale,
        // The box runs start when the taker starts their run-up and finish as
        // the delivery arrives; once the ball has landed everyone holds the
        // mark it found them on. A follow-up shot off a corner is shorter than
        // the setup window itself, so it gets no run at all.
        phaseStateRef.current === 'holding'
          || !currentPhase.setPiece
          || currentPhase.duration <= setupFrames
          ? 1
          : clamp(
              (phaseFrameRef.current - setupFrames) / (currentPhase.duration - setupFrames),
              0,
              1,
            ),
      );
      if (stoppage) {
        const gatherProgress = stoppageGatherProgress(stoppage.frame, stoppage.plan.holdFrames);
        for (let playerIndex = 0; playerIndex < 22; playerIndex++) {
          const player = playerPosRef.current[playerIndex];
          const gather = stoppageGatherTarget(
            playerIndex,
            player.x,
            player.y,
            stoppage.plan,
            gatherProgress,
          );
          if (!gather) continue;
          player.x = gather.x;
          player.y = gather.y;
        }
      }
      const pinnedPlayerIndices = new Set<number>();
      const holderOffset = isAttHome ? 0 : 11;
      pinnedPlayerIndices.add(holderOffset + ballHolderIdx);
      const eventAttacker = (isAttHome ? homeRoster : awayRoster)
        .find(player => player.playerId === directedActors.attackerId);
      if (eventAttacker) pinnedPlayerIndices.add(holderOffset + eventAttacker.slotIndex);
      if (directedActors.defenderId) {
        const defendingHome = !isAttHome;
        const defendingRoster = defendingHome ? homeRoster : awayRoster;
        const eventDefender = defendingRoster.find(player => player.playerId === directedActors.defenderId);
        if (eventDefender) pinnedPlayerIndices.add((defendingHome ? 0 : 11) + eventDefender.slotIndex);
      }
      separateActivePlayers(
        playerPosRef.current,
        activePlayerIndices,
        pinnedPlayerIndices,
        playerSeparationDistance(visualPlayerScale),
      );
      if (shootoutWaitScene) {
        // The wait belongs to the kick that is coming, so the two men on the
        // pitch stand exactly where that kick will stage them: the taker at the
        // start of the run-up and the keeper on the line. Writing them here —
        // after the movement layer and after separation, which are both still
        // steering from the kick that just finished — is what stops the next
        // kick from opening with both men teleporting.
        const waitAttackingHome = shootoutWaitScene.attackingHome;
        const waitAttackLayout = waitAttackingHome ? liveFormationLayouts.home : liveFormationLayouts.away;
        const waitDefendLayout = waitAttackingHome ? liveFormationLayouts.away : liveFormationLayouts.home;
        const takerSlot = slotForPlayer(
          waitAttackingHome ? homeRoster : awayRoster,
          shootoutWaitScene.event.playerId,
        );
        const keeperSlot = slotForPlayer(
          waitAttackingHome ? awayRoster : homeRoster,
          shootoutWaitScene.event.shootout?.goalkeeperId,
        );
        if (takerSlot !== undefined && keeperSlot !== undefined) {
          const waitPhase: PassPhase = {
            passerIdx: takerSlot,
            receiverIdx: takerSlot,
            attackingHome: waitAttackingHome,
            kind: 'shot',
            duration: 1,
            hold: 1,
            arc: 0,
            intercepted: false,
            setPiece: 'penalty',
            sourceOverride: {
              x: waitAttackingHome ? PENALTY_SOURCE_X : 1 - PENALTY_SOURCE_X,
              y: 0.5,
            },
          };
          const takerIndex = (waitAttackingHome ? 0 : 11) + takerSlot;
          const takerState = playerPosRef.current[takerIndex];
          const takerMark = setPiecePlayerTarget(
            takerIndex,
            waitAttackingHome,
            waitAttackLayout[takerSlot].role,
            waitPhase,
            waitAttackLayout,
            0,
          );
          if (takerState && takerMark) {
            takerState.x = takerMark.x;
            takerState.y = takerMark.y;
            takerState.vx = 0;
            takerState.vy = 0;
          }
          const keeperIndex = (waitAttackingHome ? 11 : 0) + keeperSlot;
          const keeperState = playerPosRef.current[keeperIndex];
          const keeperMark = setPiecePlayerTarget(
            keeperIndex,
            !waitAttackingHome,
            'GK',
            waitPhase,
            waitDefendLayout,
            1,
          );
          if (keeperState && keeperMark) {
            keeperState.x = keeperMark.x;
            keeperState.y = keeperMark.y;
            keeperState.vx = 0;
            keeperState.vy = 0;
          }
        }
      }
      // A strike peaks on the frame the ball leaves the foot, not in the middle
      // of the phase: a directed shot releases 26-36 frames into a 31-40 frame
      // phase, so the old mapping finished the swing before the ball had gone.
      const strikeProgress = strikeActionProgress(
        phaseFrameRef.current,
        currentPhase.releaseDelayFrames ?? 0,
      );

      // ── Draw players ──
      // A shootout draws only the taker and the keeper. Which two depends on
      // what the frame is holding: the kick that is being struck while it is
      // being struck, and otherwise the kick the frame belongs to — the one
      // that just finished while its outcome plays, the one that is coming for
      // the whole of the wait before it.
      const kickPlayingNow = Boolean(sequenceSceneRef.current?.event.shootout)
        && Boolean(sequenceRef.current[phaseIdxRef.current]);
      const shootoutDrawScene = !liveShootout
        ? null
        : kickPlayingNow
          ? sequenceSceneRef.current
          : shootoutHoldScene;
      const visiblePlayerIds = shootoutDrawScene
        ? new Set([
          shootoutDrawScene.event.playerId,
          shootoutDrawScene.event.shootout?.goalkeeperId,
        ].filter((playerId): playerId is string => Boolean(playerId)))
        : null;
      // Outside a shootout every active player is on the pitch, so the filter
      // was copying a list that had not changed, sixty times a second.
      const shootoutOnly = visiblePlayerIds && visiblePlayerIds.size > 0 ? visiblePlayerIds : null;
      const visibleHome = shootoutOnly
        ? activeHome.filter(player => shootoutOnly.has(player.playerId))
        : activeHome;
      const visibleAway = shootoutOnly
        ? activeAway.filter(player => shootoutOnly.has(player.playerId))
        : activeAway;
      const targetVisualScale = visualScaleForQuality(renderBudget.quality);
      // Eased per unit of match tempo, not per rendered frame. Every other
      // ease in this file already scales by frameScale; this one did not, so a
      // tier change on a machine that had just dropped to the 30fps cadence
      // took twice the wall-clock time to settle — the quality change was
      // stretched out exactly when the machine was least able to hide it.
      visualPlayerScale = easeVisualScale(visualPlayerScale, targetVisualScale.player, frameScale);
      visualBallScale = easeVisualScale(visualBallScale, targetVisualScale.ball, frameScale);
      const playerVisualScale = visualPlayerScale;
      const ballVisualScale = visualBallScale;
      // ── Players walking on and off ──
      // A walk outlives the beat that started it, so the list is advanced here
      // rather than with the board. A sent-off player stays in it until the
      // roster drops him, or he would pop back onto the pitch mid-walk.
      if (beatWalkRef.current.length > 0) {
        const figures = beatWalkRef.current;
        for (const figure of figures) figure.frames += frameScale;
        beatWalkRef.current = figures.filter(figure => (
          figure.frames < figure.maxFrames
          || (figure.keepWhileActive && activePlayerIndices.has(figure.stateIndex))
        ));
      }
      const walking = beatWalkRef.current;
      const hiddenWalkIndices = walking.length > 0
        ? new Set(walking.filter(figure => figure.hideRoster).map(figure => figure.stateIndex))
        : NO_HIDDEN_INDICES;

      // ── The challenge a turnover belongs to ──
      if (challengeRef.current) {
        challengeRef.current.frames -= frameScale;
        if (challengeRef.current.frames <= 0) challengeRef.current = null;
      }
      const challenge = challengeRef.current;

      // ── The referee ──
      // He trails play at a distance rather than standing on it, and when the
      // whistle goes he is the reason the ring of players has a centre.
      const refereeGoal = refereeTarget({
        ball: {
          x: clamp((displayBx - P) / fw, 0, 1),
          y: clamp((displayBy - P) / fh, 0, 1),
        },
        attackDirection: attackingRight ? 1 : -1,
        stoppageSpot: stoppage ? stoppage.plan.spot : null,
      });
      const previousReferee = refereeRef.current;
      const referee = previousReferee
        ? stepReferee(previousReferee, refereeGoal, frameScale)
        : refereeGoal;
      refereeRef.current = referee;
      const refereeSpeed = previousReferee
        ? Math.hypot(referee.x - previousReferee.x, referee.y - previousReferee.y)
          / Math.max(0.25, frameScale)
        : 0;
      refereeStrideRef.current += strideRateFor(refereeSpeed) * frameScale;

      // Everything that stands on the pitch goes into one list and is drawn
      // from the far touchline forward. The ball belongs in that list: a
      // defender standing in front of it is the strongest depth cue a flat
      // pitch cannot give, and it is free once the sort exists.
      drawables.length = 0;

      const ballGround = view.fromDrawing(displayBx, displayBy);
      drawables.push({
        depth: clamp((displayBy - P) / fh, 0, 1),
        draw: () => drawBroadcastBall(ctx, {
          view,
          ground: ballGround,
          arcLift: displayArcLift,
          spin: ballSpinRef.current,
          visualScale: ballVisualScale,
          orientation: orientationRef.current,
        }),
      });

      // A shootout draws only the taker and the keeper, so the referee sits it
      // out with everyone else.
      if (!shootoutOnly) {
        const refereeGround = view.fromDrawing(P + referee.x * fw, P + referee.y * fh);
        drawables.push({
          depth: clamp(referee.y, 0, 1),
          draw: () => drawBroadcastPlayer(ctx, {
            view,
            ground: refereeGround,
            dirX: ballGround.x - refereeGround.x,
            dirY: ballGround.y - refereeGround.y,
            color: REFEREE_KIT_COLOR,
            seed: 40,
            frame: clock,
            stridePhase: refereeStrideRef.current,
            speed: refereeSpeed,
            hasBall: false,
            highlighted: false,
            featured: false,
            teamSide: 'official',
            visualScale: playerVisualScale,
            orientation: orientationRef.current,
          }),
        });
      }

      // Both keeper kits are resolved once per frame rather than per figure:
      // the colour has to stay identical across the whole match or the keeper
      // appears to change shirt between cameras.
      const homeKeeperColor = keeperKitColor(homeColor, awayColor);
      const awayKeeperColor = keeperKitColor(awayColor, homeColor);

      // The wait belongs to the kick that is coming, so the two men on the
      // pitch are named by that kick. Without this they would be labelled and
      // posed by the kick that just finished — the wrong taker, the wrong
      // keeper, and a dive planned for a ball nobody has struck.
      const shootoutWaitActors = shootoutWaitScene
        ? actorsForEvent(shootoutWaitScene.event, live.allEvents)
        : null;

      const pushPlayer = (
        player: PitchRosterPlayer,
        stateIndex: number,
        color: string,
        teamSide: 'home' | 'away',
        hasBall: boolean,
      ): void => {
        const playerState = playerPosRef.current[stateIndex];
        // The two bodies a turnover belongs to. This is a second pose channel
        // rather than a replacement action: the player who won the ball is
        // usually also the one who plays the next pass, and his strike still
        // has to peak on the frame the ball leaves his foot.
        const challengePose = challenge
          ? stateIndex === challenge.challengerIndex
            ? { action: 'tackle' as const, progress: challengeProgress(challenge.frames) }
            : stateIndex === challenge.tackledIndex
              ? { action: 'stumble' as const, progress: challengeProgress(challenge.frames) }
              : undefined
          : undefined;
        // Per-frame displacement is a function of the frame step, so a
        // renderer that degraded to 30 fps reports every player at double
        // pace. Normalize back to a 60 fps frame before anything reads it as
        // a speed, or a slow machine shows the whole team sprinting on the
        // spot.
        const groundSpeed = Math.hypot(playerState.vx, playerState.vy)
          / Math.max(0.25, frameScale);
        const stridePhases = stridePhaseRef.current;
        const stridePhase = (stridePhases[stateIndex] ?? (stateIndex * 1.7) % (Math.PI * 2))
          + strideRateFor(groundSpeed) * frameScale;
        stridePhases[stateIndex] = stridePhase;
        const isEventPlayer = shootoutWaitActors
          ? shootoutWaitActors.attackerId === player.playerId
            || shootoutWaitActors.defenderId === player.playerId
          : directedActors.attackerId === player.playerId
            || directedActors.defenderId === player.playerId;
        const highlighted = shootoutWaitActors
          ? isEventPlayer
          : isEventPlayer || directedActors.creatorId === player.playerId;
        // Neither man is striking or diving during the wait, so neither of the
        // two poses that read from the loaded scene may be taken from it.
        const isAttacker = !shootoutWaitActors && directedActors.attackerId === player.playerId;
        const isDefender = !shootoutWaitActors && directedActors.defenderId === player.playerId;
        const isKeeper = player.position === 'GK';
        // The player who plays this pass strikes it whether or not the event
        // names them: a corner taker and an ordinary passer both swing a leg.
        const isPasser = !shootoutWaitActors && currentPhase.kind === 'pass'
          && stateIndex === (isAttHome ? 0 : 11) + currentPhase.passerIdx;
        // The dive is planned from two facts the engine already produced —
        // where the shot is going and where this keeper is standing — so a
        // beaten keeper comes up short instead of the save silently
        // happening off screen.
        const poseScene = shootoutWaitActors ? null : directedShotScene;
        const saveScene = isKeeper && isDefender && poseScene
          && poseScene.outcome === 'save'
          ? poseScene
          : null;
        // A miss the keeper could have gone for gets the same dive, and comes
        // up short. A miss that is nowhere near the goal gets none: a keeper
        // who dives at a ball three metres wide is a keeper who was beaten,
        // and the picture would be saying the wrong thing.
        const missScene = isKeeper
          && (teamSide === 'home') !== isAttHome
          && poseScene?.outcome === 'miss'
          && !keeperWatchesShot(poseScene.target.y)
          ? poseScene
          : null;
        const keeperScene = saveScene ?? missScene;
        // The dive is planned from where the keeper is going, not from where
        // the movement layer has got to. A shot is eighteen to fifty frames
        // and a keeper needs sixty-eight to reach top speed, so they were
        // still a metre or two short of their set position when the ball
        // arrived and the reach was measured from there — a save the engine
        // credited, drawn as a keeper who never got to it. Closing that gap
        // on the dive's own schedule puts the drawn save back on the ball.
        const keeperSetY = keeperScene
          ? keeperSetPosition(playerState.y, keeperScene.target.y)
          : null;
        const keeperDrawY = keeperSetY === null
          ? playerState.y
          : playerState.y
            + (keeperSetY - playerState.y) * keeperCommitProgress(phaseProgress);
        const keeperDive = keeperScene
          ? keeperDivePlan({
            targetY: keeperScene.target.y,
            keeperY: keeperDrawY,
            progress: phaseProgress,
            action: saveScene?.event.type === 'save' ? 'catch' : 'save',
          })
          : undefined;
        const receivingTouch = hasBall && currentPhase.kind === 'pass'
          && phaseStateRef.current === 'holding' && phaseFrameRef.current <= receptionFrames;
        const ground = view.fromDrawing(P + playerState.x * fw, P + keeperDrawY * fh);

        // Facing is resolved in screen space, not drawing space. Under a
        // camera those are not the same direction, and a player running at the
        // lens has to present a narrow silhouette rather than a wide one.
        let dirX = 0;
        let dirY = 0;
        const facingTarget = isAttacker
          ? { x: finalTargetX, y: finalTargetY }
          : isDefender || keeperScene
            ? { x: bx, y: by }
            : receivingTouch
              ? ballSourceRef.current
              : null;
        if (facingTarget) {
          const facingGround = view.fromDrawing(facingTarget.x, facingTarget.y);
          dirX = facingGround.x - ground.x;
          dirY = facingGround.y - ground.y;
        } else if (Math.hypot(playerState.vx, playerState.vy) > 1e-6) {
          const ahead = view.fromDrawing(
            P + (playerState.x + playerState.vx * 30) * fw,
            P + (playerState.y + playerState.vy * 30) * fh,
          );
          dirX = ahead.x - ground.x;
          dirY = ahead.y - ground.y;
        } else {
          // Standing still: look at the goal this player is attacking.
          const attacksRight = teamSide === 'home' ? isAttHome : !isAttHome;
          const goalGround = view.fromDrawing(
            attacksRight ? W - P : P,
            P + playerState.y * fh,
          );
          dirX = goalGround.x - ground.x;
          dirY = goalGround.y - ground.y;
        }
        if (shootoutWaitScene) {
          // Both men face the goal the next kick is taken at. `isAttHome` still
          // belongs to the kick that just finished, so every branch above would
          // point the taker at the end he is not about to shoot at.
          const nextGoalGround = view.fromDrawing(
            shootoutWaitScene.attackingHome ? W - P : P,
            P + playerState.y * fh,
          );
          dirX = nextGoalGround.x - ground.x;
          dirY = nextGoalGround.y - ground.y;
        }

        // A goal is the one moment the tactical picture stops mattering: the
        // side that scored celebrates and the beaten keeper sinks. Both poses
        // are read from the celebration counter the impact already started, so
        // nothing here invents a moment the simulation did not produce.
        const celebrating = goalCelebFrame.current > 0;
        const scoredByThisTeam = (teamSide === 'home') === goalCelebScoringHome.current;
        const celebrationAction = celebrating
          ? scoredByThisTeam
            ? 'celebrate' as const
            : isKeeper
              ? 'dejected' as const
              : undefined
          : undefined;
        // The pose ramps in over the first dozen frames of the celebration and
        // then holds; the counter itself runs out when the next attack starts.
        const celebrationProgress = clamp(
          (GOAL_CELEB_MAX_FRAMES - goalCelebFrame.current) / 14,
          0,
          1,
        );
        const action = celebrationAction
          ? celebrationAction
          : receivingTouch
            ? 'receive' as const
            : isAttacker && currentPhase.kind === 'shot'
              ? 'shot' as const
              : isPasser
                ? 'pass' as const
                : isDefender && (poseScene?.outcome === 'save' || poseScene?.outcome === 'block')
                  ? poseScene.outcome === 'save' && poseScene.event.type === 'save'
                    ? 'catch' as const
                    : poseScene.outcome
                  : undefined;
        const labelPlacement = resolveLabelPlacement(ground, W, H, cameraTransform);
        drawables.push({
          depth: clamp(keeperDrawY, 0, 1),
          draw: () => drawBroadcastPlayer(ctx, {
            view,
            ground,
            dirX,
            dirY,
            color,
            number: player.playerNumber,
            seed: stateIndex,
            frame: clock,
            stridePhase,
            speed: groundSpeed,
            hasBall,
            highlighted,
            featured: liveFeaturedPlayerIds.has(player.playerId),
            teamSide,
            kitPattern: teamSide === 'home' ? homeKitPattern : awayKitPattern,
            label: isEventPlayer ? player.playerName : undefined,
            labelPlacement,
            action,
            challenge: challengePose,
            isKeeper,
            keeperColor: teamSide === 'home' ? homeKeeperColor : awayKeeperColor,
            dive: keeperDive,
            diveWidthFraction: keeperDrawY,
            lengthFraction: playerState.x,
            diveTargetWidthFraction: poseScene?.target.y,
            diveTargetLengthFraction: poseScene?.target.x,
            actionProgress: celebrationAction
              ? celebrationProgress
              : receivingTouch
                ? phaseFrameRef.current / receptionFrames
                : action === 'shot' || action === 'pass'
                  ? strikeProgress
                  : phaseProgress,
            visualScale: playerVisualScale,
            orientation: orientationRef.current,
            reducedMotion,
          }),
        });
      };

      for (const player of visibleHome) {
        if (hiddenWalkIndices.has(player.slotIndex)) continue;
        pushPlayer(
          player,
          player.slotIndex,
          homeColor,
          'home',
          // Nobody has the ball at their feet while a shootout is holding:
          // the ball is on the spot or in the net, and the phase that would
          // name a holder belongs to a kick that is over.
          !shootoutHold && isAttHome && player.playerId === ballHolderId,
        );
      }
      for (const player of visibleAway) {
        if (hiddenWalkIndices.has(11 + player.slotIndex)) continue;
        pushPlayer(
          player,
          11 + player.slotIndex,
          awayColor,
          'away',
          !shootoutHold && !isAttHome && player.playerId === ballHolderId,
        );
      }

      // ── Players walking on and off ──
      // Drawn here rather than through the roster because the roster has
      // already made its decision about both of them: the player coming off
      // is not in it at all, and the one coming on is in it at a slot he has
      // not reached yet.
      for (const figure of walking) {
        const state = playerPosRef.current[figure.stateIndex];
        const to = figure.followState ? { x: state.x, y: state.y } : figure.to;
        const step = beatWalkStep(figure.from, to, figure.frames, figure.maxFrames);
        const speed = Math.hypot(step.vx, step.vy) / Math.max(0.25, frameScale);
        figure.stridePhase += strideRateFor(speed) * frameScale;
        const ground = view.fromDrawing(P + step.x * fw, P + step.y * fh);
        // Facing along the walk, in screen space, so a player walking at the
        // lens narrows the way a runner does.
        const ahead = view.fromDrawing(
          P + (step.x + (to.x - figure.from.x)) * fw,
          P + (step.y + (to.y - figure.from.y)) * fh,
        );
        const fadeIn = clamp(figure.frames / BEAT_WALK_FADE_FRAMES, 0, 1);
        const fadeOut = figure.followState
          ? 1
          : clamp((figure.maxFrames - figure.frames) / BEAT_WALK_FADE_FRAMES, 0, 1);
        const alpha = Math.min(fadeIn, fadeOut);
        const teamSide = figure.teamSide;
        drawables.push({
          depth: clamp(step.y, 0, 1),
          draw: () => drawBroadcastPlayer(ctx, {
            view,
            ground,
            dirX: ahead.x - ground.x,
            dirY: ahead.y - ground.y,
            color: teamSide === 'home' ? homeColor : awayColor,
            number: figure.playerNumber,
            seed: figure.seed,
            frame: clock,
            stridePhase: figure.stridePhase,
            speed,
            hasBall: false,
            highlighted: false,
            featured: false,
            teamSide,
            kitPattern: teamSide === 'home' ? homeKitPattern : awayKitPattern,
            isKeeper: figure.isKeeper,
            keeperColor: teamSide === 'home' ? homeKeeperColor : awayKeeperColor,
            alpha,
            visualScale: playerVisualScale,
            orientation: orientationRef.current,
          }),
        });
      }

      // Built on demand, not per frame: `render_game_to_text` is the only
      // reader and it is absent for a normal viewer. The closure keeps this
      // frame's own bindings, so a reader still sees the frame that drew it.
      debugFrameBuilderRef.current = () => ({
        coordinateSystem: 'normalized pitch: origin top-left, x right, y down',
        minute,
        playbackMode: livePlaybackMode,
        phase: phaseStateRef.current,
        attackingSide: isAttHome ? 'home' : 'away',
        event: directedShotScene
          ? {
              type: directedShotScene.event.type,
              outcome: directedShotScene.outcome,
              target: directedShotScene.target,
              ...directedActors,
            }
          : null,
        atmosphere,
        ball: {
          x: (displayBx - P) / fw,
          y: (displayBy - P) / fh,
          elevation: displayArcLift,
        },
        camera: {
          focusX: cameraRef.current.focusX / W,
          focusY: cameraRef.current.focusY / H,
          zoom: cameraRef.current.zoom,
        },
        rig: viewRigIdRef.current,
        viewCenterX: viewCenterXRef.current,
        shootoutBreak,
        shootoutHold,
        shootoutScene: shootoutDrawScene?.key ?? null,
        ballHolderId,
        lastTouchPlayerId,
        playback: {
          holdingClock: shouldHoldPlayback,
          sceneMinute: sequenceSceneRef.current?.event.minute ?? null,
          queuedScenes: queuedScenesRef.current.length,
        },
        impact: {
          goalShakeFrames: goalShakeRef.current?.frames ?? 0,
          crowdPulse: crowdPulseRef.current,
        },
        staging: {
          referee: { x: referee.x, y: referee.y },
          challenge: challenge
            ? {
                challengerIndex: challenge.challengerIndex,
                tackledIndex: challenge.tackledIndex,
                frames: challenge.frames,
              }
            : null,
          walking: walking.map(figure => {
            const state = playerPosRef.current[figure.stateIndex];
            const to = figure.followState ? { x: state.x, y: state.y } : figure.to;
            const step = beatWalkStep(figure.from, to, figure.frames, figure.maxFrames);
            return {
              stateIndex: figure.stateIndex,
              kind: figure.kind,
              frames: figure.frames,
              maxFrames: figure.maxFrames,
              x: step.x,
              y: step.y,
            };
          }),
        },
        formations: {
          home: { formation: liveHomeFormation, approach: liveHomeApproach },
          away: { formation: liveAwayFormation, approach: liveAwayApproach },
        },
        action: {
          kind: currentPhase.kind,
          setPiece: currentPhase.setPiece,
          restart: currentPhase.restart,
          pattern: currentPhase.pattern,
          stage: currentPhase.stage,
          passerIdx: currentPhase.passerIdx,
          receiverIdx: currentPhase.receiverIdx,
          sourceOverride: currentPhase.sourceOverride,
          targetOverride: currentPhase.targetOverride,
          progress: phaseProgress,
        },
        homeOnField: visibleHome.map(player => ({
          id: player.playerId,
          number: player.playerNumber,
          slot: player.slotIndex,
          x: playerPosRef.current[player.slotIndex].x,
          y: playerPosRef.current[player.slotIndex].y,
          featured: liveFeaturedPlayerIds.has(player.playerId),
        })),
        awayOnField: visibleAway.map(player => ({
          id: player.playerId,
          number: player.playerNumber,
          slot: player.slotIndex,
          x: playerPosRef.current[11 + player.slotIndex].x,
          y: playerPosRef.current[11 + player.slotIndex].y,
          featured: liveFeaturedPlayerIds.has(player.playerId),
        })),
        rendering: debugStateRef.current.rendering,
      });

      // ── Ball trail, under everything that stands on the pitch ──
      // Length and brightness follow the ball's speed: a ball rolling to a full
      // back leaves a short faint smear and a driven shot leaves the whole
      // history. Eased, because a ball that accelerates should build a blur
      // rather than switch one on.
      const bHist = ballHistory.current;
      trailGainRef.current += (ballTrailGain(ballTrailStep(bHist)) - trailGainRef.current) * 0.25;
      const trailGain = trailGainRef.current;
      for (let i = ballTrailStartIndex(trailGain, bHist.length); i < bHist.length - 1; i++) {
        const a = ballTrailAlpha(i, bHist.length, trailGain);
        const r = (1 + (i / bHist.length) * 1.8) * bHist[i].size;
        ctx.beginPath(); ctx.arc(bHist[i].x, bHist[i].y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fill();
      }

      // ── Depth-sorted figures and ball ──
      drawables.sort((left, right) => left.depth - right.depth);
      for (const drawable of drawables) drawable.draw();

      // ── Particles update + draw ──
      particlesRef.current = updateAndCullParticles(
        particlesRef.current,
        portraitMode ? W : H,
        renderBudget.particleCap,
        portraitMode,
        frameScale,
      );
      renderParticles(ctx, particlesRef.current);

      // ── Goal celebration, anchored to the projected goal mouth ──
      if (goalCelebFrame.current > 0) {
        goalCelebFrame.current = Math.max(0, goalCelebFrame.current - frameScale);
        // The side is snapshotted when the goal fires: `nearEvent` can become
        // undefined mid-celebration, because the window outlasts the ±1min
        // event lookup the rest of the frame relies on.
        drawBroadcastGoalCelebration(ctx, {
          view,
          celebFrame: goalCelebFrame.current,
          goalEnd: goalCelebRightSide.current ? 1 : 0,
          teamColor: goalCelebColor.current,
          ballGround: view.fromDrawing(bx, by),
          ballArcLift: ballArcLiftRef.current,
          animFrame: clock,
          orientation: orientationRef.current,
          reducedMotion,
        });
      }

      // ── Card or substitution, held at the touchline ──
      const beatScene = beatSceneRef.current;
      if (beatScene && beatScene.beat && beatFrameRef.current > 0) {
        beatFrameRef.current = Math.max(0, beatFrameRef.current - frameScale);
        const beatLabels = beatLabelsFor(beatScene, homeRoster, awayRoster);
        drawBroadcastBeat(ctx, {
          view,
          frame: beatFrameRef.current,
          beat: beatScene.beat,
          at: beatScene.target,
          teamColor: beatScene.attackingHome ? live.homeColor : live.awayColor,
          label: beatLabels.primary,
          secondaryLabel: beatLabels.secondary,
          orientation: orientationRef.current,
        });
        if (beatFrameRef.current === 0) beatSceneRef.current = null;
      }

      let outcomeLabel: {
        remainingFrames: number;
        outcome: Exclude<ShotOutcome, 'goal'>;
        x: number;
        y: number;
      } | null = null;
      if (shotOutcomeFrameRef.current > 0) {
        const remainingFrames = shotOutcomeFrameRef.current;
        const outcomeGround = view.fromDrawing(
          shotOutcomeTargetRef.current.x,
          shotOutcomeTargetRef.current.y,
        );
        drawBroadcastShotOutcome(
          ctx,
          remainingFrames,
          shotOutcomeRef.current,
          outcomeGround,
          view.unitsPerMeter * outcomeGround.scale,
          orientationRef.current,
        );
        const screenTarget = cameraPointToScreen(
          outcomeGround.x,
          outcomeGround.y,
          W,
          H,
          cameraTransform,
        );
        outcomeLabel = {
          remainingFrames,
          outcome: shotOutcomeRef.current,
          x: screenTarget.x,
          y: screenTarget.y,
        };
        shotOutcomeFrameRef.current = Math.max(0, shotOutcomeFrameRef.current - frameScale);
      }

      // Grade last, inside the camera transform, so it covers the celebration
      // and the shot outcome the way a real lens and a real colourist would.
      // The nameplate label is drawn after `restore()` and stays ungraded: it
      // is an overlay, not part of the picture.
      drawBroadcastGrade(ctx, view, {
        danger: renderAtmosphereRef.current.danger,
        tension,
        flash: goalFlash,
        celebrationColor,
      });

      ctx.restore();

      if (outcomeLabel) {
        drawShotOutcomeLabel(
          ctx,
          outcomeLabel.remainingFrames,
          outcomeLabel.outcome,
          outcomeLabel.x,
          outcomeLabel.y,
          frameCanvasSize.width,
          frameCanvasSize.height,
        );
      }

      // ── White flash on goal (drawn on top of everything, no shake) ──
      applyWhiteFlash(ctx, flashWhiteRef, frameCanvasSize.width, frameCanvasSize.height, frameScale);
      recordRenderDuration(performance.now() - renderStarted);

    }

    const runtime = mountPitchRuntime({
      canvas,
      getFrameStepMs: () => renderBudget.frameStepMs,
      getPlaybackPauseReason: () => {
        if (liveRef.current.finished) return 'completed';
        if (liveRef.current.halftime) return 'break';
        if (!liveRef.current.active) return 'paused';
        return 'none';
      },
      renderFrame,
      recordFrameInterval,
      onPaused: reason => updateRenderingDebug(false, reason),
      onAvailabilityChange: available => {
        liveRef.current.onPlaybackAvailabilityChange?.(available);
      },
    });
    const debugWindow = window as PitchDebugWindow;
    const advanceTime = (milliseconds: number) => runtime.advanceTime(milliseconds, FIXED_FRAME_MS);
    debugWindow.advanceTime = advanceTime;
    wakeRenderLoopRef.current = runtime.wake;
    return () => {
      runtime.dispose();
      resizeObserver.disconnect();
      motionQuery.removeEventListener?.('change', handleMotionPreferenceChange);
      debugFrameBuilderRef.current = null;
      wakeRenderLoopRef.current = () => undefined;
      if (debugWindow.advanceTime === advanceTime) delete debugWindow.advanceTime;
    };
    // Empty deps — render loop runs once for the lifetime of the component.
    // All reactive props are read via liveRef.current inside render().
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={canvasSizeAttr.width}
      height={canvasSizeAttr.height}
      data-testid="pitch-canvas"
      data-orientation={orientation}
      aria-label="比赛实时战术动画"
      style={{
        aspectRatio: String(canvasAspectRatio(orientation)),
        // A portrait pitch is tall by construction. Left uncapped it pushed the
        // progress bar, the current commentary and the collapsed feed toggle
        // clean out of the scroll region — 80 px of overflow on a 390x844 phone,
        // which hid the toggle completely. The cap is expressed as a width so
        // `aspect-ratio` still governs the height and the canvas keeps matching
        // the pitch exactly; a `max-height` here would break that invariant and
        // the single uniform drawing scale that depends on it. The chrome
        // budget itself lives in index.css as --pitch-chrome-budget so that
        // MatchLive growing its header cannot silently invalidate it.
        maxWidth: orientation === 'portrait'
          ? `calc((100dvh - var(--pitch-chrome-budget, 24rem)) * ${canvasAspectRatio(orientation)})`
          : undefined,
      }}
      className="mx-auto w-full rounded-md border border-emerald-900/30"
    />
  );
}

export default memo(PitchCanvas);

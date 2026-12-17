import { describe, expect, it } from 'vitest';
import {
  broadcastPlayerHeight,
  drawBroadcastPlayer,
  SPRINT_REFERENCE_SPEED,
  STRIDE_RATE_SPRINT,
  STRIDE_RATE_WALK,
  strideRateFor,
  type BroadcastChallengePose,
  type BroadcastPlayerAction,
} from './broadcast-figures';
import { createBroadcastView } from './broadcast-view';
import { CAMERA_RIGS, rigForMoment } from './projection';

const W = 520;
const H = 344;

/**
 * The fastest the movement layer can push a forward: jog pace for the role,
 * times the sprint boost, times the directed-recovery boost.
 */
const FULL_SPRINT = 0.00098 * 1.55 * 1.15;
/** A midfielder at cruise, with no sprint and no recovery boost. */
const MIDFIELDER_JOG = 0.00094;

interface Segment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  round: boolean;
  /** Stroke width at the moment the segment was drawn: legs, arms and the
   * torso outline are all round-capped at some point, and this is what tells
   * them apart. */
  width: number;
}

/**
 * A canvas context that records the stroked line segments instead of drawing
 * them, so a test can measure what the figure actually put on the pitch.
 */
function recordingContext(): {
  ctx: CanvasRenderingContext2D;
  segments: Segment[];
  texts: string[];
  alphas: number[];
} {
  const segments: Segment[] = [];
  const texts: string[] = [];
  const alphas: number[] = [];
  const alphaStack: number[] = [];
  let from: { x: number; y: number } | null = null;
  let path: { x0: number; y0: number; x1: number; y1: number }[] = [];
  let round = false;
  const target = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    get lineCap() { return round ? 'round' : 'butt'; },
    set lineCap(value: string) { round = value === 'round'; },
    beginPath() { from = null; path = []; },
    moveTo(x: number, y: number) { from = { x, y }; },
    lineTo(x: number, y: number) {
      if (!from) return;
      path.push({ x0: from.x, y0: from.y, x1: x, y1: y });
      from = { x, y };
    },
    // Only what is actually stroked reaches the record: the shorts, the shirt
    // and the kit pattern are filled shapes whose edges are not drawn, and
    // recording them anyway made a standing figure look like it had feet in
    // the air.
    stroke() {
      for (const segment of path) segments.push({ ...segment, round, width: target.lineWidth });
      // The opacity each stroke was actually drawn at, so a figure that fades
      // can be told from one that is simply drawn.
      alphas.push(target.globalAlpha);
      path = [];
    },
    fill() { path = []; },
    closePath() {},
    save() { alphaStack.push(target.globalAlpha); },
    restore() {
      const previous = alphaStack.pop();
      if (previous !== undefined) target.globalAlpha = previous;
    },
    translate() {},
    rotate() {},
    scale() {},
    clip() {},
    setLineDash() {},
    fillRect() {},
    strokeRect() {},
    arc() {},
    ellipse() {},
    fillText(text: string) { texts.push(text); },
    strokeText(text: string) { texts.push(text); },
    measureText: () => ({ width: 10 }),
  };
  return { ctx: target as unknown as CanvasRenderingContext2D, segments, texts, alphas };
}

function drawRunner(dirX: number, dirY: number, speed: number, stridePhase: number) {
  const view = createBroadcastView(rigForMoment('wide', true, 0.5, false), W, H, 'landscape');
  const ground = view.at(0.5, 0.5);
  const { ctx, segments } = recordingContext();
  drawBroadcastPlayer(ctx, {
    view,
    ground,
    dirX,
    dirY,
    color: '#2563eb',
    number: 9,
    seed: 3,
    frame: 0,
    stridePhase,
    speed,
    hasBall: false,
    highlighted: false,
    featured: false,
    teamSide: 'home',
  });
  const height = broadcastPlayerHeight(view, ground);
  // A leg is the only round-capped stroke that ends at the ground; the torso
  // the shorts and the kit pattern all stop well above it.
  const legs = segments.filter(
    segment => segment.round && Math.abs(segment.y1 - ground.y) < height * 0.3,
  );
  return {
    height,
    legs,
    swing: Math.max(0, ...legs.map(leg => Math.abs(leg.x1 - leg.x0))),
    lift: Math.max(0, ...legs.map(leg => ground.y - leg.y1)),
  };
}

describe('broadcast figure stride', () => {
  it('swings the legs the full amount at a sprint', () => {
    const sprint = drawRunner(1, 0, FULL_SPRINT, Math.PI / 2);

    expect(sprint.legs).toHaveLength(2);
    // 0.18 of the drawn height is 90% of the 0.2 the pose asks for. Under the
    // old 0.0055 reference this figure swung 0.064 of its height, which is
    // narrower than the line the leg is stroked with.
    expect(sprint.swing).toBeGreaterThan(sprint.height * 0.18);
  });

  it('keeps a jog visibly short of a sprint without going still', () => {
    const jog = drawRunner(1, 0, MIDFIELDER_JOG, Math.PI / 2);
    const sprint = drawRunner(1, 0, FULL_SPRINT, Math.PI / 2);

    expect(jog.swing).toBeGreaterThan(jog.height * 0.08);
    expect(jog.swing).toBeLessThan(sprint.swing * 0.85);
  });

  it('turns the stride into depth when the runner is coming at the lens', () => {
    const atLens = drawRunner(0, 1, FULL_SPRINT, Math.PI / 2);

    // Running straight at the camera there is no sideways stride to show, so
    // the legs must stop scissoring across the screen...
    expect(atLens.swing).toBeLessThan(atLens.height * 0.02);
    // ...and the motion has to survive as the near foot rising in frame.
    expect(atLens.lift).toBeGreaterThan(atLens.height * 0.05);
  });

  it('lifts the swinging foot by a share of the figure, not a fixed fraction of a pixel', () => {
    const across = drawRunner(1, 0, FULL_SPRINT, Math.PI / 2);

    expect(across.lift).toBeGreaterThan(across.height * 0.05);
  });

  it('paces the stride cycle between a walk and a sprint, never at a buzz', () => {
    const cyclesPerSecond = (rate: number) => (rate * 60) / (Math.PI * 2);

    expect(strideRateFor(0)).toBe(STRIDE_RATE_WALK);
    expect(strideRateFor(FULL_SPRINT)).toBeCloseTo(STRIDE_RATE_SPRINT, 10);
    // Two steps a second at a walk, four and a half at a sprint, and one
    // cycle here is two steps. The fixed 0.44 this replaced was 4.2 cycles a
    // second at every pace.
    expect(cyclesPerSecond(STRIDE_RATE_WALK)).toBeGreaterThan(1);
    expect(cyclesPerSecond(STRIDE_RATE_SPRINT)).toBeLessThan(2.4);
    expect(STRIDE_RATE_SPRINT).toBeGreaterThan(STRIDE_RATE_WALK * 1.8);
  });

  it('puts the fastest footballer the movement layer can produce at the top of the range', () => {
    expect(FULL_SPRINT / SPRINT_REFERENCE_SPEED).toBeGreaterThan(1);
    expect(MIDFIELDER_JOG / SPRINT_REFERENCE_SPEED).toBeGreaterThan(0.4);
    expect(MIDFIELDER_JOG / SPRINT_REFERENCE_SPEED).toBeLessThan(0.75);
  });
});

/**
 * A figure in a given pose, measured by the strokes it puts on the pitch.
 *
 * Legs and arms are both round-capped strokes, so they are told apart by the
 * width they are drawn with — the leg is always the wider of the two.
 */
function drawActor(
  action: BroadcastPlayerAction | undefined,
  actionProgress: number,
  frame: number,
  speed = 0,
  challenge?: BroadcastChallengePose,
  reducedMotion = false,
) {
  const view = createBroadcastView(rigForMoment('wide', true, 0.5, false), W, H, 'landscape');
  const ground = view.at(0.5, 0.5);
  const { ctx, segments } = recordingContext();
  drawBroadcastPlayer(ctx, {
    view,
    ground,
    dirX: 1,
    dirY: 0,
    color: '#2563eb',
    number: 9,
    seed: 0,
    frame,
    stridePhase: 0,
    speed,
    hasBall: false,
    highlighted: false,
    featured: false,
    teamSide: 'home',
    action,
    actionProgress,
    challenge,
    reducedMotion,
  });
  const height = broadcastPlayerHeight(view, ground);
  const legWidth = Math.max(0.8, height * 0.075);
  const armWidth = Math.max(0.7, height * 0.055);
  const legs = segments.filter(segment => segment.round && segment.width === legWidth);
  const arms = segments.filter(segment => segment.round && segment.width === armWidth);
  return {
    height,
    legs,
    arms,
    /** How far the feet are off the turf, in drawing units. */
    footLift: Math.max(0, ...legs.map(leg => ground.y - leg.y1)),
    /** Where the hips are, which is what a crouch moves. */
    hipY: Math.max(...legs.map(leg => leg.y0)),
    /** True when a hand ends above the shoulder it hangs from. */
    handsUp: arms.filter(arm => arm.y1 < arm.y0).length,
    /** How far apart the hips are drawn, which is what a widened stance moves. */
    stance: Math.max(...legs.map(leg => leg.x0)) - Math.min(...legs.map(leg => leg.x0)),
    /** How far the leading foot reaches along the facing. */
    reach: Math.max(...legs.map(leg => leg.x1 - leg.x0)),
  };
}

describe('goal celebration poses', () => {
  it('lifts a celebrating player off the turf with both hands up', () => {
    let peak = drawActor('celebrate', 1, 0);
    for (let frame = 1; frame <= 60; frame += 1) {
      const drawn = drawActor('celebrate', 1, frame);
      if (drawn.footLift > peak.footLift) peak = drawn;
    }

    // The hop is 0.16 of the height at the top of its cycle; a standing
    // figure puts its feet exactly on the ground.
    expect(peak.footLift).toBeGreaterThan(peak.height * 0.1);
    expect(peak.handsUp).toBe(2);
    expect(drawActor(undefined, 0, 0).footLift).toBe(0);
  });

  it('keeps a celebrating player on the ground until the pose has ramped in', () => {
    const ramping = drawActor('celebrate', 0, 0);

    expect(ramping.footLift).toBe(0);
    expect(ramping.handsUp).toBe(0);
  });

  it('shrinks the hop for a player who is still sprinting', () => {
    const still = drawActor('celebrate', 1, 14);
    const running = drawActor('celebrate', 1, 14, FULL_SPRINT);

    expect(running.footLift).toBeLessThan(still.footLift);
    expect(running.handsUp).toBe(2);
  });

  it('sinks a beaten keeper instead of leaving them standing', () => {
    const standing = drawActor(undefined, 0, 0);
    const beaten = drawActor('dejected', 1, 0);

    expect(beaten.hipY - standing.hipY).toBeGreaterThan(standing.height * 0.04);
    // Nothing to reach for: the arms stay down.
    expect(beaten.handsUp).toBe(0);
    expect(beaten.footLift).toBe(0);
  });

  it('keeps a celebrating player on the turf when less motion was asked for', () => {
    let peak = drawActor('celebrate', 1, 0, 0, undefined, true);
    for (let frame = 1; frame <= 60; frame += 1) {
      const drawn = drawActor('celebrate', 1, frame, 0, undefined, true);
      if (drawn.footLift > peak.footLift) peak = drawn;
    }

    // No hop at any point in the cycle — but the pose is unchanged, so the
    // celebration still reads as one.
    expect(peak.footLift).toBe(0);
    expect(peak.handsUp).toBe(2);
  });
});

describe('challenge poses', () => {
  it('lunges further than the same body standing still', () => {
    const standing = drawActor(undefined, 0, 0);
    const lunging = drawActor(undefined, 0, 0, 0, { action: 'tackle', progress: 1 / 3 });

    expect(lunging.reach).toBeGreaterThan(standing.reach + lunging.height * 0.2);
    expect(lunging.hipY).toBeGreaterThan(standing.hipY);
  });

  it('widens the stance of the player who lost the ball', () => {
    const standing = drawActor(undefined, 0, 0);
    const stumbling = drawActor(undefined, 0, 0, 0, { action: 'stumble', progress: 1 / 3 });

    expect(stumbling.stance).toBeGreaterThan(standing.stance * 1.5);
    expect(stumbling.handsUp).toBe(2);
    expect(stumbling.hipY).toBeGreaterThan(standing.hipY);
  });

  it('lands the lunge in the first third and has recovered by the end', () => {
    const start = drawActor(undefined, 0, 0, 0, { action: 'tackle', progress: 0 });
    const peak = drawActor(undefined, 0, 0, 0, { action: 'tackle', progress: 1 / 3 });
    const end = drawActor(undefined, 0, 0, 0, { action: 'tackle', progress: 1 });

    expect(start.reach).toBeCloseTo(0, 6);
    expect(end.reach).toBeCloseTo(0, 6);
    expect(peak.reach).toBeGreaterThan(peak.height * 0.2);
  });

  it('leaves the strike alone when the winner is also the passer', () => {
    // The player who wins the ball is usually the one who plays the next
    // pass, so the kick has to survive the lunge rather than be replaced.
    const pass = drawActor('pass', 0.5, 0);
    const passAndTackle = drawActor('pass', 0.5, 0, 0, { action: 'tackle', progress: 1 / 3 });

    expect(pass.reach).toBeGreaterThan(pass.height * 0.15);
    expect(passAndTackle.reach).toBeGreaterThan(pass.reach);
  });
});

describe('a figure that is not a player', () => {
  it('prints a squad number on a player and none on the referee', () => {
    const view = createBroadcastView(CAMERA_RIGS.box, W, H, 'landscape');
    const ground = view.at(0.5, 0.5);
    const draw = (number?: number): string[] => {
      const { ctx, texts } = recordingContext();
      drawBroadcastPlayer(ctx, {
        view,
        ground,
        dirX: 1,
        dirY: 0,
        color: '#111827',
        number,
        seed: 40,
        frame: 0,
        stridePhase: 0,
        speed: 0,
        hasBall: false,
        highlighted: false,
        featured: false,
        teamSide: 'official',
      });
      return texts;
    };

    expect(broadcastPlayerHeight(view, ground)).toBeGreaterThanOrEqual(15);
    expect(draw(9)).toContain('9');
    expect(draw(undefined)).toHaveLength(0);
  });

  it('fades a figure out instead of popping it off the pitch', () => {
    const view = createBroadcastView(rigForMoment('wide', true, 0.5, false), W, H, 'landscape');
    const ground = view.at(0.5, 0.5);
    const draw = (alpha: number) => {
      const { ctx, segments, alphas } = recordingContext();
      drawBroadcastPlayer(ctx, {
        view,
        ground,
        dirX: 1,
        dirY: 0,
        color: '#2563eb',
        number: 9,
        seed: 3,
        frame: 0,
        stridePhase: 0,
        speed: 0,
        hasBall: false,
        highlighted: false,
        featured: false,
        teamSide: 'home',
        alpha,
      });
      return { segments, alphas };
    };
    const opaque = draw(1);
    const fading = draw(0.4);
    const gone = draw(0);

    expect(opaque.segments.length).toBeGreaterThan(0);
    expect(opaque.alphas.every(alpha => alpha === 1)).toBe(true);
    expect(fading.segments.length).toBeGreaterThan(0);
    expect(fading.alphas.every(alpha => Math.abs(alpha - 0.4) < 1e-9)).toBe(true);
    expect(gone.segments).toHaveLength(0);
  });
});

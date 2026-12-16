export type RenderQuality = 'full' | 'constrained' | 'reduced' | 'degraded';

export interface RenderBudget {
  quality: RenderQuality;
  dprCap: number;
  particleCap: number;
  frameStepMs: number;
}

export interface RenderEnvironment {
  cssWidth: number;
  devicePixelRatio: number;
  reducedMotion: boolean;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export interface FramePressure {
  renderedFrames: number;
  consecutiveSlowFrames: number;
  consecutiveFastFrames: number;
  p95FrameIntervalMs: number;
  p95RenderMs: number;
}

/**
 * Marker size per quality tier. Lower tiers lose backing-store pixels, so the
 * markers are drawn larger to stay readable.
 *
 * Callers must ease toward these values rather than snapping: a tier change in
 * the middle of a match used to jump players by 11.5% and the ball by 14.8%
 * between two frames, which reads as a rendering glitch rather than a quality
 * adjustment.
 */
export interface VisualScale {
  player: number;
  ball: number;
}

const SIXTY_FPS_MS = 1000 / 60;
const THIRTY_FPS_MS = 1000 / 30;

// The warm-up is longer than the first twenty frames on purpose: those include
// canvas creation, first paint and roster building, none of which repeat, and
// they used to be able to push the rolling average past the degrade line.
const DEGRADE_WARMUP_FRAMES = 45;
const DEGRADE_SLOW_STREAK = 6;
const DEGRADE_P95_INTERVAL_MS = 33;
const DEGRADE_P95_RENDER_MS = 24;

// Recovery is slower and stricter than degradation so one healthy stretch
// cannot undo a real performance problem. Percentiles are used instead of
// averages because a single stall used to be able to hold the average over the
// line for a full sample window.
const RESTORE_MIN_FRAMES = 150;
const RESTORE_FAST_STREAK = 150;
const RESTORE_P95_INTERVAL_MS = 20;
const RESTORE_P95_RENDER_MS = 14;

export function selectRenderBudget(environment: RenderEnvironment): RenderBudget {
  if (environment.reducedMotion) {
    return { quality: 'reduced', dprCap: 1.5, particleCap: 60, frameStepMs: SIXTY_FPS_MS };
  }

  const constrained = environment.cssWidth <= 480
    || (environment.hardwareConcurrency ?? 8) <= 4
    || (environment.deviceMemory ?? 8) <= 4;
  if (constrained) {
    return { quality: 'constrained', dprCap: 2, particleCap: 180, frameStepMs: SIXTY_FPS_MS };
  }
  return {
    quality: 'full',
    dprCap: Math.min(2.5, Math.max(1, environment.devicePixelRatio)),
    particleCap: 350,
    frameStepMs: SIXTY_FPS_MS,
  };
}

export function visualScaleForQuality(quality: RenderQuality): VisualScale {
  return {
    player: quality === 'full' ? 1.04 : quality === 'reduced' ? 1.08 : 1.16,
    ball: quality === 'full' ? 1.08 : 1.24,
  };
}

/**
 * Share of the remaining gap a marker scale closes per 60 fps frame.
 *
 * A tier change used to snap: players jumped 11.5% and the ball 14.8% between
 * two frames, which reads as a rendering glitch rather than a quality change.
 */
export const VISUAL_SCALE_EASE = 0.06;

/**
 * One frame of easing toward a target scale, at that frame's own tempo.
 *
 * `frameScale` is how much of a 60 fps match-tempo step the frame is worth, so
 * a machine that has just dropped to the 30 fps cadence still settles in the
 * same wall-clock time rather than taking twice as long exactly when it can
 * least afford to. Exported so a test can state the per-frame step instead of
 * trusting the caller to keep easing.
 */
export function easeVisualScale(current: number, target: number, frameScale = 1): number {
  if (!Number.isFinite(current)) return target;
  if (!Number.isFinite(target)) return current;
  // A frame worth no match tempo moves nothing; a broken one still animates
  // rather than freezing the markers at whatever size they happened to be.
  const step = Number.isFinite(frameScale) ? Math.max(0, frameScale) : 1;
  return current + (target - current) * (1 - Math.pow(1 - VISUAL_SCALE_EASE, step));
}

export function shouldDegradeRenderBudget(pressure: FramePressure): boolean {
  if (pressure.renderedFrames < DEGRADE_WARMUP_FRAMES) return false;
  return pressure.consecutiveSlowFrames >= DEGRADE_SLOW_STREAK
    || pressure.p95FrameIntervalMs > DEGRADE_P95_INTERVAL_MS
    || pressure.p95RenderMs > DEGRADE_P95_RENDER_MS;
}

/**
 * True when a degraded budget has held a healthy cadence long enough to be
 * worth restoring. Frame intervals are recorded from the animation-frame
 * callback rather than from render calls, so they stay meaningful while the
 * simulation cadence is clamped to 30fps.
 */
export function shouldRestoreRenderBudget(pressure: FramePressure): boolean {
  if (pressure.renderedFrames < RESTORE_MIN_FRAMES) return false;
  return pressure.consecutiveFastFrames >= RESTORE_FAST_STREAK
    && pressure.p95FrameIntervalMs <= RESTORE_P95_INTERVAL_MS
    && pressure.p95RenderMs <= RESTORE_P95_RENDER_MS;
}

/**
 * Drops the simulation cadence and the particle budget, but never the backing
 * store.
 *
 * Changing dprCap here would resize the canvas mid-match and rescale every
 * marker at once, which is what made a degraded match look "broken" rather
 * than "cheaper". Tier changes are reversible through restoreRenderBudget, so
 * a transient stall now costs a few seconds of 30fps instead of a permanent
 * downgrade.
 */
/**
 * How much of a 60 fps match-tempo step one rendered frame is worth.
 *
 * The degraded tier halves the cadence to 30 fps. Every counter that drives
 * the match — the pass timeline, the shot outcome, the goal celebration, the
 * card beat, the idle cruise — advances once per rendered frame, so without
 * this the whole broadcast plays at whatever cadence the machine could
 * afford: half speed on a degraded one, and a ninety-minute match doubles
 * with it. Tempo belongs to wall-clock time; the cadence only decides how
 * smoothly that time is drawn.
 */
export function frameTempoScale(frameStepMs: number): number {
  if (!Number.isFinite(frameStepMs) || frameStepMs <= 0) return 1;
  return frameStepMs / SIXTY_FPS_MS;
}

export function degradeRenderBudget(current: RenderBudget): RenderBudget {
  if (current.quality === 'reduced' || current.quality === 'degraded') return current;
  return {
    ...current,
    quality: 'degraded',
    particleCap: Math.min(current.particleCap, 100),
    frameStepMs: THIRTY_FPS_MS,
  };
}

/**
 * Returns a degraded budget to the tier the environment actually warrants.
 * 'reduced' reflects a user motion preference, so it is never restored away
 * from.
 *
 * Callers own oscillation control: a device sitting on the boundary can
 * degrade and restore repeatedly, so the caller should stop restoring after a
 * couple of cycles.
 */
export function restoreRenderBudget(
  current: RenderBudget,
  environment: RenderEnvironment,
): RenderBudget {
  if (current.quality !== 'degraded') return current;
  const fresh = selectRenderBudget(environment);
  return fresh.quality === 'reduced' ? current : fresh;
}

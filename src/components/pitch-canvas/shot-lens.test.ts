import { describe, expect, it } from 'vitest';
import { BOX_CAMERA_REACH, BOX_CAMERA_RELEASE_REACH } from './projection';
import { INITIAL_SHOT_LENS, stepShotLens, type ShotLensState } from './shot-lens';

const FAR_FROM_GOAL = 1 - BOX_CAMERA_REACH - 0.2;
const INSIDE_REACH = 1 - BOX_CAMERA_REACH + 0.05;
const PAST_RELEASE = 1 - BOX_CAMERA_RELEASE_REACH - 0.05;

function step(
  state: ShotLensState,
  overrides: Partial<Parameters<typeof stepShotLens>[1]> = {},
): ShotLensState {
  return stepShotLens(state, {
    shotLive: true,
    resultBusy: false,
    urgent: true,
    attackingRight: true,
    ballLengthFraction: FAR_FROM_GOAL,
    ...overrides,
  });
}

describe('stepShotLens', () => {
  it('takes the tight camera mid-flight when the ball arrives near the goal', () => {
    const before = step(INITIAL_SHOT_LENS);
    expect(before.engaged).toBe(false);

    const taken = step(before, { ballLengthFraction: INSIDE_REACH });
    expect(taken.engaged).toBe(true);
    expect(taken.locked).toBe(true);
  });

  it('holds the shot until the outcome has played, even when the ball leaves the area', () => {
    const taken = step(INITIAL_SHOT_LENS, { ballLengthFraction: INSIDE_REACH });
    // A rebound or a deflection drifts the ball back out past the release reach
    // while the result is still on screen. v4.84.0 cut back to the main camera
    // here; a director holds the lens.
    const duringOutcome = step(taken, {
      shotLive: false,
      resultBusy: true,
      ballLengthFraction: PAST_RELEASE,
    });
    expect(duringOutcome).toEqual(taken);
  });

  it('holds the lens even if the moment stops being urgent mid-result', () => {
    const taken = step(INITIAL_SHOT_LENS, { ballLengthFraction: INSIDE_REACH });
    const duringOutcome = step(taken, {
      shotLive: false,
      resultBusy: true,
      urgent: false,
      ballLengthFraction: PAST_RELEASE,
    });
    expect(duringOutcome.engaged).toBe(true);
  });

  it('gives the shot back once the outcome has resolved', () => {
    const taken = step(INITIAL_SHOT_LENS, { ballLengthFraction: INSIDE_REACH });
    const released = step(taken, {
      shotLive: false,
      resultBusy: false,
      ballLengthFraction: PAST_RELEASE,
    });
    expect(released.engaged).toBe(false);
    expect(released.locked).toBe(false);
  });

  it('never takes the tight camera for a shot that stays outside the area', () => {
    let state = INITIAL_SHOT_LENS;
    for (const ballLengthFraction of [FAR_FROM_GOAL, 1 - BOX_CAMERA_REACH - 0.05, FAR_FROM_GOAL]) {
      state = step(state, { ballLengthFraction });
      expect(state.engaged).toBe(false);
      expect(state.locked).toBe(false);
    }
  });

  it('leaves open play on the main camera', () => {
    const state = step(INITIAL_SHOT_LENS, {
      shotLive: false,
      resultBusy: false,
      urgent: false,
      ballLengthFraction: INSIDE_REACH,
    });
    expect(state.engaged).toBe(false);
    expect(state.locked).toBe(false);
  });

  it('still releases on the hysteresis band once nothing is being struck', () => {
    // Engaged with the ball drifting into the band between the two reaches and
    // nothing in the air: the lens stays, exactly as boxCameraEngaged decides,
    // but the lock is gone so the next shot decides for itself.
    const taken = step(INITIAL_SHOT_LENS, { ballLengthFraction: INSIDE_REACH });
    const band = step(taken, {
      shotLive: false,
      resultBusy: false,
      ballLengthFraction: 1 - BOX_CAMERA_RELEASE_REACH + 0.02,
    });
    expect(band.engaged).toBe(true);
    expect(band.locked).toBe(false);
  });
});

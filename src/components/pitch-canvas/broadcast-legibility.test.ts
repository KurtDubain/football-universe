// What a viewer can actually tell apart, measured in the units the renderer
// draws in.
//
// `match-live-polish-plan.md` asked for three things this file supplies: a
// cross whose height is visible, a pressing side that can be told from a low
// block, and assertions about how the animation looks rather than only about
// whether the state machine is correct. Every distance below is projected
// through a real camera onto the 520 x 344 drawing space, because that is what
// a change of lens moves — a flat-space number says nothing about what the
// broadcast shows.

import { describe, expect, it } from 'vitest';
import {
  BALL_DIAMETER_METERS,
  CAMERA_RIGS,
  type CameraRigId,
} from './projection';
import { createBroadcastView } from './broadcast-view';
import {
  BALL_EXAGGERATION,
  MAX_BALL_RADIUS,
  MIN_BALL_RADIUS,
  broadcastPlayerHeight,
} from './broadcast-figures';
import { LOGICAL_PITCH_HEIGHT, LOGICAL_PITCH_WIDTH } from './geometry';
import { easeVisualScale, visualScaleForQuality } from './render-budget';
import { generateSequence, passArc, retargetPassToReceiver } from './sequence';
import { ARC_LIFT_SCALE, ROLE_MOTION, updatePlayerPositions } from './physics';
import {
  getFormationSlots,
  getTacticalFormationSlots,
  type FormationSlot,
  type PlayerState,
} from './types';

const W = LOGICAL_PITCH_WIDTH;
const H = LOGICAL_PITCH_HEIGHT;
const RIGS: CameraRigId[] = ['tactical', 'sideline', 'box'];
/** Near touchline, halfway and far touchline. */
const DEPTHS = [1, 0.5, 0] as const;

function ballRadius(unitsPerMeter: number, scale: number): number {
  return (BALL_DIAMETER_METERS / 2) * unitsPerMeter * scale * BALL_EXAGGERATION;
}

/** How many ball radii the ball is lifted off its own shadow, at the top of its arc. */
function peakLiftInRadii(rig: CameraRigId, depth: number, arc: number): number {
  const view = createBroadcastView(CAMERA_RIGS[rig], W, H, 'landscape');
  const ground = view.at(0.5, depth);
  return view.liftPixels(arc * ARC_LIFT_SCALE, ground.scale) / ballRadius(view.unitsPerMeter, ground.scale);
}

describe('ball height on screen', () => {
  it('lifts a cross clear of its own shadow on every camera', () => {
    // The directed cross is struck at an arc of 0.62 to 0.84. Four radii is the
    // floor at which a lifted ball reads as lifted rather than as a ball that
    // has drifted up the screen; the measured range is 6.2 to 8.4.
    for (const rig of RIGS) {
      for (const depth of DEPTHS) {
        for (const arc of [0.62, 0.73, 0.84]) {
          expect(peakLiftInRadii(rig, depth, arc)).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });

  it('makes height a property of the pass and not of the lens', () => {
    // Lift is drawn in drawing units and the ball is sized from the same
    // pixels-per-metre, so the ratio cancels every camera term. That is why a
    // change of rig cannot flatten a cross — and why it would be a bug if this
    // ever stopped holding.
    const reference = peakLiftInRadii('tactical', 1, 0.7);
    for (const rig of RIGS) {
      for (const depth of DEPTHS) {
        expect(peakLiftInRadii(rig, depth, 0.7)).toBeCloseTo(reference, 6);
      }
    }
  });

  it('keeps a driven ball near the grass, so that height means something', () => {
    // A counter is threaded into space and a cutback is played along the deck.
    // If everything climbed, the cross would stop reading as a cross. Three
    // radii is 0.76 of a drawn player height, inside the 0.8 ceiling
    // `sequence.test.ts` already holds a counter to.
    for (let travel = 0.05; travel <= 0.7; travel += 0.01) {
      for (const roll of [0, 0.5, 1]) {
        expect(peakLiftInRadii('sideline', 0.5, passArc(travel, 'counter', roll)))
          .toBeLessThanOrEqual(3);
      }
    }
    expect(peakLiftInRadii('sideline', 0.5, 0.06)).toBeLessThanOrEqual(1);
  });

  it('never has to clamp the ball to stay visible', () => {
    // The radius the ratio above is measured against is the drawn one, which
    // is floored and capped. A rig or an exaggeration that pushed the real
    // radius past either bound would make the height ratio a lie.
    for (const rig of RIGS) {
      for (const depth of DEPTHS) {
        const view = createBroadcastView(CAMERA_RIGS[rig], W, H, 'landscape');
        const ground = view.at(0.5, depth);
        const radius = ballRadius(view.unitsPerMeter, ground.scale);
        expect(radius).toBeGreaterThanOrEqual(MIN_BALL_RADIUS);
        expect(radius).toBeLessThanOrEqual(MAX_BALL_RADIUS);
      }
    }
  });
});

describe('tactical posture on screen', () => {
  const pressing = getTacticalFormationSlots('4-3-3', 'pressing');
  const lowBlock = getTacticalFormationSlots('4-3-3', 'low_block');

  function meanDepthGap(role: FormationSlot['role']): number {
    const pressed = pressing.filter(slot => slot.role === role);
    const dropped = lowBlock.filter(slot => slot.role === role);
    return pressed.reduce((sum, slot, index) => sum + (slot.x - dropped[index].x), 0) / pressed.length;
  }

  function widthSpan(slots: FormationSlot[]): number {
    const backs = slots.filter(slot => slot.role === 'DF');
    return Math.max(...backs.map(slot => slot.y)) - Math.min(...backs.map(slot => slot.y));
  }

  it('separates a press from a low block by a distance a viewer can read', () => {
    // Four player heights is the line between "a shape you can measure" and "a
    // shape you can see". The previous amplitudes measured 3.3 and 2.0.
    //
    // The two cameras that show a shape are held to that line. The box camera
    // frames a penalty area, where a whole team's width is not the subject and
    // perspective squeezes the far side: it measures 2.2, which is asserted as
    // a floor rather than as legibility.
    for (const rig of ['tactical', 'sideline'] as const) {
      const view = createBroadcastView(CAMERA_RIGS[rig], W, H, 'landscape');
      const ground = view.at(0.35, 0.5);
      const playerHeight = broadcastPlayerHeight(view, ground, 1);

      const depthGap = meanDepthGap('MF');
      const depthOnScreen = view.at(0.35 + depthGap, 0.5).x - view.at(0.35, 0.5).x;
      expect(depthOnScreen / playerHeight).toBeGreaterThanOrEqual(4);

      const spanGap = widthSpan(pressing) - widthSpan(lowBlock);
      const spanOnScreen = view.at(0.3, 0.5 + spanGap / 2).y - view.at(0.3, 0.5 - spanGap / 2).y;
      expect(spanOnScreen / playerHeight).toBeGreaterThanOrEqual(3);
    }

    const box = createBroadcastView(CAMERA_RIGS.box, W, H, 'landscape');
    const boxGround = box.at(0.35, 0.5);
    const boxPlayerHeight = broadcastPlayerHeight(box, boxGround, 1);
    const boxSpan = widthSpan(pressing) - widthSpan(lowBlock);
    const boxSpanOnScreen = box.at(0.3, 0.5 + boxSpan / 2).y - box.at(0.3, 0.5 - boxSpan / 2).y;
    expect(boxSpanOnScreen / boxPlayerHeight).toBeGreaterThanOrEqual(2);
  });

  it('keeps every posture of every formation on the pitch and ordered', () => {
    const formations = ['4-3-3', '4-2-3-1', '4-4-2', '5-4-1'] as const;
    const approaches = ['pressing', 'control', 'counter', 'low_block'] as const;

    for (const formation of formations) {
      const base = getFormationSlots(formation);
      for (const approach of approaches) {
        const slots = getTacticalFormationSlots(formation, approach);
        expect(slots).toHaveLength(11);
        expect(slots.every(slot => slot.x >= 0.05 && slot.x <= 0.62)).toBe(true);
        expect(slots.every(slot => slot.y >= 0.07 && slot.y <= 0.93)).toBe(true);
        // The keeper is the one player a posture never moves.
        expect(slots[0]).toEqual(base[0]);
      }

      const pressed = getTacticalFormationSlots(formation, 'pressing');
      const dropped = getTacticalFormationSlots(formation, 'low_block');
      expect(pressed.every((slot, index) => slot.x >= dropped[index].x)).toBe(true);
      expect(widthSpan(dropped)).toBeLessThan(widthSpan(base));
      expect(widthSpan(pressed)).toBeGreaterThan(widthSpan(base));
    }
  });
});

describe('animation sanity', () => {
  function livePlayers(): PlayerState[] {
    const slots = getFormationSlots('4-3-3');
    return Array.from({ length: 22 }, (_, index) => {
      const isHome = index < 11;
      const base = slots[index % 11];
      return { x: isHome ? base.x : 1 - base.x, y: base.y, vx: 0, vy: 0, sprintT: 0 };
    });
  }

  it('never moves a player further in one frame than a sprint carries them', () => {
    // Nothing in this pipeline may place a player rather than move them. The
    // ceiling is the fastest role at full sprint under the strongest urgency
    // boost, plus a margin for the separation pass that nudges overlapping
    // bodies apart: 0.00098 * 1.55 * 1.15 * 1.25 per frame, which is 0.23 m —
    // a snap to a formation slot from ten metres is forty times that.
    const ceiling = ROLE_MOTION.FW.speed * 1.55 * 1.15 * 1.25;
    let worst = 0;

    for (let seed = 1; seed <= 12; seed++) {
      const players = livePlayers();
      const { phases } = generateSequence(seed * 977, {
        attackingHome: seed % 2 === 0,
        forceShot: true,
        playerPositions: players,
      });
      let ballX = players[phases[0].passerIdx].x;
      let ballY = players[phases[0].passerIdx].y;
      const previous = players.map(player => ({ x: player.x, y: player.y }));

      for (let index = 0; index < phases.length; index++) {
        const live = players[phases[index].receiverIdx];
        const phase = retargetPassToReceiver(
          phases[index],
          { x: live.x, y: live.y },
          { teammates: players.slice(0, 11).map(player => ({ x: player.x, y: player.y })), ball: { x: ballX, y: ballY } },
        );
        const isShot = phase.kind === 'shot';
        const source = phase.sourceOverride ?? { x: ballX, y: ballY };
        const target = isShot
          ? { x: phase.attackingHome ? 1 : 0, y: 0.5 }
          : (phase.targetOverride ?? { x: 0.5, y: 0.5 });
        ballX = isShot ? source.x : target.x;
        ballY = isShot ? source.y : target.y;

        const total = phase.duration + phase.hold;
        for (let frame = 0; frame < total; frame++) {
          const t = Math.min(1, frame / phase.duration);
          updatePlayerPositions(
            players,
            source.x + (target.x - source.x) * t,
            source.y + (target.y - source.y) * t,
            'home',
            phase.passerIdx,
            phase,
            frame < phase.duration ? 'passing' : 'holding',
            null,
            0,
            undefined,
            undefined,
            t,
            undefined,
            undefined,
            frame,
            1,
          );
          for (let player = 0; player < players.length; player++) {
            const moved = Math.hypot(
              players[player].x - previous[player].x,
              players[player].y - previous[player].y,
            );
            worst = Math.max(worst, moved);
            previous[player] = { x: players[player].x, y: players[player].y };
          }
        }
      }
    }

    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(ceiling);
  });

  it('eases a quality change instead of resizing every marker at once', () => {
    // Snapping full -> constrained used to grow players 11.5% and the ball
    // 14.8% between two frames, which reads as a glitch rather than as a
    // cheaper render.
    const from = visualScaleForQuality('full');
    const to = visualScaleForQuality('constrained');

    expect((to.player - from.player) / from.player).toBeGreaterThan(0.1);
    expect((to.ball - from.ball) / from.ball).toBeGreaterThan(0.1);

    for (const frameScale of [1, 2]) {
      let player = from.player;
      let ball = from.ball;
      let worstPlayerStep = 0;
      let worstBallStep = 0;
      for (let frame = 0; frame < 240; frame++) {
        const nextPlayer = easeVisualScale(player, to.player, frameScale);
        const nextBall = easeVisualScale(ball, to.ball, frameScale);
        worstPlayerStep = Math.max(worstPlayerStep, Math.abs(nextPlayer - player) / player);
        worstBallStep = Math.max(worstBallStep, Math.abs(nextBall - ball) / ball);
        player = nextPlayer;
        ball = nextBall;
      }
      // Two percent of a marker in one frame is below what a viewer registers
      // as a jump, and it holds at the 30 fps cadence too.
      expect(worstPlayerStep).toBeLessThanOrEqual(0.02);
      expect(worstBallStep).toBeLessThanOrEqual(0.02);
      // And it still arrives: the whole point of easing is a bounded settle.
      expect(Math.abs(player - to.player)).toBeLessThan(0.001);
      expect(Math.abs(ball - to.ball)).toBeLessThan(0.001);
    }
  });

  it('never overshoots a target and survives a broken frame step', () => {
    expect(easeVisualScale(1.04, 1.16, 1)).toBeLessThan(1.16);
    expect(easeVisualScale(1.04, 1.16, 1)).toBeGreaterThan(1.04);
    // A frame worth no match tempo moves nothing.
    expect(easeVisualScale(1.04, 1.16, 0)).toBe(1.04);
    expect(easeVisualScale(1.04, 1.16, -3)).toBe(1.04);
    // A broken one animates at the normal rate rather than freezing the
    // markers, and a broken current value snaps to the target instead of
    // poisoning every later frame with NaN.
    expect(easeVisualScale(1.04, 1.16, Number.NaN)).toBe(easeVisualScale(1.04, 1.16, 1));
    expect(easeVisualScale(Number.NaN, 1.16, 1)).toBe(1.16);
    expect(easeVisualScale(1.04, Number.NaN, 1)).toBe(1.04);
  });
});

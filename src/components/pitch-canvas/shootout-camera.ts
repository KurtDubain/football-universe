// Which goal a penalty shootout is about to be decided at.
//
// The frame loop only ever queues the scenes of the minute that is playing, so
// for most of the wait between two kicks the queue is empty and the camera has
// nothing to read the next kick from. The match data does know: a kick is an
// event, the events are in order, and a scene built from one carries both the
// end it attacks and the key the frame loop marks as played.

import type { MatchEvent } from '../../types/match';
import { sceneForEvent, type EventScene } from './event-scene';

/**
 * Every shootout kick in the order they are taken, as scenes.
 *
 * The ordinal handed to `sceneForEvent` is the event's index in the list, which
 * is what `findEventScenes` uses for the same events — so the keys here are the
 * keys the frame loop records as played, and a kick cannot be mistaken for one
 * that has already been shown.
 */
export function shootoutKickScenesFor(
  events: readonly MatchEvent[],
  homeTeamId: string,
): EventScene[] {
  return events
    .map((event, index) => (event.shootout ? sceneForEvent(event, homeTeamId, index) : null))
    .filter((scene): scene is EventScene => scene !== null)
    // Stable, so two kicks in the same minute keep the order the match data
    // lists them in — which is the order they were taken.
    .sort((a, b) => a.event.minute - b.event.minute);
}

/**
 * The next kick the shootout still has to play, or `null` once it is decided.
 *
 * `activeKey` is skipped as well as the played ones: a kick that is on the
 * pitch right now is not the one the camera should be waiting for.
 */
export function nextShootoutKick(
  kicks: readonly EventScene[],
  playedKeys: ReadonlySet<string>,
  activeKey: string | null,
): EventScene | null {
  return kicks.find(scene => !playedKeys.has(scene.key) && scene.key !== activeKey) ?? null;
}

export interface ShootoutHoldInput {
  /** A shootout is being played. */
  liveShootout: boolean;
  /** A kick scene is loaded and its own sequence still has a phase to play. */
  kickOwnsFrame: boolean;
  /** The sequence has a phase at the index it is on. */
  hasLivePhase: boolean;
  /** A shot outcome or a goal celebration is still playing. */
  resultBusy: boolean;
  /** Frames left on a card or substitution board. */
  beatFrames: number;
  /** The kick that was played last. */
  lastKick: EventScene | null;
  /** The kick the match data still has to play. */
  nextKick: EventScene | null;
}

export interface ShootoutHold {
  /** Nothing may replace the sequence: there is no open play between two kicks. */
  hold: boolean;
  /** The kick the frame belongs to, or null when the whole pitch is drawn. */
  scene: EventScene | null;
  /** The kick being waited for, or null outside the wait. */
  waitScene: EventScene | null;
}

/**
 * What a frame between two shootout kicks is allowed to do.
 *
 * The renderer used to roll an open-play possession on underneath the kicks,
 * so the wait between two of them was spent watching twenty-two players pass
 * around the centre circle. The rule is that a kick owns the frame only while
 * its own sequence still has a phase to play; once it has run out, nothing
 * replaces it and the frame holds on the goal.
 *
 * `scene` is who is on the pitch while it holds — the kick that just finished
 * for as long as its outcome or celebration is playing, and the kick that is
 * coming for the whole of the wait. `waitScene` is narrower: it is the stretch
 * where the ball goes back on the spot and the two men are stood where the
 * next kick will find them, which is everything except the outcome.
 */
export function shootoutHoldFor(input: ShootoutHoldInput): ShootoutHold {
  const wait = input.liveShootout && !input.kickOwnsFrame;
  const hold = wait && !input.hasLivePhase;
  const onBreak = wait && !input.resultBusy && input.beatFrames <= 0;
  return {
    hold,
    scene: hold && input.beatFrames <= 0
      ? (input.resultBusy ? input.lastKick : input.nextKick)
      : null,
    waitScene: onBreak && input.nextKick ? input.nextKick : null,
  };
}

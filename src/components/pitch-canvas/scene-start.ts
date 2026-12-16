import type { MatchEvent } from '../../types/match';
import type { EventScene } from './event-scene';

/**
 * Which scene the frame loop may start next.
 *
 * Two rules live here, and both exist because of what v4.84.0 shipped.
 *
 * 1. A scene that has already played can never start again, so it must never be
 *    able to sit at the head of the queue. The frame loop used to drop the head
 *    only when a scene actually started, so a played scene that found its way
 *    back into the queue blocked everything behind it for the rest of the match
 *    and the clock froze on the minute that carried two shots.
 *
 * 2. A scene whose event the playback is not waiting on must not start. Its
 *    outcome cue is the only thing that commits the event, and the reducer
 *    refuses a cue for anything but the pending event — so starting early drew
 *    a goal the score never counted, and nothing could replay it afterwards
 *    because the played set and the emitted cue ids are never cleared.
 *
 * Beats are exempt from rule 2: a card or a substitution is committed by the
 * clock landing on its minute, so the picture never has to wait for a pending
 * event before it shows one.
 */
export interface SceneStartInput {
  /** Queued scenes for this minute, in the order they should play. */
  queue: readonly EventScene[];
  /** The scene the props point at, used when the queue holds nothing startable. */
  eventScene: EventScene | null;
  /** Keys of the scenes that have already played. */
  playedKeys: ReadonlySet<string>;
  /** The event the playback clock is holding for, if any. */
  pendingEvent: MatchEvent | null;
  /** No directed phase is mid-flight and no result presentation is running. */
  canStart: boolean;
}

export interface SceneStartDecision {
  /** Leading queue entries that can never start and have to be dropped. */
  dropFromQueue: number;
  /** The scene to start, or null when nothing may start this frame. */
  scene: EventScene | null;
}

/**
 * Whether a scene's event is only revealed by its own outcome cue.
 *
 * Every scene is either a beat or an event the playback holds for: `sceneForEvent`
 * returns null for anything that is not a shot, a corner, a free kick or a beat,
 * and those three are exactly the events `requiresPresentationCommit` gates.
 */
export function sceneNeedsPresentationCommit(scene: EventScene): boolean {
  return scene.outcome !== 'beat';
}

function canPlay(
  scene: EventScene,
  playedKeys: ReadonlySet<string>,
  pendingEvent: MatchEvent | null,
): boolean {
  if (playedKeys.has(scene.key)) return false;
  if (!sceneNeedsPresentationCommit(scene)) return true;
  return pendingEvent !== null && scene.event === pendingEvent;
}

/**
 * Pick the scene to start, and say how many dead entries to drop first.
 *
 * A queue entry that is not startable yet does not block the ones behind it:
 * the pending event's scene is looked up wherever it is, because the queue is a
 * source of candidates rather than a strict head-of-line queue.
 */
export function selectSceneToStart(input: SceneStartInput): SceneStartDecision {
  const { queue, eventScene, playedKeys, pendingEvent, canStart } = input;

  let dropFromQueue = 0;
  while (dropFromQueue < queue.length && playedKeys.has(queue[dropFromQueue].key)) dropFromQueue++;

  if (!canStart) return { dropFromQueue, scene: null };

  for (let index = dropFromQueue; index < queue.length; index++) {
    const scene = queue[index];
    if (canPlay(scene, playedKeys, pendingEvent)) return { dropFromQueue, scene };
  }

  if (eventScene && canPlay(eventScene, playedKeys, pendingEvent)) {
    return { dropFromQueue, scene: eventScene };
  }

  return { dropFromQueue, scene: null };
}

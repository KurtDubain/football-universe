import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '../../types/match';
import { sceneForEvent, type EventScene } from './event-scene';
import { selectSceneToStart } from './scene-start';

const goal = (minute: number, playerId: string): MatchEvent => ({
  minute,
  type: 'goal',
  teamId: 'home',
  playerId,
  description: `${playerId} scores`,
});

const card = (minute: number, playerId: string): MatchEvent => ({
  minute,
  type: 'yellow_card',
  teamId: 'home',
  playerId,
  description: `${playerId} is booked`,
});

function sceneFor(event: MatchEvent, ordinal: number): EventScene {
  const scene = sceneForEvent(event, 'home', ordinal);
  if (!scene) throw new Error(`expected a scene for ${event.type}`);
  return scene;
}

const firstGoal = goal(40, 'home-10');
const secondGoal = goal(40, 'home-11');
const firstScene = sceneFor(firstGoal, 4);
const secondScene = sceneFor(secondGoal, 6);

describe('selectSceneToStart', () => {
  it('starts the scene the playback is waiting on', () => {
    const decision = selectSceneToStart({
      queue: [firstScene],
      eventScene: firstScene,
      playedKeys: new Set(),
      pendingEvent: firstGoal,
      canStart: true,
    });
    expect(decision.scene).toBe(firstScene);
    expect(decision.dropFromQueue).toBe(0);
  });

  it('refuses a scene whose event the playback is not waiting on', () => {
    // v4.84.0: the second goal of a minute started while nothing was pending,
    // its outcome cue was refused, and the score never counted it.
    const decision = selectSceneToStart({
      queue: [secondScene],
      eventScene: firstScene,
      playedKeys: new Set([firstScene.key]),
      pendingEvent: null,
      canStart: true,
    });
    expect(decision.scene).toBeNull();
  });

  it('starts the second goal of a minute once it becomes pending', () => {
    const decision = selectSceneToStart({
      queue: [secondScene],
      eventScene: secondScene,
      playedKeys: new Set([firstScene.key]),
      pendingEvent: secondGoal,
      canStart: true,
    });
    expect(decision.scene).toBe(secondScene);
  });

  it('drops played entries from the head instead of letting them block the queue', () => {
    const decision = selectSceneToStart({
      queue: [firstScene, secondScene],
      eventScene: secondScene,
      playedKeys: new Set([firstScene.key]),
      pendingEvent: secondGoal,
      canStart: true,
    });
    expect(decision.dropFromQueue).toBe(1);
    expect(decision.scene).toBe(secondScene);
  });

  it('finds the pending scene behind an entry that cannot start yet', () => {
    const blocked = sceneFor(goal(40, 'home-9'), 2);
    const decision = selectSceneToStart({
      queue: [blocked, secondScene],
      eventScene: secondScene,
      playedKeys: new Set(),
      pendingEvent: secondGoal,
      canStart: true,
    });
    expect(decision.scene).toBe(secondScene);
    expect(decision.dropFromQueue).toBe(0);
  });

  it('falls back to the event scene when the queue does not hold the pending one', () => {
    const decision = selectSceneToStart({
      queue: [],
      eventScene: secondScene,
      playedKeys: new Set([firstScene.key]),
      pendingEvent: secondGoal,
      canStart: true,
    });
    expect(decision.scene).toBe(secondScene);
  });

  it('plays a beat without a pending event', () => {
    const booking = card(40, 'home-4');
    const beatScene = sceneFor(booking, 8);
    const decision = selectSceneToStart({
      queue: [beatScene],
      eventScene: beatScene,
      playedKeys: new Set(),
      pendingEvent: null,
      canStart: true,
    });
    expect(decision.scene).toBe(beatScene);
  });

  it('never returns a scene that already played', () => {
    const decision = selectSceneToStart({
      queue: [firstScene],
      eventScene: firstScene,
      playedKeys: new Set([firstScene.key]),
      pendingEvent: firstGoal,
      canStart: true,
    });
    expect(decision.scene).toBeNull();
    expect(decision.dropFromQueue).toBe(1);
  });

  it('starts nothing while a directed phase or a result presentation is running', () => {
    const decision = selectSceneToStart({
      queue: [firstScene, secondScene],
      eventScene: firstScene,
      playedKeys: new Set([firstScene.key]),
      pendingEvent: secondGoal,
      canStart: false,
    });
    expect(decision.scene).toBeNull();
    // Dead entries are still reported, so the caller can drop them.
    expect(decision.dropFromQueue).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '../../types/match';
import { findEventScenes } from './event-scene';
import { nextShootoutKick, shootoutHoldFor, shootoutKickScenesFor } from './shootout-camera';

function kick(
  teamId: string,
  minute: number,
  kickNumber: number,
  outcome: 'scored' | 'saved' | 'off_target' | 'woodwork' = 'scored',
): MatchEvent {
  return {
    type: outcome === 'scored' ? 'penalty_goal' : 'penalty_miss',
    teamId,
    minute,
    description: `shootout kick ${kickNumber}`,
    shootout: {
      kickNumber,
      round: Math.ceil(kickNumber / 2),
      teamKickNumber: Math.ceil(kickNumber / 2),
      suddenDeath: false,
      outcome,
      goalkeeperId: teamId === 'HOME' ? 'AWAY-1' : 'HOME-1',
    },
  };
}

describe('shootout camera', () => {
  it('lists every kick in the order they are taken', () => {
    const events = [
      kick('HOME', 121, 1),
      kick('AWAY', 122, 2),
      kick('HOME', 123, 3, 'saved'),
    ];

    expect(shootoutKickScenesFor(events, 'HOME').map(scene => scene.event.shootout?.kickNumber))
      .toEqual([1, 2, 3]);
  });

  it('carries the end each kick attacks', () => {
    // Home attacks one end and away the other, and the camera has to be on the
    // goal the next kick is taken at rather than the one the last kick went in.
    const scenes = shootoutKickScenesFor([kick('HOME', 121, 1), kick('AWAY', 122, 2)], 'HOME');

    expect(scenes.map(scene => scene.attackingHome)).toEqual([true, false]);
  });

  it('keys a kick exactly as the minute lookup does', () => {
    // The frame loop marks scenes as played by key. A key built here that
    // differed from the one `findEventScenes` produces would make the camera
    // wait for a kick that has already been shown.
    const events = [kick('HOME', 121, 1), kick('AWAY', 122, 2), kick('HOME', 123, 3)];

    for (const scene of shootoutKickScenesFor(events, 'HOME')) {
      const fromMinute = findEventScenes(events, scene.event.minute, 'HOME');
      expect(fromMinute.map(entry => entry.key)).toContain(scene.key);
    }
  });

  it('skips open-play events that are not kicks', () => {
    const events: MatchEvent[] = [
      { type: 'goal', teamId: 'HOME', minute: 90, description: 'goal' },
      kick('HOME', 121, 1),
    ];

    expect(shootoutKickScenesFor(events, 'HOME')).toHaveLength(1);
  });

  it('finds the first kick that has not been played', () => {
    const scenes = shootoutKickScenesFor(
      [kick('HOME', 121, 1), kick('AWAY', 122, 2), kick('HOME', 123, 3)],
      'HOME',
    );
    const played = new Set([scenes[0].key, scenes[1].key]);

    expect(nextShootoutKick(scenes, played, null)?.event.shootout?.kickNumber).toBe(3);
  });

  it('ignores the kick that is on the pitch right now', () => {
    const scenes = shootoutKickScenesFor([kick('HOME', 121, 1), kick('AWAY', 122, 2)], 'HOME');

    expect(nextShootoutKick(scenes, new Set(), scenes[0].key)?.event.shootout?.kickNumber).toBe(2);
  });

  it('has nothing left to wait for once every kick has been played', () => {
    const scenes = shootoutKickScenesFor([kick('HOME', 121, 1)], 'HOME');

    expect(nextShootoutKick(scenes, new Set([scenes[0].key]), null)).toBeNull();
  });
});

describe('shootout hold', () => {
  const scenes = shootoutKickScenesFor(
    [kick('HOME', 121, 1), kick('AWAY', 122, 2)],
    'HOME',
  );
  const last = scenes[0];
  const next = scenes[1];

  const base = {
    liveShootout: true,
    kickOwnsFrame: false,
    hasLivePhase: false,
    resultBusy: false,
    beatFrames: 0,
    lastKick: last,
    nextKick: next,
  };

  it('lets a kick that is still playing own the frame', () => {
    const hold = shootoutHoldFor({ ...base, kickOwnsFrame: true, hasLivePhase: true });

    expect(hold).toEqual({ hold: false, scene: null, waitScene: null });
  });

  it('stands the sequence loader down once a kick has run out of phases', () => {
    // The defect this fixes: a spent kick used to be replaced by an open-play
    // continuation, which put twenty-two players passing around the centre
    // circle in the middle of a penalty shootout.
    expect(shootoutHoldFor(base).hold).toBe(true);
  });

  it('leaves open play alone before the first kick', () => {
    // A continuation already loaded when the shootout begins keeps playing
    // until the first kick takes the frame; it is not thrown away mid-pass.
    const hold = shootoutHoldFor({ ...base, hasLivePhase: true });

    expect(hold.hold).toBe(false);
  });

  it('holds the kick that just finished while its outcome is playing', () => {
    const hold = shootoutHoldFor({ ...base, resultBusy: true });

    expect(hold.scene).toBe(last);
    // The ball stays where the kick left it, so this is not the wait.
    expect(hold.waitScene).toBeNull();
  });

  it('hands the frame to the next kick for the wait', () => {
    const hold = shootoutHoldFor(base);

    expect(hold.scene).toBe(next);
    expect(hold.waitScene).toBe(next);
  });

  it('draws the whole pitch once the shootout has been decided', () => {
    const hold = shootoutHoldFor({ ...base, nextKick: null });

    expect(hold).toEqual({ hold: true, scene: null, waitScene: null });
  });

  it('stands aside for a card or a substitution board', () => {
    const hold = shootoutHoldFor({ ...base, beatFrames: 40 });

    expect(hold).toEqual({ hold: true, scene: null, waitScene: null });
  });

  it('does nothing outside a shootout', () => {
    const hold = shootoutHoldFor({ ...base, liveShootout: false });

    expect(hold).toEqual({ hold: false, scene: null, waitScene: null });
  });
});

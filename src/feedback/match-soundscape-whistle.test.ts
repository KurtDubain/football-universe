import { describe, expect, it } from 'vitest';
import type { RoutineBeat, RoutineBeatKind } from '../components/match-live/routine-timeline';
import {
  shouldWhistleForBeat,
  STOPPAGE_WHISTLE_CUE,
} from './match-soundscape';

function beat(kind: RoutineBeatKind, id = `routine:12:${kind}:home`): RoutineBeat {
  return { id, minute: 12, kind, teamId: 'home' };
}

describe('routine beat stoppage whistle', () => {
  it('whistles once for a foul beat and then consumes that beat id', () => {
    const foul = beat('foul');
    let lastWhistledId: string | null = null;

    expect(shouldWhistleForBeat(foul, lastWhistledId)).toBe(true);
    lastWhistledId = foul.id;
    expect(shouldWhistleForBeat(foul, lastWhistledId)).toBe(false);
    // A re-render produces an equal beat object; the id still blocks a repeat.
    expect(shouldWhistleForBeat({ ...foul }, lastWhistledId)).toBe(false);
  });

  it('allows the next foul beat after an earlier one has been whistled', () => {
    const first = beat('foul', 'routine:12:foul:home');
    const second = beat('foul', 'routine:40:foul:away');

    expect(shouldWhistleForBeat(second, first.id)).toBe(true);
  });

  it('never whistles for corner, save, or shot_off_target beats', () => {
    for (const kind of ['corner', 'save', 'shot_off_target'] as const) {
      const nonFoul = beat(kind);
      expect(shouldWhistleForBeat(nonFoul, null)).toBe(false);
      expect(shouldWhistleForBeat(nonFoul, nonFoul.id)).toBe(false);
    }
  });

  it('does not whistle without a beat', () => {
    expect(shouldWhistleForBeat(null, null)).toBe(false);
    expect(shouldWhistleForBeat(undefined, 'routine:12:foul:home')).toBe(false);
  });

  it('reports a dedicated cue name for the stoppage whistle', () => {
    expect(STOPPAGE_WHISTLE_CUE).toBe('stoppage_whistle');
  });
});

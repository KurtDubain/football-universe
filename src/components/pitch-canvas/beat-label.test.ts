import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '../../types/match';
import type { PitchRosterPlayer } from './lineup';
import { beatLabelsFor } from './beat-label';

function rosterPlayer(
  playerId: string,
  playerNumber: number,
  playerName: string,
  slotIndex = 0,
): PitchRosterPlayer {
  return {
    playerId,
    playerName,
    playerNumber,
    position: 'MF',
    slotIndex,
    enteredMinute: 0,
    exitedMinute: 90,
  };
}

function event(overrides: Partial<MatchEvent> & Pick<MatchEvent, 'type'>): MatchEvent {
  return {
    minute: 60,
    teamId: 'home',
    description: '',
    ...overrides,
  };
}

const HOME: PitchRosterPlayer[] = [
  rosterPlayer('p9', 9, '主队九号', 8),
  rosterPlayer('p12', 19, '主队替补', 9),
];
const AWAY: PitchRosterPlayer[] = [rosterPlayer('a4', 4, '客队四号', 3)];

describe('beatLabelsFor', () => {
  it('names a card from the roster, number first', () => {
    const labels = beatLabelsFor(
      { event: event({ type: 'yellow_card', playerId: 'p9' }), beat: 'yellow_card', attackingHome: true },
      HOME,
      AWAY,
    );
    expect(labels).toEqual({ primary: '9 主队九号' });
  });

  it('reads the roster on the side the event belongs to', () => {
    const labels = beatLabelsFor(
      { event: event({ type: 'red_card', playerId: 'a4', teamId: 'away' }), beat: 'red_card', attackingHome: false },
      HOME,
      AWAY,
    );
    expect(labels.primary).toBe('4 客队四号');
  });

  it('names both players on a substitution board', () => {
    const labels = beatLabelsFor(
      {
        event: event({
          type: 'substitution',
          playerInId: 'p12',
          playerOutId: 'p9',
          playerInName: '主队替补',
          playerOutName: '主队九号',
        }),
        beat: 'substitution',
        attackingHome: true,
      },
      HOME,
      AWAY,
    );
    expect(labels).toEqual({ primary: '↑ 19 主队替补', secondary: '↓ 9 主队九号' });
  });

  it('falls back to the event names when the roster has no entry', () => {
    const labels = beatLabelsFor(
      {
        event: event({
          type: 'substitution',
          playerInId: 'unknown-in',
          playerOutId: 'unknown-out',
          playerInName: '换上的球员',
          playerOutName: '换下的球员',
        }),
        beat: 'substitution',
        attackingHome: true,
      },
      HOME,
      AWAY,
    );
    expect(labels).toEqual({ primary: '↑ 换上的球员', secondary: '↓ 换下的球员' });
  });

  it('keeps the board when only one of the two players is identifiable', () => {
    const labels = beatLabelsFor(
      {
        event: event({
          type: 'substitution',
          playerInId: 'p12',
          playerOutId: 'unknown-out',
        }),
        beat: 'substitution',
        attackingHome: true,
      },
      HOME,
      AWAY,
    );
    expect(labels).toEqual({ primary: '↑ 19 主队替补', secondary: undefined });
  });

  it('draws no plate when nothing identifies the player', () => {
    const labels = beatLabelsFor(
      { event: event({ type: 'yellow_card' }), beat: 'yellow_card', attackingHome: true },
      HOME,
      AWAY,
    );
    expect(labels).toEqual({ primary: '' });
  });
});

// The name plate under a card or a substitution board.
//
// Reads the roster rather than the event description: descriptions are prose
// written for the feed, and a broadcast caption is a name and a number. When
// the roster has no entry — a player who never appeared in this match's
// snapshot — the event's own name field is used, because a plate with a name
// and no number still tells the viewer who it was.
//
// A substitution event carries no `playerId` at all: it names the player
// coming on and the player going off in their own fields, so a board that only
// looked up `playerId` drew two arrows and no name at all.

import type { MatchEvent } from '../../types/match';
import type { PitchRosterPlayer } from './lineup';

export interface BeatLabelInput {
  event: MatchEvent;
  /** Which board this is, or null when the event is not a beat. */
  beat?: 'yellow_card' | 'red_card' | 'substitution' | null;
  attackingHome: boolean;
}

export interface BeatLabels {
  /** The player the plate is about. Empty draws no plate. */
  primary: string;
  /** The player going off, on a substitution board only. */
  secondary?: string;
}

function plateFor(
  roster: readonly PitchRosterPlayer[],
  playerId: string | undefined,
  fallbackName: string | undefined,
): string {
  const player = playerId ? roster.find(entry => entry.playerId === playerId) : undefined;
  if (player?.playerName) return player.playerNumber + ' ' + player.playerName;
  return fallbackName ?? '';
}

export function beatLabelsFor(
  input: BeatLabelInput,
  homeRoster: readonly PitchRosterPlayer[],
  awayRoster: readonly PitchRosterPlayer[],
): BeatLabels {
  const roster = input.attackingHome ? homeRoster : awayRoster;
  const event = input.event;
  if (input.beat === 'substitution') {
    const incoming = plateFor(roster, event.playerInId, event.playerInName);
    const outgoing = plateFor(roster, event.playerOutId, event.playerOutName);
    return {
      primary: incoming ? '↑ ' + incoming : '',
      secondary: outgoing ? '↓ ' + outgoing : undefined,
    };
  }
  return { primary: plateFor(roster, event.playerId, event.playerName) };
}

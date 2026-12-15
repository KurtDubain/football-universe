// How a ceremony sounds.
//
// Four of the five pages carry their own score. A cup stamp is a punctuation
// mark that passes on by itself, so it keeps the short confirm cue: a track
// that outlasts the page it belongs to would be a bug, not a flourish.
//
// The scenes live in the music session rather than here, so this module stays
// a table: what a page asks for, and nothing about how it is played.

import type { AmbientMusicScene } from '../../feedback/ambient-music';
import type { CeremonyKind } from './ceremony-types';

const CEREMONY_SCENES: Readonly<Partial<Record<CeremonyKind, AmbientMusicScene>>> = {
  season_opening: 'season_opening',
  season_closing: 'season_closing',
  world_cup_opening: 'world_cup_opening',
  world_cup_closing: 'world_cup_closing',
};

/** The scene a ceremony page scores itself with, or null when it only has a cue. */
export function ceremonyMusicScene(kind: CeremonyKind): AmbientMusicScene | null {
  return CEREMONY_SCENES[kind] ?? null;
}

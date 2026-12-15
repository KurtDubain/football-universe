import { describe, expect, it } from 'vitest';
import { AMBIENT_MUSIC_TRACKS, CEREMONY_MUSIC_SCENES } from '../../feedback/ambient-music';
import { ceremonyMusicScene } from './ceremony-music';
import type { CeremonyKind } from './ceremony-types';

const ALL_KINDS: readonly CeremonyKind[] = [
  'season_opening',
  'season_closing',
  'cup_stamp',
  'world_cup_opening',
  'world_cup_closing',
];

describe('ceremonyMusicScene', () => {
  it('scores the four pages that wait to be turned', () => {
    expect(ceremonyMusicScene('season_opening')).toBe('season_opening');
    expect(ceremonyMusicScene('season_closing')).toBe('season_closing');
    expect(ceremonyMusicScene('world_cup_opening')).toBe('world_cup_opening');
    expect(ceremonyMusicScene('world_cup_closing')).toBe('world_cup_closing');
  });

  it('leaves a cup stamp with its short cue', () => {
    // A stamp passes on by itself; a track would outlast the page it belongs to.
    expect(ceremonyMusicScene('cup_stamp')).toBeNull();
  });

  it('only ever asks for a scene that carries a track', () => {
    for (const kind of ALL_KINDS) {
      const scene = ceremonyMusicScene(kind);
      if (scene === null) continue;
      expect(CEREMONY_MUSIC_SCENES).toContain(scene);
      expect(AMBIENT_MUSIC_TRACKS[scene].sources.length).toBeGreaterThan(0);
    }
  });
});

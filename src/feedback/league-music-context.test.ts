import { describe, expect, it } from 'vitest';
import { initializeGameWorld, type GameWorld } from '../engine/season/season-manager';
import { pastSeasonOpening } from '../engine/season/test-world';
import {
  isLeagueBedRoute,
  leagueBedScene,
  shouldYieldToLeagueBed,
} from './league-music-context';

const SEED = 20260722;

function leagueWorld(): GameWorld {
  return pastSeasonOpening(initializeGameWorld(SEED));
}

/** Move the world onto a window of the given type without touching anything else. */
function onWindow(world: GameWorld, type: GameWorld['seasonState']['calendar'][number]['type']): GameWorld {
  const calendar = world.seasonState.calendar.map((window, index) => (
    index === world.seasonState.currentWindowIndex ? { ...window, type } : window
  ));
  return { ...world, seasonState: { ...world.seasonState, calendar } };
}

describe('isLeagueBedRoute', () => {
  it('keeps the bed on the season desk and the main browsing pages', () => {
    expect(isLeagueBedRoute('/')).toBe(true);
    expect(isLeagueBedRoute('/calendar')).toBe(true);
    expect(isLeagueBedRoute('/league/1')).toBe(true);
    expect(isLeagueBedRoute('/league/3')).toBe(true);
    expect(isLeagueBedRoute('/teams')).toBe(true);
    expect(isLeagueBedRoute('/team/abc')).toBe(true);
    expect(isLeagueBedRoute('/players')).toBe(true);
    expect(isLeagueBedRoute('/player/abc')).toBe(true);
    expect(isLeagueBedRoute('/coaches')).toBe(true);
    expect(isLeagueBedRoute('/coach/abc')).toBe(true);
    expect(isLeagueBedRoute('/transfers')).toBe(true);
    expect(isLeagueBedRoute('/market')).toBe(true);
    expect(isLeagueBedRoute('/history')).toBe(true);
    expect(isLeagueBedRoute('/chronicle')).toBe(true);
    expect(isLeagueBedRoute('/legends')).toBe(true);
    expect(isLeagueBedRoute('/memorable')).toBe(true);
    expect(isLeagueBedRoute('/search')).toBe(true);
    expect(isLeagueBedRoute('/compare')).toBe(true);
  });

  it('stays out of settings, the editor, cups and non-level league paths', () => {
    expect(isLeagueBedRoute('/settings')).toBe(false);
    expect(isLeagueBedRoute('/welcome')).toBe(false);
    expect(isLeagueBedRoute('/team-editor')).toBe(false);
    expect(isLeagueBedRoute('/cup/league_cup')).toBe(false);
    expect(isLeagueBedRoute('/cup/world_cup')).toBe(false);
    expect(isLeagueBedRoute('/league')).toBe(false);
  });
});

describe('leagueBedScene', () => {
  it('plays through a league window and the opening and closing of a season', () => {
    const world = leagueWorld();
    expect(leagueBedScene(world, '/')).toBe('league_season');
    expect(leagueBedScene(onWindow(world, 'pre_season'), '/calendar')).toBe('league_season');
    expect(leagueBedScene(onWindow(world, 'season_end'), '/league/1')).toBe('league_season');
    expect(leagueBedScene(world, '/team/abc')).toBe('league_season');
    expect(leagueBedScene(world, '/player/abc')).toBe('league_season');
  });

  it('goes quiet for every cup window, whatever the route says', () => {
    const world = leagueWorld();
    for (const type of [
      'league_cup',
      'super_cup',
      'super_cup_group',
      'continental_cup',
      'world_cup',
      'world_cup_group',
      'relegation_playoff',
    ] as const) {
      expect(leagueBedScene(onWindow(world, type), '/')).toBeNull();
      expect(leagueBedScene(onWindow(world, type), '/team/abc')).toBeNull();
    }
  });

  it('stays off settings, the editor and cup pages', () => {
    const world = leagueWorld();
    expect(leagueBedScene(world, '/settings')).toBeNull();
    expect(leagueBedScene(world, '/team-editor')).toBeNull();
    expect(leagueBedScene(world, '/cup/league_cup')).toBeNull();
  });
});

describe('shouldYieldToLeagueBed', () => {
  it('takes over from a cup theme once the calendar is back in the league', () => {
    const world = leagueWorld();
    expect(shouldYieldToLeagueBed(world, '/', 'league_cup')).toBe(true);
    expect(shouldYieldToLeagueBed(world, '/team/abc', 'league_cup')).toBe(true);
    expect(shouldYieldToLeagueBed(onWindow(world, 'league_cup'), '/', 'league_cup')).toBe(false);
  });

  it('leaves the bed alone and stays out of the way off the bed routes', () => {
    const world = leagueWorld();
    expect(shouldYieldToLeagueBed(world, '/', 'league_season')).toBe(false);
    expect(shouldYieldToLeagueBed(world, '/', null)).toBe(false);
    expect(shouldYieldToLeagueBed(world, '/settings', 'league_cup')).toBe(false);
    expect(shouldYieldToLeagueBed(world, '/cup/league_cup', 'league_cup')).toBe(false);
  });
});

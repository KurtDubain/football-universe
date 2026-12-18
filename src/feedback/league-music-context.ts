// When the league bed is the right thing to be playing.
//
// The rule reads the season, not the URL. A route can only tell you where
// the viewer clicked; the calendar window tells you what the season is
// actually doing, and a cup window means a cup theme is already the honest
// soundtrack. The route is still consulted, but only to decide where the bed
// is welcome — the season decides whether it is true.

import type { GameWorld } from '../engine/season/season-manager';
import { getCurrentWindow } from '../engine/season/world-selectors';
import type { CalendarWindow } from '../types/season';
import {
  ambientMusicSceneForFinal,
  ambientMusicSceneForWorldCupStage,
  type AmbientMusicScene,
} from './ambient-music';

export const LEAGUE_BED_SCENE: AmbientMusicScene = 'league_season';

/**
 * The season desk and the browsing pages that belong to the same club world.
 *
 * Settings, the custom-team editor and every cup page are left out on purpose:
 * a cup page already owns its own theme, and configuration is not a place to
 * linger. The detail routes are prefixes because their ids vary.
 */
const LEAGUE_BED_ROUTES: ReadonlySet<string> = new Set([
  '/',
  '/calendar',
  '/teams',
  '/players',
  '/coaches',
  '/history',
  '/chronicle',
  '/legends',
  '/transfers',
  '/market',
  '/memorable',
  '/search',
  '/compare',
]);

const LEAGUE_BED_ROUTE_PREFIXES: readonly string[] = [
  '/league/',
  '/team/',
  '/player/',
  '/coach/',
];

export function isLeagueBedRoute(pathname: string): boolean {
  if (LEAGUE_BED_ROUTES.has(pathname)) return true;
  return LEAGUE_BED_ROUTE_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

/** Windows where the league itself is the story, rather than a cup. */
const LEAGUE_PHASE_WINDOWS: ReadonlySet<string> = new Set(['league', 'pre_season', 'season_end']);

function inLeaguePhase(world: GameWorld): boolean {
  const current = getCurrentWindow(world);
  // A finished season has no current window, and the archive is still the desk.
  if (!current) return world.seasonState.completed;
  return LEAGUE_PHASE_WINDOWS.has(current.type);
}

/**
 * The scene the league bed should hold on this route, or null for silence.
 *
 * Null covers both cases that must stay quiet: a route the bed does not
 * belong on, and a season that is currently inside a cup.
 */
export function leagueBedScene(world: GameWorld, pathname: string): AmbientMusicScene | null {
  if (!isLeagueBedRoute(pathname)) return null;
  return inLeaguePhase(world) ? LEAGUE_BED_SCENE : null;
}

/**
 * The cup theme the calendar is inside right now, or null when the window has
 * none of its own.
 *
 * Read from the season rather than the route, for the same reason the bed is: a
 * cup window is a cup soundtrack whether or not the viewer is standing on that
 * cup's page.
 */
export function cupWindowScene(world: GameWorld): AmbientMusicScene | null {
  const current = getCurrentWindow(world);
  if (!current) return null;
  switch (current.type) {
    case 'league_cup':
      return 'league_cup';
    case 'super_cup':
    case 'super_cup_group':
      return 'super_cup';
    case 'continental_cup':
      return continentalWindowScene(world, current);
    case 'world_cup':
    case 'world_cup_group':
      return world.worldCup ? ambientMusicSceneForWorldCupStage(world.worldCup) : null;
    default:
      return null;
  }
}

/**
 * The regional cups share one window, so the window's own fixtures name the cup
 * that leads it; a knockout round that has not been drawn yet falls back to the
 * first regional cup still running.
 */
function continentalWindowScene(world: GameWorld, window: CalendarWindow): AmbientMusicScene | null {
  const named = window.fixtures[0]?.competitionName;
  const fromWindow = named ? ambientMusicSceneForFinal('continental_cup', named, false) : null;
  if (fromWindow) return fromWindow;
  for (const key of ['mainland_cup', 'southern_cup', 'eastern_cup'] as const) {
    const cup = world.continentalCups?.[key];
    if (cup && !cup.completed) return ambientMusicSceneForFinal('continental_cup', cup.name, false);
  }
  return null;
}

/**
 * The scene the season is honest to play on this route, or null for silence.
 *
 * The bed owns the league phases; inside a cup window the route belongs to that
 * cup's theme instead, so walking the desk during a cup is not silence.
 */
export function seasonRouteScene(world: GameWorld, pathname: string): AmbientMusicScene | null {
  if (!isLeagueBedRoute(pathname)) return null;
  return leagueBedScene(world, pathname) ?? cupWindowScene(world);
}

/**
 * Whether a cup theme still playing should hand over to the bed.
 *
 * A cup theme outlives its own page on purpose, so that walking to another
 * screen mid-final does not cut the music off. Once the calendar has moved
 * back to a league window the cup is over, and the bed is the honest thing to
 * be playing again.
 */
export function shouldYieldToLeagueBed(
  world: GameWorld,
  pathname: string,
  scene: AmbientMusicScene | null,
): boolean {
  if (!scene || scene === LEAGUE_BED_SCENE) return false;
  if (!isLeagueBedRoute(pathname)) return false;
  return inLeaguePhase(world);
}

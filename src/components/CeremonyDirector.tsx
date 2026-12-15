import { Suspense, lazy, useEffect, useMemo } from 'react';
import { playGameFeedback, playUiFeedback } from '../feedback/game-feedback';
import {
  overrideTournamentMusic,
  useTournamentMusicSession,
} from '../feedback/tournament-music-session';
import { useGameStore } from '../store/game-store';
import { countCeremonyLines, ceremonyScope, deriveCeremonies } from './ceremony/ceremony-content';
import { ceremonyMusicScene } from './ceremony/ceremony-music';
import { ceremonySettle, ceremonyTiming } from './ceremony/ceremony-motion';
import {
  dismissAllCeremonies,
  dismissCeremony,
  requestCeremony,
  setCeremonyScope,
  useCeremonySession,
} from './ceremony/ceremony-session';
import { ceremonyKey, type CeremonyRequest } from './ceremony/ceremony-types';
import { usePrefersReducedMotion } from './ceremony/use-reduced-motion';

/**
 * The overlay is a page of the annual, and most sessions never turn one.
 *
 * Keeping it out of the initial graph is what pays for it: the ceremony
 * stylesheet rides along with the chunk instead of competing for the CSS
 * budget that every screen shares.
 */
const CeremonyOverlay = lazy(() => import('./ceremony/CeremonyOverlay'));

/** The owner a ceremony page borrows the music session under. */
const CEREMONY_MUSIC_OWNER = 'ceremony-page';

/**
 * The one sound each page is allowed when it has no score of its own.
 *
 * Existing cues only. A ceremony is a page of the annual, not a new event in
 * the simulation, so it borrows the season cues rather than adding a voice —
 * and a page that is already carrying a score stays silent here, because two
 * things arriving at once is clutter rather than ceremony.
 */
const PAGE_SOUND: Readonly<Record<CeremonyRequest['kind'], () => void>> = {
  season_opening: () => playGameFeedback('start'),
  season_closing: () => playGameFeedback('season_champion'),
  cup_stamp: () => playUiFeedback('confirm'),
  world_cup_opening: () => playGameFeedback('start'),
  world_cup_closing: () => playGameFeedback('season_champion'),
};

/**
 * Decides when a page turns.
 *
 * Mounted once, at the shell, so a ceremony can fire from any route. It reads
 * world state and asks the session for what that state has earned; the session
 * is what stops the same page from turning twice.
 *
 * The timing is resolved here rather than inside the overlay, so the lazy
 * chunk needs nothing from the initial graph at runtime.
 */
export default function CeremonyDirector() {
  const world = useGameStore(state => state.world);
  const favoriteTeamIds = useGameStore(state => state.favoriteTeamIds);
  const session = useCeremonySession();
  const music = useTournamentMusicSession();
  const reducedMotion = usePrefersReducedMotion();
  const current = session.current;

  useEffect(() => {
    if (!world) return;
    setCeremonyScope(ceremonyScope(world));
  }, [world]);

  useEffect(() => {
    if (!world) return;
    // Every page the world has earned waits its turn. The rarest leads, and the
    // ones behind it queue rather than being dropped: a season opening is only
    // derivable while its window is open, so a page that lost a race would
    // never be asked for again.
    for (const request of deriveCeremonies(world, { favoriteTeamIds })) {
      requestCeremony(request);
    }
  }, [favoriteTeamIds, world]);

  const scene = current ? ceremonyMusicScene(current.kind) : null;
  // A match being watched owns the speakers, and a pause the viewer asked for
  // is an instruction rather than a preference: neither may be overridden by a
  // page turning underneath them.
  const scored = scene !== null && music.heldCount === 0 && !music.manuallyPaused;

  useEffect(() => {
    if (!scene || !scored) return;
    return overrideTournamentMusic(CEREMONY_MUSIC_OWNER, scene);
  }, [scene, scored]);

  useEffect(() => {
    if (!current || scored) return;
    PAGE_SOUND[current.kind]();
  }, [current, scored]);

  const timing = useMemo(
    () => (current ? ceremonyTiming(current.kind, reducedMotion) : null),
    [current, reducedMotion],
  );

  const dismissAfter = useMemo(() => {
    if (!current || !timing || timing.autoDismiss === null) return null;
    return ceremonySettle(timing, countCeremonyLines(current)) + timing.autoDismiss;
  }, [current, timing]);

  if (!current || !timing) return null;

  return (
    <Suspense fallback={null}>
      <CeremonyOverlay
        key={ceremonyKey(current)}
        request={current}
        timing={timing}
        dismissAfter={dismissAfter}
        queued={session.pending}
        onDismiss={dismissCeremony}
        onSkipAll={dismissAllCeremonies}
      />
    </Suspense>
  );
}

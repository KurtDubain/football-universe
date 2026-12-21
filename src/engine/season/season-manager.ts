import { requireCustomContent } from '../../edition/policy';
import { SeasonState } from '../../types/season';
import { TeamBase, TeamState, Trophy, SeasonRecord } from '../../types/team';
import { CoachBase, CoachState, CareerEntry } from '../../types/coach';
import { StandingEntry } from '../../types/league';
import { CupState, SuperCupState, WorldCupState, ContinentalCupState, CupRegion, type WorldCupEdition } from '../../types/cup';
import { MatchResult } from '../../types/match';
import { HonorRecord } from '../../types/honor';
import { Player, PlayerSeasonStats, PlayerRetirement } from '../../types/player';
import { CoachCandidate, CoachRetirement } from '../../types/coach';
import { Achievement } from '../achievements';
import { SeededRNG } from '../match/rng';
import { generateLeagueFixtures } from '../standings/fixtures';
import { createInitialStandings } from '../standings/standings';
import { determinePromotionRelegation } from '../standings/promotion-relegation';
import { initLeagueCup, getLeagueCupCurrentFixtures } from '../cups/league-cup';
import { initSuperCup, getSuperCupGroupFixtures } from '../cups/super-cup';
import {
  continentalCupWindowCount,
  initContinentalCup,
  prefillContinentalCupWindow,
} from '../cups/continental-cup';
import { ensureWorldCupEdition } from '../cups/world-cup-host';
import {
  selectWorldCupParticipants,
  initWorldCup,
  getWorldCupGroupRoundFixtures,
} from '../cups/world-cup';
import { generateAllSquads } from '../players/generator';
import {
  createInitialPlayerStatSegments,
  createInitialPlayerStats,
  updatePlayerStatsAndSegmentsFromResults,
} from '../players/stats';
import { buildSeasonCalendar, insertWorldCupWindows, CalendarBuildInput } from './calendar-builder';
import { getTeamIdsByLeague, getAllTeamIds, createNewsId } from './helpers';
import { defaultTeams, createInitialTeamStates } from '../../config/teams';
import { defaultCoaches, defaultCoachAssignments, createInitialCoachStates } from '../../config/coaches';
import { continentalCupConfig, superCupConfig } from '../../config/competitions';
import { BALANCE } from '../../config/balance';
import { getGameModeConfig, type GameMode } from '../../types/game-mode';
import { parseCustomTeams } from '../validation/custom-teams';
import { dispatchWindow } from './window-handlers';
import { runPostMatchProcessing } from './post-match';
import { deriveInitialDoctrine } from '../clubs/doctrine';
import { deriveInitialAcademyState } from '../clubs/academy';
import { handleSeasonEnd } from './season-end';
import { autoResolveRemaining } from '../transfers/transfer-window-actions';
import { syncPlayerStatsTeamIds } from '../players/stats';
import { generateRumors, shouldGenerateRumors } from '../transfers/rumor-generator';
import { enforceStorageLimits } from './storage-limits';
import { buildTeamCoachMap } from '../coaches/coach-lookup';
import {
  cloneSquadsForMutation,
  cloneSquadsForTeamMutation,
  processInjuriesAndSuspensions,
  resetDisciplineForNewSeason,
} from '../players/injuries';
import { initTeamFinances } from '../economy/finance';
import { rankClubCoefficients } from '../rankings/club-coefficient';
import { advanceStorylines } from './storylines';
import { computeSegmentedPlayerPerformance } from '../players/player-performance';
import { snapshotPlayerStatCounters } from '../players/player-stat-fields';
import { getCurrentWindow } from './world-selectors';
import { derivePreferredFormation } from '../coaches/tactics';

export { getCurrentWindow, isSeasonFullyComplete } from './world-selectors';

// ── Public interfaces ────────────────────────────────────────────

export interface NewsItem {
  id: string;
  seasonNumber: number;
  windowIndex: number;
  fixtureId?: string;
  type: 'match_result' | 'coach_fired' | 'coach_hired' | 'promotion' | 'relegation' | 'trophy' | 'upset' | 'streak' | 'retirement' | 'injury' | 'prize_money' | 'fire_sale' | 'rumor' | 'intervention' | 'storyline';
  importance?: 'major' | 'normal' | 'minor';
  /** Optional structured references for presentation adapters. Legacy news remains valid. */
  subject?: {
    arcKey?: string;
    eventKey?: string;
    teamIds?: string[];
    playerIds?: string[];
    coachIds?: string[];
    competitionKey?: string;
    visualKind?: 'stage' | 'rise' | 'fall' | 'legacy' | 'transfer';
  };
  title: string;
  description: string;
}

export interface GodHandIntervention {
  id: string;
  season: number;
  windowIndex: number;
  teamId: string;
  type: 'boost' | 'nerf';
  effects: Array<{
    field: 'attack' | 'midfield' | 'stability' | 'depth';
    before: number;
    after: number;
  }>;
}

/**
 * GameWorld is treated as IMMUTABLE throughout engine functions.
 * Engine functions take a world, return a new world. They never mutate
 * the input. This is required for React/zustand reactivity and for
 * predictable testing. If you need to update a field, build a patch
 * and return `{ ...world, ...patch }`.
 *
 * For nested records (e.g. `coachCareers[coachId] = entries`), build a
 * fresh record once at the top of the function — `const coachCareers =
 * { ...world.coachCareers }` — then write to that local. Never write
 * to `world.coachCareers[id]` directly: that mutates the input.
 *
 * Some siblings (`post-match.ts`, `window-handlers.ts`) accept fresh
 * copies of world fields as PARAMETERS and mutate those locally — that
 * is acceptable because the caller is expected to pass copies (and to
 * propagate the returned references back into the new world).
 */
export interface GameWorld {
  seasonState: SeasonState;
  teamBases: Record<string, TeamBase>;
  teamStates: Record<string, TeamState>;
  coachBases: Record<string, CoachBase>;
  coachStates: Record<string, CoachState>;
  coachCareers: Record<string, CareerEntry[]>;
  league1Standings: StandingEntry[];
  league2Standings: StandingEntry[];
  league3Standings: StandingEntry[];
  leagueCup: CupState;
  superCup: SuperCupState;
  worldCup: WorldCupState | null;
  /** One compact row per four-season World Cup edition, retained for host/champion history. */
  worldCupEditions?: WorldCupEdition[];
  /**
   * Continental cups. Populated every six seasons (S5, S11, S17...)
   * after `initializeNewSeason`; null in off-years. Each region's cup is
   * independent — disjoint team rosters mean all three can play on the same
   * continental_cup window without conflict.
   *
   * Initialised by `initializeNewSeason` to `{ mainland_cup: null,
   * southern_cup: null, eastern_cup: null }` in off-years; in cup seasons
   * each entry is replaced with a `ContinentalCupState`.
   *
   * Trophies are attributed via the `mainland_cup` / `southern_cup` /
   * `eastern_cup` Trophy types — see `season-end.ts` for the attribution pass.
   */
  continentalCups: {
    mainland_cup: ContinentalCupState | null;
    southern_cup: ContinentalCupState | null;
    eastern_cup: ContinentalCupState | null;
  };
  honorHistory: HonorRecord[];
  teamTrophies: Record<string, Trophy[]>;
  coachTrophies: Record<string, Trophy[]>;
  teamSeasonRecords: Record<string, SeasonRecord[]>;
  coachChangesThisSeason: { teamId: string; oldCoachId: string; newCoachId: string; reason: string }[];
  squads: Record<string, Player[]>;
  playerStats: Record<string, PlayerSeasonStats>;
  /**
   * Current-season player contribution split by `(playerId, teamId)`.
   * `playerStats` remains the player-wide season total and follows the
   * player's current club for existing consumers; this segmented record keeps
   * old-club contribution intact after transfers.
   */
  playerStatSegments?: Record<string, import('../../types/player').PlayerTeamSeasonStats>;
  /**
   * Monotonic counter for assigning new Player.uuid values. Persisted on the
   * world so future generator calls (e.g. youth promotions) can keep handing
   * out unique uuids without colliding with existing ones. Bumped by the
   * v8 migration so legacy saves get a sane starting point too.
   */
  nextPlayerUuidCounter: number;
  /**
   * Recent 300 retirements plus compact archives of individual award winners
   * and observed players (see `engine/players/retirement-archive.ts`). Introduced
   * in v11; the v10 → v11 migration backfills it as `[]` on legacy saves.
   */
  retirementHistory: PlayerRetirement[];
  /**
   * v17 — persistent free agent pool. Released players (downstream of a
   * poach) live here until some non-elite team signs them in a future
   * season's transfer window. Capped at 40 — overflow retires the oldest
   * (kept sorted oldest-first by age, the same direction the FIFO read).
   */
  freeAgentPool: Player[];
  /**
   * v18 — transient transfer rumors generated in the last ~10 windows
   * of each season. Cleared at season-end after the actual transfer
   * window fires. NOT a load-bearing structure — purely narrative.
   */
  transferRumors: import('../transfers/rumor-generator').TransferRumor[];
  /**
   * v19 — per-player career stat snapshots. Each season end, the just-
   * finished `playerStats` row is captured into history before the next
   * season's reset. Capped at 15 entries per player (oldest dropped).
   * Pure display data — match engine never reads it.
   */
  playerStatsHistory: Record<string, import('../../types/player').PlayerSeasonStatsHistoryEntry[]>;
  /**
   * v20 — favorite-team transfer window. Non-null between season-end
   * (window opens) and user clicking "完成" (window closes). Other
   * teams' transfers run as today; only favorite teams' player moves
   * stage here as user decisions.
   */
  transferWindow: import('../../types/transfer').TransferWindowState | null;
  /**
   * FIFO pool of recently-retired stars eligible to become future coaches.
   * Capped at 12 entries (oldest evicted on overflow). A3 will consume from
   * here when assembling new coaches; A2 only seeds the pool. Introduced in
   * v11; the v10 → v11 migration backfills it as `[]` on legacy saves.
   */
  coachCandidatePool: CoachCandidate[];
  /**
   * Append-only history of coach retirements. Capped at the last 200 entries
   * by the season-end pipeline (see `engine/coaches/coach-retirement.ts`).
   * Introduced in v12; the v11 → v12 migration backfills it as `[]` on
   * legacy saves.
   */
  coachRetirementHistory: CoachRetirement[];
  /**
   * Monotonic counter for assigning new fresh-coach ids (`c-fresh-{N}`).
   * Bumped each time the replacement engine generates a non-pool coach so
   * ids never collide with existing entries in `world.coachBases`.
   * Introduced in v12.
   */
  nextCoachIdCounter: number;
  activeEvents: import('../events').SeasonEvent[];
  achievements: Achievement[];
  newsLog: NewsItem[];
  seed: number;
  rngState: number;
  seasonStartLevels: Record<string, 1 | 2 | 3>;
  seasonBuffs: SeasonBuff[];
  prediction?: { champion: string; relegated: string; settled?: boolean; correctCount?: number };
  predictionHistory?: Array<{
    season: number;
    champion: string;
    relegated: string;
    championCorrect: boolean;
    relegatedCorrect: boolean;
    correctCount: number;
  }>;
  godHandUsed: boolean;
  /** Bounded, display-only record of manual universe interventions. */
  godHandHistory?: GodHandIntervention[];
  /** Bounded deterministic story state. Display-only; never read by simulation. */
  activeStorylines?: import('./storylines').Storyline[];
  /** Completed story endings retained for season review and history. */
  storylineHistory?: import('./storylines').Storyline[];
  /** Short cross-window cooldowns prevent a story from immediately restarting. */
  storylineCooldowns?: import('./storylines').StorylineCooldown[];
  /** Current-window observer judgment; absent when the player chooses not to judge. */
  pendingObservationJudgment?: import('../observation/judgment').PendingObservationJudgment | null;
  /** Bounded detailed history plus lifetime counters. */
  observationRecord?: import('../observation/judgment').ObservationRecord;
  /** Frozen primary-team paths for completed seasons; display-only and bounded. */
  observerSeasonTrajectories?: import('../observation/season-trajectory').ObserverSeasonTrajectory[];
  /** Deprecated save fields ignored by current gameplay. */
  coins?: number;
  bets?: { fixtureId: string; outcome: 'home' | 'draw' | 'away'; amount: number; odds: number }[];
  matchHistory: MatchHistoryEntry[];
  seasonBuffsHistory: { season: number; buffs: SeasonBuff[] }[];
  playerAwardsHistory: import('../../types/award').PlayerAward[];
  transferHistory: import('../../types/transfer').TransferRecord[];
  memorableMatches: import('../../types/memorable').MemorableMatchEntry[];
  /**
   * Per-club operating doctrine (B2): four drifting axes describing how a club
   * runs itself, independent of how good it is.
   *
   * Optional and additive, so no `SAVE_SCHEMA_VERSION` bump: a v26 save written
   * before this field existed simply has none, and every reader falls back to
   * `deriveInitialDoctrine(team)` — which is deterministic, so an old save gets a
   * stable doctrine rather than a random one. `validateCurrentWorld` checks the
   * shape only when the field is present.
   */
  clubDoctrines?: Record<string, import('../clubs/doctrine').ClubDoctrine>;
  /**
   * Per-club academy state (B3): the slow variable the doctrine axes feed into.
   *
   * Doctrine says what a club intends; this records what that intent has
   * accumulated into. It converges at half doctrine's rate on purpose — see the
   * AcademyState class comment.
   *
   * Optional and additive, so no `SAVE_SCHEMA_VERSION` bump: a v26 save written
   * before this field existed has none, and every reader falls back to
   * `ACADEMY_LEVEL_DEFAULT` (the league average), which leaves the graduate
   * distribution for those saves exactly as it was before B3.
   * `validateCurrentWorld` checks the shape only when the field is present.
   */
  academyLevels?: Record<string, import('../clubs/academy').AcademyState>;
  /**
   * League-wide climate: the arms-race and talent-era indices.
   *
   * The only two drifting states in the engine that are not club-scoped. Squad
   * size and the rating distribution both need a league-level driver — see the
   * LeagueClimate doc comment for why nothing club-scoped can do that job.
   *
   * Optional and additive, so no `SAVE_SCHEMA_VERSION` bump: a v26 save written
   * before this field existed has none, and every reader falls back to
   * `NEUTRAL_CLIMATE` (both axes 0), which leaves squad targets and graduate
   * quality exactly as they were before this landed.
   */
  leagueClimate?: import('../clubs/league-climate').LeagueClimate;
  gameMode?: import('../../types/game-mode').GameMode;
  /**
   * Phase G — monotonic counter of how many *match-bearing* calendar windows
   * have been simulated since the world was created. Bumped exactly once per
   * `executeCurrentWindow` call that produces results, BEFORE post-match
   * processing runs (so injury / suspension `untilWindow` values can use it
   * directly). Survives season transitions — that is the whole point: an
   * injury sustained at the end of S17 needs to express its remaining
   * duration in S18 windows. The per-season counter `seasonState.currentWindowIndex`
   * resets on `initializeNewSeason`, so it can't be used for this.
   *
   * Backfilled to 0 by the v13 → v14 migration on legacy saves.
   */
  totalElapsedWindows: number;
  /**
   * Phase H — per-team finances. Initialised by `initializeGameWorld` based on
   * each team's reputation tier (€20M-€150M starting cash). Each entry tracks
   * cash, season-cumulative income / expense, and a FIFO history of the last
   * 10 seasons. Cash CAN go negative — there is no bankruptcy.
   *
   * Backfilled by the v14 → v15 migration on legacy saves.
   */
  teamFinances: Record<string, import('../../types/team').FinanceState>;
}

export interface MatchHistoryEntry {
  season: number;
  homeId: string;
  awayId: string;
  /** Full-time total, extra time included — what decides the tie. */
  homeGoals: number;
  awayGoals: number;
  /**
   * 90-minute score, kept so archived rows print the same scoreline the live
   * calendar does. Saves written before this field fall back to the totals.
   */
  regHomeGoals?: number;
  regAwayGoals?: number;
  comp: string;
  et?: boolean;
  pen?: string;
  /** Snapshot of who was coaching at end of season (best-effort). */
  homeCoachId?: string;
  awayCoachId?: string;
}

export interface SeasonBuff {
  teamId: string;
  type: string;
  label: string;
  description: string;
  effects: { field: import('../events').TeamNumericField; delta: number }[];
}

const MEMORABLE_CAP = 30;
function appendMemorableMatches(
  prev: import('../../types/memorable').MemorableMatchEntry[] | undefined,
  newOnes: import('../../types/memorable').MemorableMatchEntry[],
): import('../../types/memorable').MemorableMatchEntry[] {
  if (!newOnes || newOnes.length === 0) return prev ?? [];
  const combined = [...(prev ?? []), ...newOnes];
  // Keep most recent CAP entries (drop oldest)
  return combined.length > MEMORABLE_CAP ? combined.slice(-MEMORABLE_CAP) : combined;
}

// Covers a full plausible 17-to-41 career while keeping each player bounded.
const PLAYER_STATS_HISTORY_CAP = 25;

/**
 * v19 — at season-end (called from `initializeNewSeason` before the
 * `playerStats` reset), snapshot every player's just-finished stats
 * into `playerStatsHistory[uuid]`. Capture team-aggregate context
 * (goals conceded + matches) so the UI can compute DF/GK defensive
 * proxies later.
 */
function snapshotPlayerStatsHistory(
  world: GameWorld,
  seasonJustFinished: number,
): Record<string, import('../../types/player').PlayerSeasonStatsHistoryEntry[]> {
  const next = { ...(world.playerStatsHistory ?? {}) };
  if (seasonJustFinished <= 0 || !world.playerStats) return next;
  // Build per-team aggregates from standings (whichever league each team
  // played in). We approximate by checking the standings rows where
  // `played > 0` — that's the team's just-played league.
  const teamCtx: Record<string, {
    gc: number;
    matches: number;
    leagueLevel?: 1 | 2 | 3;
    leaguePosition?: number;
    goalsFor?: number;
    goalsAgainst?: number;
    points?: number;
  }> = {};
  const allStandings = [
    { level: 1 as const, rows: world.league1Standings },
    { level: 2 as const, rows: world.league2Standings },
    { level: 3 as const, rows: world.league3Standings },
  ];
  for (const { level, rows } of allStandings) {
    for (const [idx, s] of (rows ?? []).entries()) {
      if (s.played > 0) {
        teamCtx[s.teamId] = {
          gc: s.goalsAgainst,
          matches: s.played,
          leagueLevel: level,
          leaguePosition: idx + 1,
          goalsFor: s.goalsFor,
          goalsAgainst: s.goalsAgainst,
          points: s.points,
        };
      }
    }
  }

  for (const [uuid, stat] of Object.entries(world.playerStats)) {
    // Skip "didn't play" rows — keeps history clean.
    if (stat.appearances === 0) continue;
    // Find current Player object for frozen display identity. Prefer the
    // stat's team, then fall back to a full squad scan in case a save has
    // stale stat.teamId drift. If the player retired during season-end,
    // they may already be absent from squads; fall back to retirementHistory
    // so their just-finished season is not lost.
    const clubSegments = Object.values(world.playerStatSegments ?? {})
      .filter((segment) => segment.playerId === uuid && segment.appearances > 0)
      .sort((a, b) => b.appearances - a.appearances || b.goals - a.goals);
    const seasonTeamId = clubSegments[0]?.teamId ?? stat.teamId;
    const player = (world.squads[stat.teamId] ?? []).find(p => p.uuid === uuid)
      ?? Object.values(world.squads).flatMap(sq => sq).find(p => p.uuid === uuid);
    const retired = !player
      ? (world.retirementHistory ?? []).find((p) => p.uuid === uuid)
      : undefined;
    if (!player && !retired) continue;
    const ctx = teamCtx[seasonTeamId] ?? { gc: 0, matches: 0 };
    const team = world.teamBases[seasonTeamId];
    const performance = computeSegmentedPlayerPerformance(
      player?.position ?? retired!.position,
      clubSegments,
      Object.fromEntries(
        Object.entries(teamCtx).map(([teamId, context]) => [teamId, context.leagueLevel]),
      ),
      stat,
    );
    const entry: import('../../types/player').PlayerSeasonStatsHistoryEntry = {
      season: seasonJustFinished,
      teamId: seasonTeamId,
      teamName: team?.name ?? seasonTeamId,
      teamShortName: team?.shortName,
      playerName: player?.name ?? retired?.name ?? uuid,
      playerNumber: player?.number,
      position: player?.position ?? retired!.position,
      rating: player?.rating ?? retired?.peakRating,
      age: player?.age ?? retired?.age,
      ...snapshotPlayerStatCounters(stat),
      teamGoalsConceded: ctx.gc,
      teamMatches: ctx.matches,
      teamLeagueLevel: ctx.leagueLevel,
      teamLeaguePosition: ctx.leaguePosition,
      teamGoalsFor: ctx.goalsFor,
      teamGoalsAgainst: ctx.goalsAgainst,
      teamPoints: ctx.points,
      seasonScore: performance.seasonScore,
      positionQuality: performance.positionQuality,
      availabilityScore: performance.availabilityScore,
      leagueStrength: performance.leagueStrength,
      scoreConfidence: performance.confidence,
      scoreVersion: performance.scoreVersion,
    };
    const existing = next[uuid] ?? [];
    const existingIndex = existing.findIndex(e => e.season === seasonJustFinished && e.teamId === seasonTeamId);
    if (existingIndex >= 0) {
      const frozen = existing[existingIndex];
      const refreshed = {
        ...entry,
        teamName: frozen.teamName,
        teamShortName: frozen.teamShortName,
        playerName: frozen.playerName,
        playerNumber: frozen.playerNumber,
        position: frozen.position,
        rating: frozen.rating,
        age: frozen.age,
      };
      next[uuid] = existing.map((value, index) => index === existingIndex ? refreshed : value);
      continue;
    }
    const merged = [...existing, entry];
    next[uuid] = merged.length > PLAYER_STATS_HISTORY_CAP
      ? merged.slice(-PLAYER_STATS_HISTORY_CAP)
      : merged;
  }
  return next;
}
// ── Main public functions ────────────────────────────────────────

/**
 * Initialize a fresh game world from a seed.
 */
export function initializeGameWorld(seed: number, options?: { gameMode?: GameMode; customTeams?: TeamBase[] }): GameWorld {
  if (options?.customTeams) requireCustomContent();
  // 1. Team bases — apply custom teams or game mode overrides
  const baseTeams = options?.customTeams ? parseCustomTeams(options.customTeams) : defaultTeams;
  const modeConfig = options?.gameMode ? getGameModeConfig(options.gameMode) : null;
  const finalTeams = modeConfig?.applyTeamOverrides ? modeConfig.applyTeamOverrides(baseTeams) : baseTeams;
  const teamBases: Record<string, TeamBase> = {};
  for (const team of finalTeams) {
    teamBases[team.id] = team;
  }

  // 2. Team states
  const teamStates = createInitialTeamStates(finalTeams);

  // 3. Coach bases
  const coachBases: Record<string, CoachBase> = {};
  for (const coach of defaultCoaches) {
    coachBases[coach.id] = {
      ...coach,
      preferredFormation: derivePreferredFormation(coach),
    };
  }

  // 4. Coach states
  const coachStates = createInitialCoachStates(defaultCoaches, defaultCoachAssignments);

  // 5. Apply coach assignments — coachStates is the single source of truth
  //    for who coaches whom, so we only write to that side. Team → coach is
  //    derived via `getTeamCoachId` (see src/engine/coaches/coach-lookup.ts).
  for (const [teamId, coachId] of Object.entries(defaultCoachAssignments)) {
    if (coachStates[coachId]) {
      coachStates[coachId] = { ...coachStates[coachId], currentTeamId: teamId, isUnemployed: false };
    }
  }

  // 6. Initialize coach careers
  const coachCareers: Record<string, CareerEntry[]> = {};
  for (const coach of defaultCoaches) {
    const teamId = coachStates[coach.id].currentTeamId;
    if (teamId) {
      const teamName = teamBases[teamId]?.name ?? teamId;
      coachCareers[coach.id] = [{
        teamId,
        teamName,
        fromSeason: 1,
        toSeason: null,
        fired: false,
        trophies: [],
      }];
    } else {
      coachCareers[coach.id] = [];
    }
  }

  // 7. Create RNG
  const rng = new SeededRNG(seed);

  // 8. Generate squads (permanent, once)
  const { squads, nextPlayerUuidCounter } = generateAllSquads(finalTeams, seed + 7777);
  const playerStats = createInitialPlayerStats(squads);
  const playerStatSegments = createInitialPlayerStatSegments(squads);

  // Build an initial world (partial) so initializeNewSeason can fill it out
  const world: GameWorld = {
    seasonState: undefined!,
    teamBases,
    teamStates,
    /** B2 — starting operating doctrine per club; drifts at every season-end. */
    clubDoctrines: Object.fromEntries(
      Object.values(teamBases).map((team) => [team.id, deriveInitialDoctrine(team)]),
    ),
    /** B3 — every club starts at the league-average academy level. */
    academyLevels: Object.fromEntries(
      Object.values(teamBases).map((team) => [team.id, deriveInitialAcademyState()]),
    ),
    /** League climate starts neutral on both axes and drifts from season one. */
    leagueClimate: { armsRace: 0, talentEra: 0 },
    coachBases,
    coachStates,
    coachCareers,
    league1Standings: [],
    league2Standings: [],
    league3Standings: [],
    leagueCup: undefined!,
    superCup: undefined!,
    worldCup: null,
    worldCupEditions: [],
    continentalCups: { mainland_cup: null, southern_cup: null, eastern_cup: null },
    honorHistory: [],
    teamTrophies: {},
    coachTrophies: {},
    teamSeasonRecords: {},
    coachChangesThisSeason: [],
    squads,
    playerStats,
    playerStatSegments,
    nextPlayerUuidCounter,
    retirementHistory: [],
    freeAgentPool: [],
    transferRumors: [],
    playerStatsHistory: {},
    transferWindow: null,
    coachCandidatePool: [],
    coachRetirementHistory: [],
    nextCoachIdCounter: 0,
    activeEvents: [],
    achievements: [],
    newsLog: [],
    seed,
    rngState: rng.getState(),
    seasonStartLevels: {},
    seasonBuffs: [],
    predictionHistory: [],
    godHandUsed: false,
    godHandHistory: [],
    activeStorylines: [],
    storylineHistory: [],
    storylineCooldowns: [],
    pendingObservationJudgment: null,
    observationRecord: {
      total: 0,
      correct: 0,
      currentStreak: 0,
      bestStreak: 0,
      recent: [],
      seasonTotal: 0,
      seasonCorrect: 0,
      seasonCurrentStreak: 0,
      seasonBestStreak: 0,
    },
    observerSeasonTrajectories: [],
    matchHistory: [],
    seasonBuffsHistory: [],
    playerAwardsHistory: [],
    transferHistory: [],
    memorableMatches: [],
    gameMode: options?.gameMode ?? 'free',
    totalElapsedWindows: 0,
    teamFinances: {},
  };

  // Initialize empty trophies / records for every team
  for (const teamId of Object.keys(teamBases)) {
    world.teamTrophies[teamId] = [];
    world.teamSeasonRecords[teamId] = [];
  }
  for (const coachId of Object.keys(coachBases)) {
    world.coachTrophies[coachId] = [];
  }

  // Phase H — seed starting cash by reputation tier. See finance.ts for
  // tier thresholds and starting amounts.
  world.teamFinances = initTeamFinances(teamBases);

  // 8. Set up season 1
  return initializeNewSeason(world);
}

/**
 * Initialize a new season: generate fixtures, cups, calendar, and standings.
 */
export function initializeNewSeason(world: GameWorld): GameWorld {
  const seasonNumber = world.seasonState?.seasonNumber
    ? world.seasonState.seasonNumber + 1
    : 1;

  const rng = new SeededRNG(world.rngState);

  // Snapshot league levels at season start (used for promotion/relegation detection)
  const seasonStartLevels: Record<string, 1 | 2 | 3> = {};
  for (const teamId of getAllTeamIds(world.teamStates)) {
    seasonStartLevels[teamId] = world.teamStates[teamId].leagueLevel;
  }

  // Team IDs by league level
  const l1Teams = getTeamIdsByLeague(world.teamStates, 1);
  const l2Teams = getTeamIdsByLeague(world.teamStates, 2);
  const l3Teams = getTeamIdsByLeague(world.teamStates, 3);
  const allTeamIds = getAllTeamIds(world.teamStates);

  // Generate league fixtures
  const league1Fixtures = generateLeagueFixtures(l1Teams, 1, seasonNumber, rng.nextInt(0, 999999));
  const league2Fixtures = generateLeagueFixtures(l2Teams, 2, seasonNumber, rng.nextInt(0, 999999));
  const league3Fixtures = generateLeagueFixtures(l3Teams, 3, seasonNumber, rng.nextInt(0, 999999));

  // Initialize league cup with all 32 teams
  const leagueCup = initLeagueCup(allTeamIds, seasonNumber, rng);

  // Determine super cup qualifiers (16 teams)
  let superCupTeams: string[];
  if (seasonNumber === 1) {
    // Season 1: top 10 from L1 by overall, top 4 from L2, top 2 from L3
    const l1Sorted = [...l1Teams].sort(
      (a, b) => (world.teamBases[b]?.overall ?? 0) - (world.teamBases[a]?.overall ?? 0),
    );
    const l2Sorted = [...l2Teams].sort(
      (a, b) => (world.teamBases[b]?.overall ?? 0) - (world.teamBases[a]?.overall ?? 0),
    );
    const l3Sorted = [...l3Teams].sort(
      (a, b) => (world.teamBases[b]?.overall ?? 0) - (world.teamBases[a]?.overall ?? 0),
    );
    superCupTeams = [
      ...l1Sorted.slice(0, superCupConfig.league1Spots),
      ...l2Sorted.slice(0, superCupConfig.league2Spots),
      ...l3Sorted.slice(0, superCupConfig.league3Spots),
    ];
  } else {
    // Later seasons: use last season's final standings
    const l1Top = world.league1Standings.slice(0, superCupConfig.league1Spots).map((s) => s.teamId);
    const l2Top = world.league2Standings.slice(0, superCupConfig.league2Spots).map((s) => s.teamId);
    const l3Top = world.league3Standings.slice(0, superCupConfig.league3Spots).map((s) => s.teamId);
    superCupTeams = [...l1Top, ...l2Top, ...l3Top];
  }

  // superCupTeams must stay ordered strongest-first — tier, then finishing
  // position inside the tier — because initSuperCup slices that order into
  // seeding pots. Reordering it here silently changes the draw.
  const superCup = initSuperCup(superCupTeams, seasonNumber, rng, superCupConfig.awayGoalRule);

  // ── Continental cups ──
  // S5, S11, S17...: a six-season cycle that never overlaps the four-season
  // World Cup. Every club in a supported region participates; the rolling
  // five-season coefficient only determines draw pots and tie-break order.
  const continentalCups: GameWorld['continentalCups'] = {
    mainland_cup: null,
    southern_cup: null,
    eastern_cup: null,
  };
  const isContinentalCupSeason = seasonNumber >= continentalCupConfig.firstSeason
    && (seasonNumber - continentalCupConfig.firstSeason) % continentalCupConfig.interval === 0;
  if (isContinentalCupSeason) {
    const teamsByRegion: Record<CupRegion, string[]> = { '大陆': [], '南洲': [], '东洲': [] };
    for (const teamId of allTeamIds) {
      const tb = world.teamBases[teamId];
      const cont = tb?.region?.split('+')[0] as CupRegion | undefined;
      if (cont && cont in teamsByRegion) {
        teamsByRegion[cont].push(teamId);
      }
    }
    const coefficient = rankClubCoefficients(world.teamBases, world.teamSeasonRecords);
    const coefficientRank = new Map(coefficient.map(entry => [entry.teamId, entry.rank]));
    const regionalRanking = (region: CupRegion) => [...teamsByRegion[region]]
      .sort((a, b) => (coefficientRank.get(a) ?? 999) - (coefficientRank.get(b) ?? 999));

    const canFormGroups = (teamIds: string[]) =>
      teamIds.length >= continentalCupConfig.teamsPerGroup
      && teamIds.length % continentalCupConfig.teamsPerGroup === 0;
    if (canFormGroups(teamsByRegion['大陆'])) {
      continentalCups.mainland_cup = initContinentalCup(
        '大陆',
        regionalRanking('大陆'),
        seasonNumber,
        rng,
      );
    }
    if (canFormGroups(teamsByRegion['南洲'])) {
      continentalCups.southern_cup = initContinentalCup(
        '南洲',
        regionalRanking('南洲'),
        seasonNumber,
        rng,
      );
    }
    if (canFormGroups(teamsByRegion['东洲'])) {
      continentalCups.eastern_cup = initContinentalCup(
        '东洲',
        regionalRanking('东洲'),
        seasonNumber,
        rng,
      );
    }
  }

  // Get super cup group fixtures for all 6 rounds
  const superCupGroupRoundFixtures: import('../../types/cup').CupFixture[][] = [];
  for (let r = 1; r <= 6; r++) {
    superCupGroupRoundFixtures.push(getSuperCupGroupFixtures(superCup, r));
  }

  // Get league cup R1 fixtures
  const leagueCupR1Fixtures = getLeagueCupCurrentFixtures(leagueCup);

  // Build season calendar
  const calendarInput: CalendarBuildInput = {
    seasonNumber,
    league1Fixtures,
    league2Fixtures,
    league3Fixtures,
    leagueCupR1Fixtures,
    superCupGroupRoundFixtures,
    continentalCupRounds: Math.max(
      0,
      ...Object.values(continentalCups)
        .filter((cup): cup is ContinentalCupState => cup !== null)
        .map(continentalCupWindowCount),
    ),
  };
  const baseCalendar = buildSeasonCalendar(calendarInput);

  // The calendar only reserves continental slots, so fill the opening
  // matchday now — otherwise the first continental window reads as an empty
  // stage until it has already been advanced.
  prefillContinentalCupWindow(baseCalendar, continentalCups, -1);

  // Create initial standings
  const league1Standings = createInitialStandings(l1Teams);
  const league2Standings = createInitialStandings(l2Teams);
  const league3Standings = createInitialStandings(l3Teams);

  // Check world cup year
  const isWorldCupYear = seasonNumber % BALANCE.WORLD_CUP_INTERVAL === 0;
  const worldCupPlan = isWorldCupYear
    ? ensureWorldCupEdition(
      world.worldCupEditions,
      allTeamIds,
      world.teamBases,
      seasonNumber,
      world.seed,
    )
    : null;
  const worldCupEditions = worldCupPlan?.editions ?? world.worldCupEditions ?? [];

  // A world cup year closes with the tournament, so its windows belong to this
  // season's calendar and its winner exists before settlement — which is what
  // lets awards, honours, team archives and prize money see it at all.
  //
  // Pots are seeded from `world.teamBases`, the overalls left by last season's
  // settlement. The old post-season path seeded them at the end of the season
  // the tournament followed, so the draw now reads one season earlier: a
  // tournament that closes a season cannot be seeded by that same season's
  // final numbers.
  const teamOveralls: Record<string, number> = {};
  for (const teamId of allTeamIds) {
    teamOveralls[teamId] = world.teamBases[teamId]?.overall ?? 0;
  }
  const worldCup = isWorldCupYear
    ? initWorldCup(
      selectWorldCupParticipants(allTeamIds, teamOveralls),
      seasonNumber,
      rng,
      worldCupPlan?.edition.hostTeamId,
    )
    : null;
  const calendar = worldCup
    ? insertWorldCupWindows(baseCalendar, seasonNumber, getWorldCupGroupRoundFixtures(worldCup))
    : baseCalendar;

  const seasonState: SeasonState = {
    seasonNumber,
    currentWindowIndex: 0,
    calendar,
    completed: false,
    isWorldCupYear,
  };

  const rngState = rng.getState();

  // ── Generate draw announcement news ──
  const drawNews: NewsItem[] = [];

  if (worldCupPlan?.created) {
    const host = world.teamBases[worldCupPlan.edition.hostTeamId];
    drawNews.push({
      id: `world-cup-host-S${seasonNumber}`,
      seasonNumber,
      windowIndex: 0,
      type: 'trophy',
      importance: 'major',
      title: `第${seasonNumber}赛季环球冠军杯主办地揭晓`,
      description: `${host?.name ?? worldCupPlan.edition.hostTeamId}成为本届东道主。全部32队仍将参赛，比赛保持中立场规则；东道主在自己的比赛中获得4%赛会氛围加成。`,
    });
  }

  if (worldCup) {
    const wcGroupInfo = worldCup.groups
      .map(g => `${g.groupName}组: ${g.teamIds.map(id => world.teamBases[id]?.name?.slice(0, 3) ?? id).join('/')}`)
      .join(' | ');
    drawNews.push({
      id: `draw-wc-S${seasonNumber}`,
      seasonNumber, windowIndex: 0, type: 'trophy',
      importance: 'major',
      title: `环球冠军杯分组抽签揭晓`,
      description: `本届赛事全部比赛按中立场计算，东道主在自己的比赛中获得4%赛会氛围加成。${wcGroupInfo}`,
    });
  }

  // League cup draw
  drawNews.push({
    id: `draw-lc-S${seasonNumber}`,
    seasonNumber, windowIndex: 0, type: 'match_result',
    title: `联赛杯抽签完成 — 32队单场淘汰`,
    description: `第${seasonNumber}赛季联赛杯抽签揭晓，32支球队将角逐联赛杯冠军。`,
  });

  // Super cup draw — show league composition
  const scL1Count = superCupTeams.filter(id => world.teamStates[id]?.leagueLevel === 1).length;
  const scL2Count = superCupTeams.filter(id => world.teamStates[id]?.leagueLevel === 2).length;
  const scL3Count = superCupTeams.filter(id => world.teamStates[id]?.leagueLevel === 3).length;
  const scGroupInfo = superCup.groups.map(g => `${g.groupName}组: ${g.teamIds.map(id => world.teamBases[id]?.name?.slice(0, 3) ?? id).join('/')}`).join(' | ');
  drawNews.push({
    id: `draw-sc-S${seasonNumber}`,
    seasonNumber, windowIndex: 0, type: 'match_result',
    title: `超级杯分组抽签揭晓 — ${scL1Count}顶${scL2Count}甲${scL3Count}乙`,
    description: scGroupInfo,
  });

  // Continental all-region draw
  if (isContinentalCupSeason) {
    const coefficient = rankClubCoefficients(world.teamBases, world.teamSeasonRecords);
    const coefficientRank = new Map(coefficient.map(entry => [entry.teamId, entry.rank]));
    for (const cup of [continentalCups.mainland_cup, continentalCups.southern_cup, continentalCups.eastern_cup]) {
      if (!cup) continue;
      const participantIds = [...cup.participantIds];
      const seededNames = participantIds
        .sort((a, b) => (coefficientRank.get(a) ?? 999) - (coefficientRank.get(b) ?? 999))
        .map(id => `${world.teamBases[id]?.shortName ?? id}(#${coefficientRank.get(id) ?? '-'})`)
        .join('、');
      drawNews.push({
        id: `draw-cc-${cup.type}-S${seasonNumber}`,
        seasonNumber, windowIndex: 0, type: 'match_result', importance: 'major',
        title: `${cup.name}全员分组揭晓 · 六年一届`,
        description: `${cup.region}全部${participantIds.length}支球队参加中立场赛事，近五季俱乐部积分只用于分档与同分排序：${seededNames}。`,
      });
    }
  }

  // ── Season buffs: reverse old buffs, then apply new ones ──
  const buffedTeamBases = { ...world.teamBases };

  // Reverse previous season's buffs
  for (const oldBuff of (world.seasonBuffs ?? [])) {
    const base = { ...buffedTeamBases[oldBuff.teamId] };
    if (!base) continue;
    for (const eff of oldBuff.effects) {
      base[eff.field] = Math.max(30, Math.min(99, (base[eff.field] ?? 50) - eff.delta));
    }
    buffedTeamBases[oldBuff.teamId] = base;
  }

  // Generate and apply new buffs
  const seasonBuffs = generateSeasonBuffs(allTeamIds, buffedTeamBases, rng);
  const buffNews: NewsItem[] = seasonBuffs.map(buff => ({
    id: `buff-S${seasonNumber}-${buff.teamId}-${buff.type}`,
    seasonNumber, windowIndex: 0, type: 'streak' as const,
    title: `${buffedTeamBases[buff.teamId]?.name} — ${buff.label}`,
    description: buff.description,
  }));

  // Apply new buff effects to team bases
  for (const buff of seasonBuffs) {
    const base = { ...buffedTeamBases[buff.teamId] };
    for (const eff of buff.effects) {
      base[eff.field] = Math.max(30, Math.min(99, (base[eff.field] ?? 50) + eff.delta));
    }
    buffedTeamBases[buff.teamId] = base;
  }

  // Archive current season's match results into matchHistory
  const prevSeason = world.seasonState?.seasonNumber ?? 0;
  const newMatchHistory = [...(world.matchHistory ?? [])];
  if (world.seasonState?.calendar) {
    // Build a teamId → coachId map once for this season's archive pass
    // (cheaper than walking coachStates per result).
    const teamCoachMap = buildTeamCoachMap(world.coachStates);
    for (const w of world.seasonState.calendar) {
      if (!w.completed || !w.results) continue;
      for (const r of w.results) {
        newMatchHistory.push({
          season: prevSeason,
          homeId: r.homeTeamId,
          awayId: r.awayTeamId,
          homeGoals: r.homeGoals + (r.etHomeGoals ?? 0),
          awayGoals: r.awayGoals + (r.etAwayGoals ?? 0),
          ...(r.extraTime ? { regHomeGoals: r.homeGoals, regAwayGoals: r.awayGoals } : {}),
          comp: r.competitionName,
          et: r.extraTime || undefined,
          pen: r.penalties ? `${r.penaltyHome}-${r.penaltyAway}` : undefined,
          homeCoachId: teamCoachMap.get(r.homeTeamId),
          awayCoachId: teamCoachMap.get(r.awayTeamId),
        });
      }
    }
  }

  // Archive previous season's buffs
  const newBuffsHistory = [...(world.seasonBuffsHistory ?? [])];
  if (prevSeason > 0 && (world.seasonBuffs ?? []).length > 0) {
    newBuffsHistory.push({ season: prevSeason, buffs: world.seasonBuffs ?? [] });
  }

  // Phase G — off-season cleanup. The helper mutates its argument, so direct
  // initializeNewSeason callers receive a fresh squad/player ownership graph.
  const squads = cloneSquadsForMutation(world.squads);
  resetDisciplineForNewSeason(squads, world.totalElapsedWindows ?? 0);

  // Snapshot the completed season before resetting current totals. Historical
  // rows retain player-level defensive actions plus team goals-against context,
  // which keeps archived position scores reproducible after the live state moves on.
  const playerStatsHistory = snapshotPlayerStatsHistory(world, prevSeason);

  return enforceStorageLimits({
    ...world,
    teamBases: buffedTeamBases,
    seasonState,
    league1Standings,
    league2Standings,
    league3Standings,
    leagueCup,
    superCup,
    worldCup,
    worldCupEditions,
    continentalCups,
    coachChangesThisSeason: [],
    squads,
    playerStats: createInitialPlayerStats(squads),
    playerStatSegments: createInitialPlayerStatSegments(squads),
    playerStatsHistory,
    newsLog: [...(world.newsLog ?? []), ...drawNews, ...buffNews],
    rngState,
    seasonStartLevels,
    seasonBuffs,
    prediction: undefined,
    godHandUsed: false,
    matchHistory: newMatchHistory,
    seasonBuffsHistory: newBuffsHistory,
  });
}

const SEASON_BUFF_TEMPLATES: {
  type: string;
  label: string;
  desc: (team: string) => string;
  effects: { field: import('../events').TeamNumericField; delta: number }[];
  positive: boolean;
}[] = [
  {
    type: 'hot_streak', label: '状态火热',
    desc: (t) => `${t}赛季前集训效果显著，全队状态爆棚，攻防两端均有提升。`,
    effects: [{ field: 'attack', delta: 4 }, { field: 'midfield', delta: 3 }, { field: 'stability', delta: 5 }],
    positive: true,
  },
  {
    type: 'cold_spell', label: '状态低迷',
    desc: (t) => `${t}休赛期人心涣散，多名主力表达不满，赛季前景堪忧。`,
    effects: [{ field: 'attack', delta: -3 }, { field: 'stability', delta: -5 }, { field: 'depth', delta: -3 }],
    positive: false,
  },
  {
    type: 'wonderkid', label: '球星诞生',
    desc: (t) => `${t}青训营走出一位天才少年，被誉为未来之星，攻击力大增。`,
    effects: [{ field: 'attack', delta: 6 }, { field: 'reputation', delta: 3 }],
    positive: true,
  },
  {
    type: 'iron_wall', label: '铁血防线',
    desc: (t) => `${t}苦练防守体系，后防线固若金汤，被称为本赛季最难攻破的堡垒。`,
    effects: [{ field: 'defense', delta: 6 }, { field: 'stability', delta: 4 }],
    positive: true,
  },
  {
    type: 'financial_crisis', label: '财务危机',
    desc: (t) => `${t}遭遇资金链断裂，被迫甩卖球员，阵容厚度严重缩水。`,
    // 此前第二项是 overall −2，同样对比赛零影响。财政危机应该真的削弱球队：
    // 甩卖球员之后攻防两端同时下降。
    effects: [
      { field: 'depth', delta: -6 },
      { field: 'attack', delta: -2 },
      { field: 'defense', delta: -2 },
    ],
    positive: false,
  },
  {
    type: 'tactical_revolution', label: '战术革新',
    desc: (t) => `${t}引入全新战术体系，中场控制力和进攻组织焕然一新。`,
    effects: [{ field: 'midfield', delta: 5 }, { field: 'attack', delta: 3 }],
    positive: true,
  },
];

function generateSeasonBuffs(
  teamIds: string[],
  teamBases: Record<string, TeamBase>,
  rng: SeededRNG,
): SeasonBuff[] {
  const shuffled = rng.shuffle([...teamIds]);
  const positiveTemplates = SEASON_BUFF_TEMPLATES.filter(t => t.positive);
  const negativeTemplates = SEASON_BUFF_TEMPLATES.filter(t => !t.positive);

  const buffs: SeasonBuff[] = [];
  const used = new Set<string>();

  // 2 positive + 1 negative
  for (let i = 0; i < 2; i++) {
    const teamId = shuffled.find(id => !used.has(id));
    if (!teamId) break;
    used.add(teamId);
    const template = rng.pick(positiveTemplates);
    buffs.push({
      teamId,
      type: template.type,
      label: template.label,
      description: template.desc(teamBases[teamId]?.name ?? teamId),
      effects: template.effects,
    });
  }
  const negTeamId = shuffled.find(id => !used.has(id));
  if (negTeamId) {
    used.add(negTeamId);
    const template = rng.pick(negativeTemplates);
    buffs.push({
      teamId: negTeamId,
      type: template.type,
      label: template.label,
      description: template.desc(teamBases[negTeamId]?.name ?? negTeamId),
      effects: template.effects,
    });
  }

  return buffs;
}

/**
 * Execute the current calendar window: simulate all matches and update state.
 *
 * `options.favoriteTeamIds` — Phase 2 transfer-window plumbing. Listed
 * teams have their incoming poach offers + outbound targets staged into
 * `world.transferWindow` for user decision rather than auto-resolved.
 */
export function executeCurrentWindow(world: GameWorld, options?: { favoriteTeamIds?: string[]; favoritePlayerIds?: string[] }): {
  world: GameWorld;
  results: MatchResult[];
  news: NewsItem[];
} {
  let window = getCurrentWindow(world);
  if (!window) {
    return { world, results: [], news: [] };
  }

  // v23 — non-blocking transfer window. If a favorite-team transfer
  // window is still open from the prior season-end, auto-resolve it
  // BEFORE running the next window. This decouples the engine from the
  // UI state — handleSeasonEnd never pauses, and any unhandled window
  // is silently committed on the user's next "推进". One news item is
  // emitted so the user sees what happened.
  const preNews: NewsItem[] = [];
  if (world.transferWindow && world.transferWindow.status === 'open') {
    const tw = world.transferWindow;
    const pendingOffers = tw.incomingOffers.filter(o => o.resolution === 'pending').length;
    const pendingTargets = tw.outgoingTargets.filter(t => t.resolution === 'pending').length;
    const totalPending = pendingOffers + pendingTargets;
    if (totalPending > 0) {
      world = autoResolveRemaining(world);
    }
    world = {
      ...world,
      transferWindow: null,
      // Safety net: keep stat.teamId in sync after the auto-resolve
      // moved players around. Idempotent if nothing actually moved.
      playerStats: syncPlayerStatsTeamIds(world.playerStats, world.squads),
    };
    if (totalPending > 0) {
      preNews.push({
        id: createNewsId(tw.season, world.seasonState.currentWindowIndex, 'auto-window'),
        seasonNumber: world.seasonState.seasonNumber,
        windowIndex: world.seasonState.currentWindowIndex,
        type: 'rumor',
        title: `📋 第${tw.season}赛季转会窗口已自动结算 (${totalPending} 项)`,
        description: `你未在赛季回顾里处理的 ${totalPending} 项转会决策已按默认策略自动完成。下次想精细操作可去「S${tw.season}回顾」打开。`,
      });
      world = { ...world, newsLog: [...world.newsLog, ...preNews] };
    }
    // After auto-resolve, getCurrentWindow result may be stale (transferWindow
    // is gone but currentWindowIndex didn't move). Re-fetch in case the
    // engine cares.
    window = getCurrentWindow(world);
    if (!window) {
      return { world, results: [], news: preNews };
    }
  }

  const rng = new SeededRNG(world.rngState);
  const seasonNumber = world.seasonState.seasonNumber;
  const windowIndex = world.seasonState.currentWindowIndex;

  // The season-opening window is pure presentation: its draws and pre-season
  // read are derived from world state at render time by `buildSeasonOpening`.
  // This branch touches no RNG and simulates nothing, which is what lets the
  // window exist without moving a single seeded match result.
  //
  // `totalElapsedWindows` counts *match-bearing* windows, so it stays put as
  // well — injury and suspension `untilWindow` timers are unaffected.
  //
  // The transfer auto-resolve above this branch has already run, so its notice
  // has to be returned. Returning an empty list here swallowed "N 项转会决策已
  // 自动完成" on exactly the window where a carried-over window lands.
  if (window.type === 'pre_season') {
    const calendar = [...world.seasonState.calendar];
    calendar[windowIndex] = { ...calendar[windowIndex], completed: true, results: [] };
    const nextWindowIndex = windowIndex + 1;
    return {
      world: {
        ...world,
        seasonState: {
          ...world.seasonState,
          calendar,
          currentWindowIndex: nextWindowIndex,
          completed: nextWindowIndex >= calendar.length,
        },
      },
      results: [],
      news: preNews,
    };
  }

  // Season end is a special case — delegates to season-end module
  if (window.type === 'season_end') {
    // Freeze the completed season before annual revaluation ages players and
    // recalculates ratings. initializeNewSeason is idempotent for this row and
    // will therefore only reset the live counters later.
    world = {
      ...world,
      playerStatsHistory: snapshotPlayerStatsHistory(world, world.seasonState.seasonNumber),
    };
    const newsCountBeforeSeasonEnd = world.newsLog.length;
    world = advanceStorylines(world, { finalizeSeason: true }).world;
    let updatedWorld = handleSeasonEnd({
      ...world,
      seasonState: { ...world.seasonState },
      rngState: rng.getState(),
    }, { favoriteTeamIds: options?.favoriteTeamIds ?? [], favoritePlayerIds: options?.favoritePlayerIds });

    const currentCal = [...updatedWorld.seasonState.calendar];
    if (windowIndex < currentCal.length) {
      currentCal[windowIndex] = { ...currentCal[windowIndex], completed: true, results: [] };
    }
    updatedWorld = {
      ...updatedWorld,
      seasonState: { ...updatedWorld.seasonState, calendar: currentCal },
      rngState: rng.getState(),
    };

    // v23 — non-blocking architecture. transferWindow no longer pauses
    // season rollover; handleSeasonEnd may have set one for favorite
    // team UX, but we proceed straight to the next season. The window lingers
    // on `world.transferWindow` and will be:
    //   - presented in the Dashboard's "S{N}回顾" tab so user can handle it
    //   - auto-resolved by the next `executeCurrentWindow` call (see
    //     pre-window auto-resolve block at the top of this function)
    updatedWorld = initializeNewSeason(updatedWorld);

    return {
      world: updatedWorld,
      results: [],
      news: [...preNews, ...updatedWorld.newsLog.slice(newsCountBeforeSeasonEnd)],
    };
  }

  // Window handlers populate current and future fixture slots as cup rounds
  // advance. Give them a writable calendar shell so those assignments are
  // retained in the returned world without touching the caller's calendar.
  const workingCalendar = world.seasonState.calendar.map(entry => ({ ...entry }));
  const workingSeasonState: SeasonState = {
    ...world.seasonState,
    calendar: workingCalendar,
  };
  window = workingCalendar[windowIndex];

  // Dispatch to window-type handler
  const windowResult = dispatchWindow(
    world,
    window,
    { ...world.teamStates },
    workingSeasonState,
    rng,
    world.league1Standings,
    world.league2Standings,
    world.league3Standings,
    world.leagueCup,
    world.superCup,
    world.worldCup,
    world.continentalCups,
  );

  // Advance the persistent counter after this window. Matchday snapshots make
  // stat credit independent of this value; new injury/suspension intervals
  // are anchored to the just-played (pre-bump) index below.
  const totalElapsedWindowsAfter = (world.totalElapsedWindows ?? 0)
    + (windowResult.results.length > 0 ? 1 : 0);

  // Post-match processing (rest, pressure, news, events)
  const postMatch = runPostMatchProcessing(
    world,
    windowResult.results,
    windowResult.teamsPlayed,
    windowResult.teamStates,
    { ...world.coachStates },
    { ...world.coachCareers },
    [...world.coachChangesThisSeason],
    window.type,
    seasonNumber,
    windowIndex,
    rng,
    windowResult.league1Standings ?? world.league1Standings,
    windowResult.league2Standings ?? world.league2Standings,
    windowResult.league3Standings ?? world.league3Standings,
    workingSeasonState,
  );

  // Update player stats — passes the post-bump global window so injured /
  // suspended players don't get credited an appearance.
  const updatedPlayerStatViews = windowResult.results.length > 0
    ? updatePlayerStatsAndSegmentsFromResults(
        world.playerStats,
        world.playerStatSegments ?? {},
        windowResult.results,
        world.squads,
        totalElapsedWindowsAfter,
      )
    : {
        playerStats: world.playerStats,
        playerStatSegments: world.playerStatSegments,
      };
  const updatedPlayerStats = updatedPlayerStatViews.playerStats;
  const updatedPlayerStatSegments = updatedPlayerStatViews.playerStatSegments;

  // Phase G mutates player fields while folding injuries and suspensions.
  // Give it an isolated snapshot so executing a window never changes the
  // caller's world or any player objects retained by React selectors.
  const updatedSquads = windowResult.results.length > 0
    ? cloneSquadsForTeamMutation(
        world.squads,
        windowResult.results.flatMap(result => [result.homeTeamId, result.awayTeamId]),
      )
    : world.squads;
  const injuryResult = windowResult.results.length > 0
    ? processInjuriesAndSuspensions({
        results: windowResult.results,
        squads: updatedSquads,
        playerStats: updatedPlayerStats,
        playerStatSegments: updatedPlayerStatSegments,
        teamBases: postMatch.teamBases,
        seasonNumber,
        globalWindowIdx: world.totalElapsedWindows ?? 0,
        windowIndex,
        rng,
      })
    : { injuriesApplied: [], suspensionsApplied: [], news: [] };

  // Mark window completed, advance index
  const seasonState = workingSeasonState;
  const updatedCalendar = [...seasonState.calendar];
  updatedCalendar[windowIndex] = {
    ...updatedCalendar[windowIndex],
    completed: true,
    results: windowResult.results,
  };

  const nextWindowIndex = windowIndex + 1;
  const isSeasonDone = nextWindowIndex >= updatedCalendar.length;

  const updatedSeasonState: SeasonState = {
    ...seasonState,
    calendar: updatedCalendar,
    currentWindowIndex: nextWindowIndex,
    completed: isSeasonDone,
  };

  let updatedWorld: GameWorld = {
    ...world,
    seasonState: updatedSeasonState,
    teamBases: postMatch.teamBases,
    teamStates: postMatch.teamStates,
    league1Standings: windowResult.league1Standings ?? world.league1Standings,
    league2Standings: windowResult.league2Standings ?? world.league2Standings,
    league3Standings: windowResult.league3Standings ?? world.league3Standings,
    leagueCup: windowResult.leagueCup ?? world.leagueCup,
    superCup: windowResult.superCup ?? world.superCup,
    worldCup: windowResult.worldCup !== undefined ? windowResult.worldCup : world.worldCup,
    continentalCups: windowResult.continentalCups ?? world.continentalCups,
    coachStates: postMatch.coachStates,
    coachCareers: postMatch.coachCareers,
    coachBases: Object.keys(postMatch.newCoachBases).length > 0
      ? { ...world.coachBases, ...postMatch.newCoachBases }
      : world.coachBases,
    coachChangesThisSeason: postMatch.coachChanges,
    squads: updatedSquads,
    playerStats: updatedPlayerStats,
    playerStatSegments: updatedPlayerStatSegments,
    activeEvents: postMatch.activeEvents,
    newsLog: [...world.newsLog, ...windowResult.news, ...postMatch.news, ...injuryResult.news],
    memorableMatches: appendMemorableMatches(world.memorableMatches, postMatch.memorableMatches),
    rngState: rng.getState(),
    totalElapsedWindows: totalElapsedWindowsAfter,
  };

  // v18 — transfer rumors: in the last ~10 windows of the season, every
  // 3 windows generate a small batch of "elite X interested in Y" rumors.
  // Persistent on world; cleared by season-end transfer pipeline.
  if (shouldGenerateRumors(updatedWorld)) {
    const rumorResult = generateRumors(updatedWorld, rng);
    if (rumorResult.rumors.length > 0) {
      updatedWorld = {
        ...updatedWorld,
        transferRumors: [...(updatedWorld.transferRumors ?? []), ...rumorResult.rumors],
        newsLog: [...updatedWorld.newsLog, ...rumorResult.news],
        rngState: rng.getState(),
      };
    }
  }

  const storylineResult = advanceStorylines(updatedWorld);
  updatedWorld = storylineResult.world;
  const storylineNews: NewsItem[] = storylineResult.news;

  // Pre-populate NEXT window if it needs dynamic fixtures
  if (!isSeasonDone) {
    const cal = updatedWorld.seasonState.calendar;
    const nwi = updatedWorld.seasonState.currentWindowIndex;
    if (nwi < cal.length) {
      const nextWin = cal[nwi];
      if (nextWin.type === 'relegation_playoff' && nextWin.fixtures.length === 0) {
        const pr = determinePromotionRelegation(
          updatedWorld.league1Standings,
          updatedWorld.league2Standings,
          updatedWorld.league3Standings,
          seasonNumber,
        );
        const nextCalendar = [...cal];
        nextCalendar[nwi] = { ...nextWin, fixtures: pr.playoffFixtures };
        updatedWorld = {
          ...updatedWorld,
          seasonState: {
            ...updatedWorld.seasonState,
            calendar: nextCalendar,
          },
        };
      }
    }
  }

  return {
    world: updatedWorld,
    results: windowResult.results,
    news: [...preNews, ...windowResult.news, ...postMatch.news, ...injuryResult.news, ...storylineNews],
  };
}

export { handleSeasonEnd } from './season-end';

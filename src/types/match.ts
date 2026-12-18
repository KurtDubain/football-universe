export type CompetitionType = 'league' | 'league_cup' | 'super_cup' | 'super_cup_group' | 'world_cup' | 'world_cup_group' | 'continental_cup' | 'relegation_playoff';

export type MatchPlayOrigin =
  | 'open_play'
  | 'counter'
  | 'corner'
  | 'direct_free_kick'
  | 'crossed_free_kick'
  | 'penalty';

export interface MatchSetPieceContext {
  side: 'left' | 'right' | 'central';
  delivery: 'near_post' | 'far_post' | 'central' | 'cutback' | 'direct';
  /** Only standalone set-piece events need an explicit non-shot resolution. */
  resolution?: 'cleared' | 'retained';
}

export type MatchFactorSource =
  | 'team_strength'
  | 'available_squad'
  | 'absences'
  | 'morale'
  | 'fatigue'
  | 'momentum'
  | 'home_advantage'
  | 'world_cup_host'
  | 'coach'
  | 'coach_execution'
  | 'coach_fit'
  | 'tactics'
  | 'tactical_matchup'
  | 'competition_fit'
  | 'underdog_response'
  | 'derby';

/** A public, quantized explanation derived from the authoritative match model. */
export interface MatchFactor {
  source: MatchFactorSource;
  beneficiary: 'home' | 'away' | 'both';
  direction: 'positive' | 'negative';
  importance: 1 | 2 | 3;
  label: string;
  detail: string;
  evidenceValue: number;
}

export interface MatchFixture {
  id: string;
  homeTeamId: string;
  awayTeamId: string;
  competitionType: CompetitionType;
  competitionName: string;
  roundLabel: string;
  leg?: 1 | 2; // for two-legged ties
  /** Aggregate context for a second leg. The first-leg home side is this fixture's away side. */
  firstLegResult?: { home: number; away: number };
  /** Whether away goals resolve an aggregate tie before extra time or penalties. */
  awayGoalsRule?: boolean;
  /**
   * Set true for matches played at a neutral venue.
   * When true: no home advantage is applied in the simulator, UI hides
   * the (主)/(客) suffix and renders a "中立场" badge instead. The
   * `homeTeamId` / `awayTeamId` fields are still used for stats and
   * event attribution; "home" is just a label, not a venue.
   */
  isNeutralVenue?: boolean;
  /** World Cup host identity. This never converts a neutral fixture into a home fixture. */
  tournamentHostTeamId?: string;
}

export interface MatchEvent {
  minute: number;
  type:
    | 'goal'
    | 'assist'
    | 'yellow_card'
    | 'red_card'
    | 'save'
    | 'miss'
    /** Penalty shootout goal only. Regular/ET penalties use `goal`. */
    | 'penalty_goal'
    /** Penalty shootout miss only. Regular/ET penalty misses use `miss`. */
    | 'penalty_miss'
    /** Team scoreline event only; never credits a normal player goal. */
    | 'own_goal'
    /** v22 — would-be goal denied by the goalkeeper. */
    | 'gk_save'
    /** v22 — would-be goal blocked on the line by a defender. */
    | 'df_block'
    /** One player leaves and another enters at this minute. */
    | 'substitution'
    /** A noteworthy corner; MatchStats.corners remains the full-match total. */
    | 'corner'
    /** A noteworthy direct or crossed free kick. */
    | 'free_kick';
  teamId: string;
  /** Holds a Player.uuid value (stable across transfers). */
  playerId?: string;
  playerNumber?: number;
  playerName?: string; // assigned player name for display
  description: string;
  /** Structured attack origin. Missing on legacy events means open play. */
  playOrigin?: MatchPlayOrigin;
  /** Presentation detail for corner/free-kick/penalty scenes. */
  setPiece?: MatchSetPieceContext;
  /**
   * v22 — for `gk_save` / `df_block` events only. Points to the would-be
   * scorer (and would-be assister, if the original goal had one) so the
   * stats pipeline can credit `bigChances` to the attacker and `keyPasses`
   * to the creator without affecting `goals` / `assists` counts.
   */
  deniedScorerId?: string;
  deniedAssisterId?: string;
  /** Substitution-only references. `playerId` is intentionally omitted. */
  playerInId?: string;
  playerOutId?: string;
  playerInName?: string;
  playerOutName?: string;
  /** Authoritative kick context for penalty-shootout events. Optional for legacy saves. */
  shootout?: {
    /** Overall kick order, starting at 1. */
    kickNumber: number;
    /** Round within the initial five or sudden-death sequence. */
    round: number;
    /** This team's kick number, starting at 1. */
    teamKickNumber: number;
    suddenDeath: boolean;
    outcome: 'scored' | 'saved' | 'off_target' | 'woodwork';
    goalkeeperId?: string;
    goalkeeperName?: string;
  };
}

export interface PenaltyShootoutKick {
  team: 'home' | 'away';
  kickNumber: number;
  round: number;
  teamKickNumber: number;
  suddenDeath: boolean;
  outcome: 'scored' | 'saved' | 'off_target' | 'woodwork';
}

export interface PenaltyShootoutResult {
  homeScore: number;
  awayScore: number;
  kicks: PenaltyShootoutKick[];
}

export interface MatchStats {
  possession: [number, number]; // home%, away%
  shots: [number, number];
  shotsOnTarget: [number, number];
  corners: [number, number];
  fouls: [number, number];
  yellowCards: [number, number];
  redCards: [number, number];
}

export type FeaturedPlayerReason = 'ability' | 'form' | 'defensive_anchor' | 'creator' | 'finisher' | 'previous_award';

/** Frozen pre-match identity; selection itself never grants another buff. */
export interface FeaturedPlayerSnapshot {
  playerId: string;
  playerName: string;
  teamId: string;
  position: import('./player').PlayerPosition;
  ratingAtKickoff: number;
  seasonScoreAtKickoff?: number;
  marginalUnitImpact: number;
  impactUnit: 'attack' | 'midfield' | 'defense';
  reason: FeaturedPlayerReason;
}

export interface MatchResult {
  fixtureId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeGoals: number;
  awayGoals: number;
  extraTime: boolean;
  etHomeGoals?: number;
  etAwayGoals?: number;
  penalties: boolean;
  penaltyHome?: number;
  penaltyAway?: number;
  events: MatchEvent[];
  stats: MatchStats;
  /**
   * Compact, authoritative defensive totals generated from this match's
   * possession, shots, corners, player ability, and actual participation.
   * Kept separate from the event feed so routine defensive volume does not
   * bloat long-running saves with dozens of low-value timeline entries.
   */
  defensiveContributions?: Record<string, {
    playerId: string;
    teamId: string;
    interceptions: number;
    clearances: number;
    /** Ordinary saves inferred from this match's reconciled shots on target. */
    routineSaves?: number;
  }>;
  competitionType: CompetitionType;
  competitionName: string;
  roundLabel: string;
  motm?: {
    /** Stable Player.uuid used for aggregation and navigation. */
    playerId: string;
    playerName: string;
    teamId: string;
  };
  /** Exact squad selected by the simulator; optional for legacy saves. */
  homeMatchday?: MatchdaySnapshot;
  awayMatchday?: MatchdaySnapshot;
  /** True if the match was played at a neutral venue. */
  isNeutralVenue?: boolean;
  /** Frozen World Cup host identity for historical explanation and replay UI. */
  tournamentHostTeamId?: string;
  /** Frozen tactical identities used by the authoritative match model. */
  homeTactics?: import('./coach').MatchTacticsSnapshot;
  awayTactics?: import('./coach').MatchTacticsSnapshot;
  /** Up to five qualifying starters, with no forced home/away quota. */
  featuredPlayers?: FeaturedPlayerSnapshot[];
  /** Deterministic pre-match forecast used by predictions, odds, and upset labels. */
  prediction?: {
    homeWinPct: number;
    drawPct: number;
    awayWinPct: number;
    homeExpectedGoals: number;
    awayExpectedGoals: number;
    /** Frozen pre-match explanation; never rebuilt from a later world state. */
    factors?: MatchFactor[];
  };
  /** User explicitly archived replay-only detail to reduce save size. */
  detailsArchived?: boolean;
}

export interface MatchdaySnapshot {
  /** The actual starting shape used to select this XI. */
  formation?: import('./coach').CoachFormation;
  players: Array<{
    playerId: string;
    playerNumber?: number;
    playerName?: string;
    position: 'GK' | 'DF' | 'MF' | 'FW';
    role?: 'starter' | 'bench';
    /** 0 for starters, substitution minute for used substitutes, null when unused. */
    enteredMinute?: number | null;
    /** Substitution/dismissal minute for players who leave, otherwise match duration. */
    exitedMinute?: number | null;
    minutesPlayed?: number;
  }>;
  substitutions?: Array<{
    minute: number;
    playerInId: string;
    playerOutId: string;
  }>;
  durationMinutes?: 90 | 120;
  emergencyFloor: boolean;
  availableCount: number;
}

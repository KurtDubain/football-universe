import { preset } from '../edition/preset';
import { FAVORITE_PLAYER_LIMIT } from '../config/player-observation';
import { BALANCE } from '../config/balance';
import { EDITION, PRESET_ID } from '../edition/policy';
import type { PersistStorage, StateStorage, StorageValue } from 'zustand/middleware';
import type { GameWorld } from '../engine/season/season-manager';
import { repairLeagueHonors } from '../engine/honors/repair-league-honors';
import { backfillCoachRecords } from '../engine/honors/backfill-coach-records';
import { parseCustomTeams } from '../engine/validation/custom-teams';
import { isNeutralVenueFixture } from '../engine/competitions/venue-policy';
import {
  PLAYER_STAT_OPTIONAL_COUNTER_FIELDS as OPTIONAL_PLAYER_STAT_NUMBER_FIELDS,
  PLAYER_STAT_REQUIRED_COUNTER_FIELDS as PLAYER_STAT_NUMBER_FIELDS,
} from '../engine/players/player-stat-fields';
import {
  compressedStorage,
  getLatestCompressedStorageReadPerformance,
  queueCompressedJSONValue,
  syncCompressedStorageOwner,
  type CompressedStorageReadPerformance,
} from './compressed-storage';
import { SAVE_DIAGNOSTIC_KEY, SAVE_SCHEMA_VERSION, SAVE_STORAGE_KEY } from './save-constants';

export { SAVE_DIAGNOSTIC_KEY, SAVE_SCHEMA_VERSION, SAVE_STORAGE_KEY } from './save-constants';

type JsonRecord = Record<string, unknown>;
const OBSERVATION_THEME_PREFERENCES = new Set([
  'auto',
  'disabled',
  'giant_defense',
  'dark_horse_challenge',
  'promotion_survival',
  'player_growth',
  'pure_observation',
]);
const COMPETITION_TYPES = new Set([
  'league',
  'league_cup',
  'super_cup',
  'super_cup_group',
  'world_cup',
  'world_cup_group',
  'continental_cup',
  'relegation_playoff',
]);
const OBSERVATION_THEME_TYPES = new Set([
  'giant_defense',
  'dark_horse_challenge',
  'promotion_survival',
  'player_growth',
  'pure_observation',
]);
const OBSERVER_PHASES = new Set(['opening', 'midseason', 'run_in', 'final']);
const DESTINY_DEVIATION_TIERS = new Set(['normal', 'minor', 'upset', 'major_upset']);
const COACH_FORMATIONS = new Set(['4-3-3', '4-2-3-1', '4-4-2', '5-4-1']);
const MATCH_APPROACHES = new Set(['pressing', 'control', 'balanced', 'counter', 'low_block']);
const TACTICS_REASONS = new Set([
  'coach_identity',
  'underdog_response',
  'control_favorite',
  'fatigue_management',
  'cup_caution',
]);
const TACTICS_EXECUTION = new Set(['developing', 'coherent', 'elite']);
const PLAYER_POSITIONS = new Set(['GK', 'DF', 'MF', 'FW']);
const FEATURED_PLAYER_REASONS = new Set(['ability', 'form', 'defensive_anchor', 'creator', 'finisher', 'previous_award']);
const PLAYER_IMPACT_UNITS = new Set(['attack', 'midfield', 'defense']);
const NARRATIVE_MEMORY_LIMIT = 32;

export interface CurrentSaveEnvelope {
  edition?: string;
  presetId?: string;
  version: typeof SAVE_SCHEMA_VERSION;
  state: JsonRecord & {
    initialized: true;
    world: GameWorld;
  };
}

export interface SaveRecoveryDiagnostic {
  recoveredAt: string;
  reason: string;
  payload: string;
}

export interface SaveLoadPerformance {
  source: CompressedStorageReadPerformance['source'];
  storageReadMs: number;
  decompressionMs: number;
  parseMs: number;
  validationMs: number;
  totalMs: number;
  compressedChars: number;
  decompressedChars: number;
  recovered: boolean;
  failureReason?: string;
}

let latestRecovery: SaveRecoveryDiagnostic | null = null;
let latestSaveLoadPerformance: SaveLoadPerformance | null = null;
/**
 * The newest envelope this page has handed to storage (or hydrated from it).
 * When a write is refused or fails, this is the save the page is actually
 * playing — the one on disk is older.
 */
let latestEnvelope: unknown = null;

function nowMs(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(parent: JsonRecord, key: string): JsonRecord {
  const value = parent[key];
  if (!isRecord(value)) throw new Error(`存档缺少当前版本所需字段：${key}`);
  return value;
}

function requireArray(parent: JsonRecord, key: string): unknown[] {
  const value = parent[key];
  if (!Array.isArray(value)) throw new Error(`存档缺少当前版本所需字段：${key}`);
  return value;
}

function requireString(parent: JsonRecord, key: string, context: string): string {
  const value = parent[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${context}字段 ${key} 无效`);
  return value;
}

function requireBoolean(parent: JsonRecord, key: string, context: string): boolean {
  const value = parent[key];
  if (typeof value !== 'boolean') throw new Error(`${context}字段 ${key} 无效`);
  return value;
}

function requireFiniteNumber(parent: JsonRecord, key: string, context: string): number {
  const value = parent[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${context}字段 ${key} 无效`);
  return value;
}

function normalizeLegacyTeamPresentation(world: JsonRecord): void {
  const teamBases = world.teamBases;
  if (!isRecord(teamBases)) return;

  for (const rule of preset.legacyShortNames) {
    const team = teamBases[rule.teamId];
    if (isRecord(team) && team.shortName === rule.from) team.shortName = rule.to;
  }

  const playerStatsHistory = world.playerStatsHistory;
  if (!isRecord(playerStatsHistory)) return;
  for (const entries of Object.values(playerStatsHistory)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      for (const rule of preset.legacyShortNames) {
        if (isRecord(entry) && entry.teamId === rule.teamId && entry.teamShortName === rule.from) {
          entry.teamShortName = rule.to;
        }
      }
    }
  }
}

const REQUIRED_WORLD_RECORDS = [
  'teamBases',
  'teamStates',
  'coachBases',
  'coachStates',
  'coachCareers',
  'teamTrophies',
  'coachTrophies',
  'teamSeasonRecords',
  'squads',
  'playerStats',
  'seasonStartLevels',
  'playerStatsHistory',
  'teamFinances',
] as const;

const REQUIRED_WORLD_ARRAYS = [
  'league1Standings',
  'league2Standings',
  'league3Standings',
  'honorHistory',
  'coachChangesThisSeason',
  'retirementHistory',
  'freeAgentPool',
  'transferRumors',
  'coachCandidatePool',
  'coachRetirementHistory',
  'activeEvents',
  'achievements',
  'newsLog',
  'seasonBuffs',
  'matchHistory',
  'seasonBuffsHistory',
  'playerAwardsHistory',
  'transferHistory',
  'memorableMatches',
  'observerSeasonTrajectories',
] as const;

const PLAYER_NUMBER_FIELDS = [
  'number',
  'rating',
  'peakRating',
  'peakAge',
  'goalScoring',
  'age',
  'marketValue',
] as const;

const OPTIONAL_PLAYER_SCORE_NUMBER_FIELDS = [
  'seasonScore',
  'positionQuality',
  'availabilityScore',
  'leagueStrength',
  'scoreConfidence',
  'scoreVersion',
] as const;

function validateOptionalNonNegativeNumbers(value: JsonRecord, context: string): void {
  for (const key of [...OPTIONAL_PLAYER_STAT_NUMBER_FIELDS, ...OPTIONAL_PLAYER_SCORE_NUMBER_FIELDS]) {
    if (value[key] === undefined) continue;
    const field = requireFiniteNumber(value, key, context);
    if (field < 0) throw new Error(`${context}字段 ${key} 不能为负数`);
  }
}

/**
 * Upper bound for the two scores that can legitimately exceed 100.
 *
 * Mirrors `PLAYER_SCORE_CEILING` in engine/players/player-performance.ts. From
 * score version 3 the scale is no longer capped at 100, because a capped scale
 * made the strongest seasons tie and handed the tiebreak to a uuid. Kept as a
 * local literal rather than an import so the save schema stays free of engine
 * dependencies.
 */
const PLAYER_SCORE_CEILING = 120;

function validatePlayerScoreFields(value: JsonRecord, context: string): void {
  // seasonScore and positionQuality can exceed 100 by design; the two ratio
  // fields cannot, so they keep the tight bound and still catch real corruption.
  for (const key of ['seasonScore', 'positionQuality'] as const) {
    const field = value[key];
    if (field !== undefined && (typeof field !== 'number' || field < 0 || field > PLAYER_SCORE_CEILING)) {
      throw new Error(`${context}字段 ${key} 必须在 0 到 ${PLAYER_SCORE_CEILING} 之间`);
    }
  }
  for (const key of ['availabilityScore', 'leagueStrength'] as const) {
    const field = value[key];
    if (field !== undefined && (typeof field !== 'number' || field < 0 || field > 100)) {
      throw new Error(`${context}字段 ${key} 必须在 0 到 100 之间`);
    }
  }
  const confidence = value.scoreConfidence;
  if (confidence !== undefined && (typeof confidence !== 'number' || confidence < 0 || confidence > 1)) {
    throw new Error(`${context}字段 scoreConfidence 必须在 0 到 1 之间`);
  }
  const matches = value.teamMatchesAllCompetitions;
  const missed = value.missedMatches;
  const injured = value.injuryAbsenceMatches;
  if (typeof matches === 'number' && typeof missed === 'number' && missed > matches) {
    throw new Error(`${context}缺席场次不能超过球队比赛场次`);
  }
  if (typeof missed === 'number' && typeof injured === 'number' && injured > missed) {
    throw new Error(`${context}伤缺场次不能超过总缺席场次`);
  }
}

function validateTournamentHost(
  value: JsonRecord,
  competitionType: string,
  teamIds: Set<string>,
  context: string,
): void {
  if (value.tournamentHostTeamId === undefined) return;
  if (
    typeof value.tournamentHostTeamId !== 'string'
    || !teamIds.has(value.tournamentHostTeamId)
    || (competitionType !== 'world_cup' && competitionType !== 'world_cup_group')
  ) {
    throw new Error(`${context}世界杯东道主字段无效`);
  }
}

function validateMatchTacticsSnapshot(value: unknown, context: string): void {
  if (!isRecord(value)) throw new Error(`${context}战术快照无效`);
  if (!COACH_FORMATIONS.has(value.formation as string)) throw new Error(`${context}阵型无效`);
  if (!MATCH_APPROACHES.has(value.approach as string)) throw new Error(`${context}比赛策略无效`);
  if (!TACTICS_REASONS.has(value.reason as string)) throw new Error(`${context}战术原因无效`);
  if (!TACTICS_EXECUTION.has(value.execution as string)) throw new Error(`${context}战术执行档位无效`);
  for (const field of ['attackDelta', 'midfieldDelta', 'defenseDelta']) {
    const amount = requireFiniteNumber(value, field, context);
    if (Math.abs(amount) > 3) throw new Error(`${context}字段 ${field} 超出范围`);
  }
  const tags = requireArray(value, 'tags');
  if (tags.length > 3 || tags.some(tag => typeof tag !== 'string' || tag.length === 0)) {
    throw new Error(`${context}战术标签无效`);
  }
}

function startingPlayerIds(result: JsonRecord): Set<string> {
  const ids = new Set<string>();
  for (const key of ['homeMatchday', 'awayMatchday']) {
    const snapshot = result[key];
    if (!isRecord(snapshot) || !Array.isArray(snapshot.players)) continue;
    for (const player of snapshot.players) {
      if (!isRecord(player) || typeof player.playerId !== 'string') continue;
      if (player.role === 'starter' || player.enteredMinute === 0) ids.add(player.playerId);
    }
  }
  return ids;
}

function validateFeaturedPlayers(
  value: unknown,
  result: JsonRecord,
  homeTeamId: string,
  awayTeamId: string,
  context: string,
): void {
  if (!Array.isArray(value) || value.length > 5) throw new Error(`${context}焦点球员列表无效`);
  const seen = new Set<string>();
  const starters = startingPlayerIds(result);
  for (const entry of value) {
    if (!isRecord(entry)) throw new Error(`${context}焦点球员无效`);
    const playerId = requireString(entry, 'playerId', `${context}焦点球员 `);
    requireString(entry, 'playerName', `${context}焦点球员 ${playerId} `);
    const teamId = requireString(entry, 'teamId', `${context}焦点球员 ${playerId} `);
    if (seen.has(playerId) || (teamId !== homeTeamId && teamId !== awayTeamId)) {
      throw new Error(`${context}焦点球员 ${playerId} 的归属无效`);
    }
    if (starters.size > 0 && !starters.has(playerId)) {
      throw new Error(`${context}焦点球员 ${playerId} 不在真实首发中`);
    }
    seen.add(playerId);
    if (!PLAYER_POSITIONS.has(entry.position as string)) throw new Error(`${context}焦点球员 ${playerId} 位置无效`);
    if (!FEATURED_PLAYER_REASONS.has(entry.reason as string)) throw new Error(`${context}焦点球员 ${playerId} 原因无效`);
    if (!PLAYER_IMPACT_UNITS.has(entry.impactUnit as string)) throw new Error(`${context}焦点球员 ${playerId} 影响单位无效`);
    const rating = requireFiniteNumber(entry, 'ratingAtKickoff', `${context}焦点球员 ${playerId} `);
    const marginal = requireFiniteNumber(entry, 'marginalUnitImpact', `${context}焦点球员 ${playerId} `);
    if (rating < 0 || rating > 100 || marginal < 0 || marginal > BALANCE.PLAYER_BOOST_CAP) {
      throw new Error(`${context}焦点球员 ${playerId} 数值超出范围`);
    }
    if (entry.seasonScoreAtKickoff !== undefined) {
      const score = requireFiniteNumber(entry, 'seasonScoreAtKickoff', `${context}焦点球员 ${playerId} `);
      if (score < 0 || score > PLAYER_SCORE_CEILING) throw new Error(`${context}焦点球员 ${playerId} 赛季评分超出范围`);
    }
  }
}

function validateCalendarWindow(value: unknown, index: number, teamIds: Set<string>): void {
  if (!isRecord(value)) throw new Error(`存档赛程窗口 ${index + 1} 无效`);
  requireFiniteNumber(value, 'id', `存档赛程窗口 ${index + 1} `);
  requireString(value, 'type', `存档赛程窗口 ${index + 1} `);
  requireString(value, 'label', `存档赛程窗口 ${index + 1} `);
  requireString(value, 'description', `存档赛程窗口 ${index + 1} `);
  requireBoolean(value, 'completed', `存档赛程窗口 ${index + 1} `);

  const fixtures = requireArray(value, 'fixtures');
  for (const [fixtureIndex, fixture] of fixtures.entries()) {
    if (!isRecord(fixture)) throw new Error(`存档赛程窗口 ${index + 1} 的比赛 ${fixtureIndex + 1} 无效`);
    requireString(fixture, 'id', '存档比赛 ');
    const homeTeamId = requireString(fixture, 'homeTeamId', '存档比赛 ');
    const awayTeamId = requireString(fixture, 'awayTeamId', '存档比赛 ');
    const competitionType = requireString(fixture, 'competitionType', '存档比赛 ');
    if (!COMPETITION_TYPES.has(competitionType)) throw new Error(`存档比赛 ${fixture.id as string} 的赛事类型无效`);
    requireString(fixture, 'competitionName', '存档比赛 ');
    const roundLabel = requireString(fixture, 'roundLabel', '存档比赛 ');
    if (!teamIds.has(homeTeamId) || !teamIds.has(awayTeamId) || homeTeamId === awayTeamId) {
      throw new Error(`存档比赛 ${fixture.id as string} 引用了无效球队`);
    }
    const expectedNeutral = isNeutralVenueFixture({
      competitionType: competitionType as GameWorld['seasonState']['calendar'][number]['fixtures'][number]['competitionType'],
      roundLabel,
    });
    if (expectedNeutral && fixture.isNeutralVenue !== true) {
      throw new Error(`存档比赛 ${fixture.id as string} 缺少中立场标记`);
    }
    if (!expectedNeutral && fixture.isNeutralVenue === true) {
      throw new Error(`存档比赛 ${fixture.id as string} 的场地标记与赛事规则不一致`);
    }
    validateTournamentHost(fixture, competitionType, teamIds, `存档比赛 ${fixture.id as string} `);
  }

  const results = requireArray(value, 'results');
  for (const [resultIndex, result] of results.entries()) {
    if (!isRecord(result)) throw new Error(`存档赛果 ${resultIndex + 1} 无效`);
    requireString(result, 'fixtureId', '存档赛果 ');
    const homeTeamId = requireString(result, 'homeTeamId', '存档赛果 ');
    const awayTeamId = requireString(result, 'awayTeamId', '存档赛果 ');
    requireFiniteNumber(result, 'homeGoals', '存档赛果 ');
    requireFiniteNumber(result, 'awayGoals', '存档赛果 ');
    requireBoolean(result, 'extraTime', '存档赛果 ');
    requireBoolean(result, 'penalties', '存档赛果 ');
    requireArray(result, 'events');
    requireRecord(result, 'stats');
    if (result.defensiveContributions !== undefined) {
      if (!isRecord(result.defensiveContributions)) {
        throw new Error(`存档赛果 ${result.fixtureId as string} 的防守贡献无效`);
      }
      for (const [playerId, contribution] of Object.entries(result.defensiveContributions)) {
        if (!isRecord(contribution) || contribution.playerId !== playerId) {
          throw new Error(`存档赛果 ${result.fixtureId as string} 的防守贡献球员无效`);
        }
        requireString(contribution, 'teamId', `球员 ${playerId} 防守贡献 `);
        for (const field of ['interceptions', 'clearances']) {
          const amount = requireFiniteNumber(contribution, field, `球员 ${playerId} 防守贡献 `);
          if (amount < 0) throw new Error(`球员 ${playerId} 防守贡献字段 ${field} 不能为负数`);
        }
        validateOptionalNonNegativeNumbers(contribution, `球员 ${playerId} 防守贡献 `);
      }
    }
    if (result.homeTactics !== undefined) {
      validateMatchTacticsSnapshot(result.homeTactics, `存档赛果 ${result.fixtureId as string} 主队`);
    }
    if (result.awayTactics !== undefined) {
      validateMatchTacticsSnapshot(result.awayTactics, `存档赛果 ${result.fixtureId as string} 客队`);
    }
    if (result.featuredPlayers !== undefined) {
      validateFeaturedPlayers(
        result.featuredPlayers,
        result,
        homeTeamId,
        awayTeamId,
        `存档赛果 ${result.fixtureId as string} `,
      );
    }
    if (!teamIds.has(homeTeamId) || !teamIds.has(awayTeamId)) {
      throw new Error(`存档赛果 ${result.fixtureId as string} 引用了无效球队`);
    }
    const competitionType = requireString(result, 'competitionType', '存档赛果 ');
    if (!COMPETITION_TYPES.has(competitionType)) throw new Error(`存档赛果 ${result.fixtureId as string} 的赛事类型无效`);
    const roundLabel = requireString(result, 'roundLabel', '存档赛果 ');
    const expectedNeutral = isNeutralVenueFixture({
      competitionType: competitionType as GameWorld['seasonState']['calendar'][number]['fixtures'][number]['competitionType'],
      roundLabel,
    });
    if (expectedNeutral && result.isNeutralVenue !== true) {
      throw new Error(`存档赛果 ${result.fixtureId as string} 缺少中立场标记`);
    }
    if (!expectedNeutral && result.isNeutralVenue === true) {
      throw new Error(`存档赛果 ${result.fixtureId as string} 的场地标记与赛事规则不一致`);
    }
    validateTournamentHost(result, competitionType, teamIds, `存档赛果 ${result.fixtureId as string} `);
  }
}

function validateCupFixtureVenue(
  value: unknown,
  context: string,
  teamIds: Set<string>,
  competitionType: 'league_cup' | 'super_cup' | 'world_cup' | 'continental_cup',
): JsonRecord {
  if (!isRecord(value)) throw new Error(`${context}对阵无效`);
  const id = requireString(value, 'id', `${context}对阵 `);
  const homeTeamId = requireString(value, 'homeTeamId', `${context}对阵 `);
  const awayTeamId = requireString(value, 'awayTeamId', `${context}对阵 `);
  requireFiniteNumber(value, 'round', `${context}对阵 `);
  requireString(value, 'roundName', `${context}对阵 `);
  if (!teamIds.has(homeTeamId) || !teamIds.has(awayTeamId) || homeTeamId === awayTeamId) {
    throw new Error(`${context}对阵 ${id} 引用了无效球队`);
  }
  const expectedNeutral = isNeutralVenueFixture({
    competitionType,
    roundLabel: value.roundName as string,
  });
  if (expectedNeutral && value.isNeutralVenue !== true) {
    throw new Error(`${context}对阵 ${id} 缺少中立场标记`);
  }
  if (!expectedNeutral && value.isNeutralVenue === true) {
    throw new Error(`${context}对阵 ${id} 的场地标记与赛事规则不一致`);
  }
  validateTournamentHost(value, competitionType, teamIds, `${context}对阵 ${id} `);
  if (value.result !== undefined && !isRecord(value.result)) throw new Error(`${context}对阵 ${id} 的赛果无效`);
  return value;
}

function validateNeutralGroup(
  value: unknown,
  context: string,
  expectedTeams: number,
  teamIds: Set<string>,
  competitionType: 'world_cup' | 'continental_cup',
): string[] {
  if (!isRecord(value)) throw new Error(`${context}小组无效`);
  requireString(value, 'groupName', `${context}小组 `);
  const groupTeamIds = requireArray(value, 'teamIds').map((teamId) => {
    if (typeof teamId !== 'string' || !teamIds.has(teamId)) throw new Error(`${context}小组引用了无效球队`);
    return teamId;
  });
  if (groupTeamIds.length !== expectedTeams || new Set(groupTeamIds).size !== expectedTeams) {
    throw new Error(`${context}小组球队数量无效`);
  }
  const standings = requireArray(value, 'standings');
  if (standings.length !== expectedTeams) throw new Error(`${context}小组积分榜数量无效`);
  const standingIds = new Set(standings.map((entry) => {
    if (!isRecord(entry)) throw new Error(`${context}小组积分榜无效`);
    return requireString(entry, 'teamId', `${context}小组积分榜 `);
  }));
  if (standingIds.size !== expectedTeams || groupTeamIds.some(teamId => !standingIds.has(teamId))) {
    throw new Error(`${context}小组积分榜球队不一致`);
  }

  const fixtures = requireArray(value, 'fixtures');
  if (fixtures.length !== 6) throw new Error(`${context}小组必须包含 6 场单循环比赛`);
  const appearances = new Map(groupTeamIds.map(teamId => [teamId, 0]));
  const pairs = new Set<string>();
  const rounds = new Set<number>();
  for (const fixtureValue of fixtures) {
    const fixture = validateCupFixtureVenue(fixtureValue, context, teamIds, competitionType);
    const homeTeamId = fixture.homeTeamId as string;
    const awayTeamId = fixture.awayTeamId as string;
    if (!appearances.has(homeTeamId) || !appearances.has(awayTeamId)) {
      throw new Error(`${context}小组对阵包含组外球队`);
    }
    appearances.set(homeTeamId, appearances.get(homeTeamId)! + 1);
    appearances.set(awayTeamId, appearances.get(awayTeamId)! + 1);
    pairs.add([homeTeamId, awayTeamId].sort().join(':'));
    rounds.add(fixture.round as number);
  }
  if ([...appearances.values()].some(count => count !== 3) || pairs.size !== 6) {
    throw new Error(`${context}小组不是合法单循环赛程`);
  }
  if (rounds.size !== 3 || [...rounds].some(round => round < 1 || round > 3)) {
    throw new Error(`${context}小组轮次无效`);
  }
  return groupTeamIds;
}

function validateKnockoutRounds(
  value: unknown,
  context: string,
  teamIds: Set<string>,
  competitionType: 'league_cup' | 'super_cup' | 'world_cup' | 'continental_cup' = 'world_cup',
): void {
  if (!Array.isArray(value)) throw new Error(`${context}淘汰赛结构无效`);
  for (const [roundIndex, round] of value.entries()) {
    if (!isRecord(round)) throw new Error(`${context}淘汰赛第 ${roundIndex + 1} 轮无效`);
    requireFiniteNumber(round, 'roundNumber', `${context}淘汰赛 `);
    requireString(round, 'roundName', `${context}淘汰赛 `);
    requireBoolean(round, 'completed', `${context}淘汰赛 `);
    const fixtures = requireArray(round, 'fixtures');
    fixtures.forEach(fixture => validateCupFixtureVenue(
      fixture,
      context,
      teamIds,
      competitionType,
    ));
  }
}

function validateLeagueCup(value: JsonRecord, teamIds: Set<string>): void {
  if (value.type !== 'league_cup') throw new Error('联赛杯类型无效');
  requireBoolean(value, 'completed', '联赛杯 ');
  requireFiniteNumber(value, 'currentRound', '联赛杯 ');
  validateKnockoutRounds(value.rounds, '联赛杯', teamIds, 'league_cup');
}

function validateSuperCup(value: JsonRecord, teamIds: Set<string>): void {
  requireBoolean(value, 'groupStageCompleted', '超级杯 ');
  requireBoolean(value, 'completed', '超级杯 ');
  requireBoolean(value, 'awayGoalRule', '超级杯 ');
  const groups = requireArray(value, 'groups');
  for (const [groupIndex, group] of groups.entries()) {
    if (!isRecord(group)) throw new Error(`超级杯第 ${groupIndex + 1} 小组无效`);
    const groupTeamIds = requireArray(group, 'teamIds');
    if (
      groupTeamIds.length !== 4
      || new Set(groupTeamIds).size !== 4
      || groupTeamIds.some(teamId => typeof teamId !== 'string' || !teamIds.has(teamId))
    ) {
      throw new Error(`超级杯第 ${groupIndex + 1} 小组球队无效`);
    }
    requireArray(group, 'standings');
    const fixtures = requireArray(group, 'fixtures');
    fixtures.forEach(fixture => validateCupFixtureVenue(
      fixture,
      `超级杯第 ${groupIndex + 1} 小组`,
      teamIds,
      'super_cup',
    ));
  }
  validateKnockoutRounds(value.knockoutRounds, '超级杯', teamIds, 'super_cup');
}

function validateWorldCup(value: JsonRecord, teamIds: Set<string>): void {
  const participantIds = requireArray(value, 'participantIds');
  if (
    participantIds.length !== 32
    || new Set(participantIds).size !== 32
    || participantIds.some(teamId => typeof teamId !== 'string' || !teamIds.has(teamId))
  ) {
    throw new Error('世界杯参赛球队结构无效');
  }
  const groups = requireArray(value, 'groups');
  if (groups.length !== 8) throw new Error('世界杯必须包含 8 个小组');
  const grouped = groups.flatMap((group, index) =>
    validateNeutralGroup(group, `世界杯第 ${index + 1} `, 4, teamIds, 'world_cup'),
  );
  if (new Set(grouped).size !== 32) throw new Error('世界杯球队分组存在重复');
  if (
    value.hostTeamId !== undefined
    && (typeof value.hostTeamId !== 'string' || !teamIds.has(value.hostTeamId))
  ) {
    throw new Error('世界杯东道主无效');
  }
  requireBoolean(value, 'groupStageCompleted', '世界杯 ');
  requireBoolean(value, 'completed', '世界杯 ');
  validateKnockoutRounds(value.knockoutRounds, '世界杯', teamIds);
}

function validateContinentalCup(
  value: JsonRecord,
  expectedType: 'mainland_cup' | 'southern_cup' | 'eastern_cup',
  teamIds: Set<string>,
): void {
  if (value.type !== expectedType) throw new Error(`洲际杯类型无效：${expectedType}`);
  const groups = requireArray(value, 'groups');
  if (groups.length < 1 || groups.length > 8) throw new Error(`${expectedType}小组数量无效`);
  const expectedTeams = groups.length * 4;
  const participantIds = requireArray(value, 'participantIds');
  const qualificationOrder = requireArray(value, 'qualificationOrder');
  if (
    participantIds.length !== expectedTeams
    || new Set(participantIds).size !== expectedTeams
    || participantIds.some(teamId => typeof teamId !== 'string' || !teamIds.has(teamId))
  ) {
    throw new Error(`${expectedType}参赛球队结构无效`);
  }
  if (
    qualificationOrder.length !== expectedTeams
    || new Set(qualificationOrder).size !== expectedTeams
    || qualificationOrder.some(teamId => !participantIds.includes(teamId))
  ) {
    throw new Error(`${expectedType}资格顺序无效`);
  }
  const grouped = groups.flatMap((group, index) =>
    validateNeutralGroup(
      group,
      `${expectedType}第 ${index + 1} `,
      4,
      teamIds,
      'continental_cup',
    ),
  );
  if (new Set(grouped).size !== expectedTeams || grouped.some(teamId => !participantIds.includes(teamId))) {
    throw new Error(`${expectedType}球队分组无效`);
  }
  requireBoolean(value, 'groupStageCompleted', `${expectedType} `);
  requireBoolean(value, 'completed', `${expectedType} `);
  requireFiniteNumber(value, 'currentRound', `${expectedType} `);
  validateKnockoutRounds(value.rounds, expectedType, teamIds);
}

function validateObserverSeasonTrajectories(
  values: unknown[],
  teamIds: Set<string>,
): void {
  if (values.length > 40) throw new Error('观察档案超过 40 个赛季上限');
  const seasons = new Set<number>();
  for (const [index, value] of values.entries()) {
    if (!isRecord(value)) throw new Error(`观察档案 ${index + 1} 无效`);
    const season = requireFiniteNumber(value, 'seasonNumber', `观察档案 ${index + 1} `);
    if (!Number.isInteger(season) || season < 1 || seasons.has(season)) {
      throw new Error(`观察档案 ${index + 1} 的赛季编号无效`);
    }
    seasons.add(season);
    const teamId = requireString(value, 'teamId', `观察档案 S${season} `);
    if (!teamIds.has(teamId)) throw new Error(`观察档案 S${season} 引用了无效球队`);
    const leagueLevel = requireFiniteNumber(value, 'leagueLevel', `观察档案 S${season} `);
    if (![1, 2, 3].includes(leagueLevel)) throw new Error(`观察档案 S${season} 的联赛级别无效`);
    const checkpoints = requireArray(value, 'checkpoints');
    if (checkpoints.length !== 4) throw new Error(`观察档案 S${season} 的赛季节点数量无效`);
    for (const checkpoint of checkpoints) {
      if (!isRecord(checkpoint) || !OBSERVER_PHASES.has(checkpoint.phase as string)) {
        throw new Error(`观察档案 S${season} 的赛季节点无效`);
      }
      for (const field of ['played', 'position', 'points', 'goalDifference']) {
        requireFiniteNumber(checkpoint, field, `观察档案 S${season} 节点 `);
      }
    }
    if (value.expectedPosition !== undefined) {
      const expected = requireFiniteNumber(value, 'expectedPosition', `观察档案 S${season} `);
      if (!Number.isInteger(expected) || expected < 1 || expected > 16) {
        throw new Error(`观察档案 S${season} 的赛前预期无效`);
      }
    }
    if (value.representativePlayerId !== undefined && typeof value.representativePlayerId !== 'string') {
      throw new Error(`观察档案 S${season} 的代表球员引用无效`);
    }
    if (value.judgment !== undefined) {
      if (!isRecord(value.judgment)) throw new Error(`观察档案 S${season} 的判断记录无效`);
      const total = requireFiniteNumber(value.judgment, 'total', `观察档案 S${season} 判断 `);
      const correct = requireFiniteNumber(value.judgment, 'correct', `观察档案 S${season} 判断 `);
      const currentStreak = requireFiniteNumber(value.judgment, 'currentStreak', `观察档案 S${season} 判断 `);
      const bestStreak = requireFiniteNumber(value.judgment, 'bestStreak', `观察档案 S${season} 判断 `);
      if (
        ![total, correct, currentStreak, bestStreak].every(Number.isInteger)
        || total < 1
        || correct < 0
        || correct > total
        || currentStreak < 0
        || currentStreak > correct
        || bestStreak < currentStreak
        || bestStreak > correct
      ) {
        throw new Error(`观察档案 S${season} 的判断计数无效`);
      }
    }
    if (value.theme !== undefined) {
      if (!isRecord(value.theme) || !OBSERVATION_THEME_TYPES.has(value.theme.type as string)) {
        throw new Error(`观察档案 S${season} 的观察主题无效`);
      }
      if (value.theme.playerId !== undefined && typeof value.theme.playerId !== 'string') {
        throw new Error(`观察档案 S${season} 的主题球员引用无效`);
      }
    }
    if (value.destinyDeviation !== undefined) {
      const deviation = value.destinyDeviation;
      if (!isRecord(deviation)) throw new Error(`观察档案 S${season} 的偏差比赛无效`);
      requireString(deviation, 'fixtureId', `观察档案 S${season} 偏差比赛 `);
      const homeTeamId = requireString(deviation, 'homeTeamId', `观察档案 S${season} 偏差比赛 `);
      const awayTeamId = requireString(deviation, 'awayTeamId', `观察档案 S${season} 偏差比赛 `);
      if (!teamIds.has(homeTeamId) || !teamIds.has(awayTeamId) || homeTeamId === awayTeamId) {
        throw new Error(`观察档案 S${season} 的偏差比赛球队无效`);
      }
      for (const field of ['homeGoals', 'awayGoals', 'score', 'actualProbability']) {
        requireFiniteNumber(deviation, field, `观察档案 S${season} 偏差比赛 `);
      }
      requireString(deviation, 'competitionName', `观察档案 S${season} 偏差比赛 `);
      requireString(deviation, 'roundLabel', `观察档案 S${season} 偏差比赛 `);
      if (!DESTINY_DEVIATION_TIERS.has(deviation.tier as string)) {
        throw new Error(`观察档案 S${season} 的偏差等级无效`);
      }
    }
  }
}

function validateCurrentWorld(world: JsonRecord): GameWorld {
  for (const key of REQUIRED_WORLD_RECORDS) requireRecord(world, key);
  for (const key of REQUIRED_WORLD_ARRAYS) requireArray(world, key);
  for (const retired of requireArray(world, 'retirementHistory')) {
    if (isRecord(retired) && retired.careerScore !== undefined) {
      const score = requireRecord(retired, 'careerScore');
      const minutes = requireFiniteNumber(score, 'minutes', '生涯评分');
      const total = requireFiniteNumber(score, 'weightedTotal', '生涯评分');
      requireBoolean(score, 'complete', '生涯评分');
      // Weighted by minutes against a per-minute score that can reach 120 from
      // score version 3; the bound is the ceiling, not the old 100 cap.
      if (minutes <= 0 || total < 0 || total > minutes * PLAYER_SCORE_CEILING) throw new Error('生涯评分汇总无效');
    }
    if (!isRecord(retired) || retired.careerSummary === undefined) continue;
    const summary = requireRecord(retired, 'careerSummary');
    if (summary.followed !== undefined) requireBoolean(summary, 'followed', '退役摘要');
    const totals = requireRecord(summary, 'totals');
    for (const [key, value] of Object.entries(totals)) {
      if (key === 'currentSeasonIncluded') requireBoolean(totals, key, '退役摘要');
      else if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('退役生涯汇总无效');
    }
    for (const award of requireArray(summary, 'awards')) {
      if (!isRecord(award) || award.playerId !== retired.uuid
        // Widened for best_forward / best_midfielder. This is additive: saves
        // written before the redesign only carry the original five types and
        // still validate, so SAVE_SCHEMA_VERSION does not need to move.
        || !['mvp', 'golden_boot', 'best_forward', 'best_midfielder', 'best_defender', 'best_goalkeeper', 'young_player'].includes(String(award.type))) {
        throw new Error('退役个人荣誉无效');
      }
      for (const key of ['playerId', 'playerName', 'teamId', 'teamName', 'statLabel']) requireString(award, key, '退役荣誉');
      const season = requireFiniteNumber(award, 'season', '退役荣誉');
      if (!Number.isInteger(season) || season < 1 || season > Number(retired.seasonRetired)) throw new Error('退役荣誉赛季无效');
    }
    for (const team of requireArray(summary, 'teams')) {
      if (!isRecord(team)) throw new Error('退役效力记录无效');
      requireString(team, 'teamId', '退役经历');
      requireString(team, 'teamName', '退役经历');
      if (requireArray(team, 'seasons').some(season => typeof season !== 'number' || !Number.isInteger(season)
        || season < 1 || season > Number(retired.seasonRetired))) throw new Error('退役效力赛季无效');
    }
  }
  const leagueCup = requireRecord(world, 'leagueCup');
  const superCup = requireRecord(world, 'superCup');
  const continentalCups = requireRecord(world, 'continentalCups');
  const worldCup = world.worldCup;
  if (worldCup !== null && !isRecord(worldCup)) throw new Error('存档字段 worldCup 无效');
  if (world.transferWindow !== null && !isRecord(world.transferWindow)) throw new Error('存档字段 transferWindow 无效');
  requireBoolean(world, 'godHandUsed', '存档世界 ');
  for (const key of ['seed', 'rngState', 'nextPlayerUuidCounter', 'nextCoachIdCounter', 'totalElapsedWindows']) {
    requireFiniteNumber(world, key, '存档世界 ');
  }

  const teamBases = requireRecord(world, 'teamBases');
  let teams;
  try {
    teams = parseCustomTeams(Object.values(teamBases));
  } catch (error) {
    throw new Error(`存档球队数据无效：${error instanceof Error ? error.message : '结构错误'}`);
  }
  const teamIds = new Set(teams.map(team => team.id));
  for (const [key, team] of Object.entries(teamBases)) {
    if (!isRecord(team) || team.id !== key) throw new Error(`存档球队键与 id 不一致：${key}`);
  }
  validateObserverSeasonTrajectories(
    requireArray(world, 'observerSeasonTrajectories'),
    teamIds,
  );
  if (world.worldCupEditions !== undefined) {
    if (!Array.isArray(world.worldCupEditions) || world.worldCupEditions.length > 50) {
      throw new Error('世界杯届次档案无效');
    }
    const editionSeasons = new Set<number>();
    for (const edition of world.worldCupEditions) {
      if (!isRecord(edition)) throw new Error('世界杯届次档案行无效');
      const editionSeason = requireFiniteNumber(edition, 'seasonNumber', '世界杯届次 ');
      const announcedSeason = requireFiniteNumber(edition, 'announcedSeasonNumber', '世界杯届次 ');
      const hostTeamId = requireString(edition, 'hostTeamId', '世界杯届次 ');
      if (
        !Number.isInteger(editionSeason)
        || editionSeason < 1
        || editionSeason % 4 !== 0
        || !Number.isInteger(announcedSeason)
        || announcedSeason < 1
        || announcedSeason > editionSeason
        || !teamIds.has(hostTeamId)
        || editionSeasons.has(editionSeason)
      ) {
        throw new Error(`世界杯第 ${editionSeason} 赛季届次档案无效`);
      }
      editionSeasons.add(editionSeason);
      for (const field of ['winnerId', 'runnerUpId']) {
        if (edition[field] !== undefined && (typeof edition[field] !== 'string' || !teamIds.has(edition[field] as string))) {
          throw new Error(`世界杯第 ${editionSeason} 赛季${field}无效`);
        }
      }
      if (edition.winnerId !== undefined && edition.winnerId === edition.runnerUpId) {
        throw new Error(`世界杯第 ${editionSeason} 赛季冠亚军无效`);
      }
      if (
        edition.hostResult !== undefined
        && !['冠军', '亚军', '四强', '八强', '16强', '小组赛'].includes(edition.hostResult as string)
      ) {
        throw new Error(`世界杯第 ${editionSeason} 赛季东道主成绩无效`);
      }
    }
  }
  validateLeagueCup(leagueCup, teamIds);
  validateSuperCup(superCup, teamIds);

  const teamStates = requireRecord(world, 'teamStates');
  const squads = requireRecord(world, 'squads');
  const playerStats = requireRecord(world, 'playerStats');
  const playerIds = new Set<string>();
  for (const teamId of teamIds) {
    const state = teamStates[teamId];
    if (!isRecord(state) || state.id !== teamId) throw new Error(`存档缺少有效球队状态：${teamId}`);
    requireFiniteNumber(state, 'leagueLevel', `球队 ${teamId} `);
    for (const key of ['morale', 'fatigue', 'momentum', 'squadHealth', 'coachPressure']) {
      requireFiniteNumber(state, key, `球队 ${teamId} `);
    }
    requireArray(state, 'recentForm');

    const squad = squads[teamId];
    if (!Array.isArray(squad) || squad.length === 0) throw new Error(`存档缺少有效球队阵容：${teamId}`);
    for (const [playerIndex, player] of squad.entries()) {
      if (!isRecord(player)) throw new Error(`球队 ${teamId} 的球员 ${playerIndex + 1} 无效`);
      const uuid = requireString(player, 'uuid', `球队 ${teamId} 球员 `);
      if (playerIds.has(uuid)) throw new Error(`存档存在重复球员 UUID：${uuid}`);
      playerIds.add(uuid);
      if (requireString(player, 'teamId', `球员 ${uuid} `) !== teamId) {
        throw new Error(`球员 ${uuid} 的球队归属不一致`);
      }
      requireString(player, 'name', `球员 ${uuid} `);
      const position = requireString(player, 'position', `球员 ${uuid} `);
      if (!['GK', 'DF', 'MF', 'FW'].includes(position)) throw new Error(`球员 ${uuid} 的位置无效`);
      for (const key of PLAYER_NUMBER_FIELDS) requireFiniteNumber(player, key, `球员 ${uuid} `);

      const stats = playerStats[uuid];
      if (!isRecord(stats)) throw new Error(`存档缺少球员统计：${uuid}`);
      if (stats.playerId !== uuid || typeof stats.teamId !== 'string' || !teamIds.has(stats.teamId)) {
        throw new Error(`球员 ${uuid} 的统计归属无效`);
      }
      for (const key of PLAYER_STAT_NUMBER_FIELDS) requireFiniteNumber(stats, key, `球员 ${uuid} 统计 `);
      validateOptionalNonNegativeNumbers(stats, `球员 ${uuid} 统计 `);
      validatePlayerScoreFields(stats, `球员 ${uuid} 统计 `);
    }
  }

  if (world.playerStatSegments !== undefined) {
    if (!isRecord(world.playerStatSegments)) throw new Error('存档字段 playerStatSegments 无效');
    for (const [segmentKey, segment] of Object.entries(world.playerStatSegments)) {
      if (!isRecord(segment)) throw new Error(`球员球队分段 ${segmentKey} 无效`);
      requireString(segment, 'playerId', `球员球队分段 ${segmentKey} `);
      const teamId = requireString(segment, 'teamId', `球员球队分段 ${segmentKey} `);
      if (!teamIds.has(teamId)) throw new Error(`球员球队分段 ${segmentKey} 引用了无效球队`);
      for (const key of PLAYER_STAT_NUMBER_FIELDS) requireFiniteNumber(segment, key, `球员球队分段 ${segmentKey} `);
      validateOptionalNonNegativeNumbers(segment, `球员球队分段 ${segmentKey} `);
      validatePlayerScoreFields(segment, `球员球队分段 ${segmentKey} `);
    }
  }

  const playerStatsHistory = requireRecord(world, 'playerStatsHistory');
  for (const [playerId, entries] of Object.entries(playerStatsHistory)) {
    if (!Array.isArray(entries)) throw new Error(`球员 ${playerId} 历史统计无效`);
    for (const [index, entry] of entries.entries()) {
      if (!isRecord(entry)) throw new Error(`球员 ${playerId} 历史统计第 ${index + 1} 行无效`);
      validateOptionalNonNegativeNumbers(entry, `球员 ${playerId} 历史统计第 ${index + 1} 行 `);
      validatePlayerScoreFields(entry, `球员 ${playerId} 历史统计第 ${index + 1} 行 `);
    }
  }

  const seasonState = requireRecord(world, 'seasonState');
  const seasonNumber = requireFiniteNumber(seasonState, 'seasonNumber', '存档赛季 ');
  const currentWindowIndex = requireFiniteNumber(seasonState, 'currentWindowIndex', '存档赛季 ');
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1 || !Number.isInteger(currentWindowIndex)) {
    throw new Error('存档赛季状态无效');
  }
  requireBoolean(seasonState, 'completed', '存档赛季 ');
  requireBoolean(seasonState, 'isWorldCupYear', '存档赛季 ');
  const calendar = requireArray(seasonState, 'calendar');
  if (calendar.length === 0 || currentWindowIndex < 0 || currentWindowIndex > calendar.length) {
    throw new Error('存档赛程索引无效');
  }
  calendar.forEach((entry, index) => validateCalendarWindow(entry, index, teamIds));

  if (isRecord(worldCup)) {
    validateWorldCup(worldCup, teamIds);
    const worldCupGroupWindows = calendar.filter(entry => isRecord(entry) && entry.type === 'world_cup_group');
    const worldCupKnockoutWindows = calendar.filter(entry => isRecord(entry) && entry.type === 'world_cup');
    if (worldCupGroupWindows.length !== 3 || worldCupKnockoutWindows.length !== 4) {
      throw new Error('世界杯赛程必须为 3 轮小组赛和 4 轮淘汰赛');
    }
    if (seasonNumber % 4 !== 0) throw new Error('世界杯状态出现在非世界杯赛季');
  }

  let hasContinentalCup = false;
  let expectedContinentalWindows = 0;
  for (const type of ['mainland_cup', 'southern_cup', 'eastern_cup'] as const) {
    const cup = continentalCups[type];
    if (cup === null) continue;
    if (!isRecord(cup)) throw new Error(`存档字段 ${type} 无效`);
    validateContinentalCup(cup, type, teamIds);
    hasContinentalCup = true;
    const groupCount = requireArray(cup, 'groups').length;
    const knockoutSize = 2 ** Math.floor(Math.log2(Math.max(2, groupCount * 2)));
    expectedContinentalWindows = Math.max(expectedContinentalWindows, 3 + Math.log2(knockoutSize));
  }
  const continentalWindows = calendar.filter(entry => isRecord(entry) && entry.type === 'continental_cup');
  if (hasContinentalCup) {
    if (seasonNumber < 5 || (seasonNumber - 5) % 6 !== 0) {
      throw new Error('洲际杯状态出现在非洲际杯赛季');
    }
    if (continentalWindows.length !== expectedContinentalWindows) {
      throw new Error(`洲际杯赛程窗口数量无效：需要 ${expectedContinentalWindows} 个`);
    }
  } else if (continentalWindows.length > 0) {
    throw new Error('非洲际杯赛季包含空洲际杯窗口');
  }

  // B2 — club doctrine is additive and optional. A save written before it
  // existed carries no record at all and the engine derives a deterministic
  // starting doctrine on read, so SAVE_SCHEMA_VERSION does not move for it.
  if (world.clubDoctrines !== undefined) {
    const doctrines = requireRecord(world, 'clubDoctrines');
    for (const [teamId, value] of Object.entries(doctrines)) {
      if (!teamIds.has(teamId)) throw new Error(`存档经营路线球队无效：${teamId}`);
      if (!isRecord(value)) throw new Error(`存档经营路线无效：${teamId}`);
      for (const axis of ['academy', 'spending', 'selling', 'patience'] as const) {
        const axisValue = requireFiniteNumber(value, axis, '经营路线 ');
        if (axisValue < 0 || axisValue > 1) throw new Error(`存档经营路线数值越界：${teamId}.${axis}`);
      }
    }
  }

  // B3 — academy state is additive and optional on the same terms. A save
  // written before it existed carries no record and every reader falls back to
  // the league-average level, so SAVE_SCHEMA_VERSION does not move for it.
  if (world.academyLevels !== undefined) {
    const academies = requireRecord(world, 'academyLevels');
    for (const [teamId, value] of Object.entries(academies)) {
      if (!teamIds.has(teamId)) throw new Error(`存档青训水平球队无效：${teamId}`);
      if (!isRecord(value)) throw new Error(`存档青训水平无效：${teamId}`);
      const level = requireFiniteNumber(value, 'level', '青训水平 ');
      if (level < 0 || level > 100) throw new Error(`存档青训水平越界：${teamId}.level`);
      const streak = requireFiniteNumber(value, 'investmentStreak', '青训水平 ');
      if (streak < 0) throw new Error(`存档青训投入连续季数越界：${teamId}.investmentStreak`);
      const lastInvested = requireFiniteNumber(value, 'lastInvested', '青训水平 ');
      if (lastInvested < 0) throw new Error(`存档青训投入额越界：${teamId}.lastInvested`);
    }
  }

  normalizeLegacyTeamPresentation(world);
  return backfillCoachRecords(repairLeagueHonors(world as unknown as GameWorld));
}

function parseCurrentSaveJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON 存档');
  }
}

function validateCurrentSaveValue(parsed: unknown): CurrentSaveEnvelope {
  if (!isRecord(parsed)) throw new Error('存档顶层结构无效');
  if (EDITION === 'contest' && (parsed.edition !== EDITION || parsed.presetId !== PRESET_ID)) {
    throw new Error('存档版别或预设不匹配');
  }
  if (EDITION === 'personal' && parsed.edition !== undefined && (parsed.edition !== EDITION || parsed.presetId !== PRESET_ID)) {
    throw new Error('存档版别或预设不匹配');
  }
  if (parsed.version !== SAVE_SCHEMA_VERSION) {
    throw new Error(`仅支持当前版本存档（需要 v${SAVE_SCHEMA_VERSION}）`);
  }

  const state = requireRecord(parsed, 'state');
  if (state.initialized !== true) throw new Error('存档未包含已初始化的游戏状态');
  requireArray(state, 'lastResults');
  requireArray(state, 'lastNews');
  requireArray(state, 'favoriteTeamIds');
  const favoritePlayerIds = state.favoritePlayerIds === undefined
    ? []
    : requireArray(state, 'favoritePlayerIds');
  if (
    favoritePlayerIds.length > FAVORITE_PLAYER_LIMIT
    || favoritePlayerIds.some(playerId => typeof playerId !== 'string' || playerId.length === 0)
    || new Set(favoritePlayerIds).size !== favoritePlayerIds.length
  ) {
    throw new Error('存档字段 favoritePlayerIds 无效');
  }
  if (state.favoriteTeamId !== null && typeof state.favoriteTeamId !== 'string') {
    throw new Error('存档字段 favoriteTeamId 无效');
  }
  if (
    state.observationThemePreference !== undefined
    && (
      typeof state.observationThemePreference !== 'string'
      || !OBSERVATION_THEME_PREFERENCES.has(state.observationThemePreference)
    )
  ) {
    throw new Error('存档字段 observationThemePreference 无效');
  }
  const narrativeMemory = state.narrativeMemory === undefined
    ? []
    : requireArray(state, 'narrativeMemory');
  if (
    narrativeMemory.length > NARRATIVE_MEMORY_LIMIT
    || narrativeMemory.some(entry => (
      !isRecord(entry)
      || typeof entry.arcKey !== 'string'
      || entry.arcKey.length === 0
      || typeof entry.fingerprint !== 'string'
      || entry.fingerprint.length === 0
      || typeof entry.lastChangedAt !== 'number'
      || !Number.isFinite(entry.lastChangedAt)
      || entry.lastChangedAt < 0
      || typeof entry.lastSelectedAt !== 'number'
      || !Number.isFinite(entry.lastSelectedAt)
      || entry.lastSelectedAt < 0
    ))
    || new Set(narrativeMemory.map(entry => (entry as JsonRecord).arcKey)).size !== narrativeMemory.length
  ) {
    throw new Error('存档字段 narrativeMemory 无效');
  }

  const world = validateCurrentWorld(requireRecord(state, 'world'));

  return {
    ...(parsed as JsonRecord),
    version: SAVE_SCHEMA_VERSION,
    state: {
      ...state,
      initialized: true,
      world,
      favoritePlayerIds,
      narrativeMemory,
    },
  };
}

export function parseCurrentSave(text: string): CurrentSaveEnvelope {
  return validateCurrentSaveValue(parseCurrentSaveJSON(text));
}

/**
 * 记录一次读取失败，并**保留**活动键。
 *
 * 旧实现先 `removeItem` 再把整份未压缩原文写进诊断键：十几 MB 的存档必然触发
 * 配额错误并被静默吞掉，而活动键此时已经没了——用户既拿不到副本，也没有恢复
 * 入口。现在无法读取的存档原样留在 localStorage，只有用户在欢迎页明确放弃时才删。
 */
function quarantineInvalidSave(payload: string, error: unknown): void {
  latestRecovery = {
    recoveredAt: new Date().toISOString(),
    reason: error instanceof Error ? error.message : '存档结构无效',
    payload,
  };
}

export const currentSaveStorage: StateStorage = {
  getItem: (name) => {
    syncCompressedStorageOwner(name);
    return readCurrentSave(name)?.raw ?? null;
  },
  setItem: (name, value) => compressedStorage.setItem(name, value),
  removeItem: (name) => compressedStorage.removeItem(name),
};

function readCurrentSave(name: string): { raw: string; envelope: CurrentSaveEnvelope } | null {
  const totalStart = nowMs();
  const raw = compressedStorage.getItem(name) as string | null;
  const storagePerformance = getLatestCompressedStorageReadPerformance();
  const base = {
    source: storagePerformance?.source ?? 'missing',
    storageReadMs: storagePerformance?.storageReadMs ?? 0,
    decompressionMs: storagePerformance?.decompressionMs ?? 0,
    compressedChars: storagePerformance?.compressedChars ?? 0,
    decompressedChars: storagePerformance?.decompressedChars ?? raw?.length ?? 0,
  } satisfies Pick<SaveLoadPerformance,
    'source' | 'storageReadMs' | 'decompressionMs' | 'compressedChars' | 'decompressedChars'>;

  if (raw === null) {
    latestSaveLoadPerformance = {
      ...base,
      parseMs: 0,
      validationMs: 0,
      totalMs: nowMs() - totalStart,
      recovered: false,
    };
    return null;
  }

  let parsed: unknown;
  const parseStart = nowMs();
  try {
    parsed = parseCurrentSaveJSON(raw);
  } catch (error) {
    latestSaveLoadPerformance = {
      ...base,
      parseMs: nowMs() - parseStart,
      validationMs: 0,
      totalMs: nowMs() - totalStart,
      recovered: true,
      failureReason: error instanceof Error ? error.message : String(error),
    };
    quarantineInvalidSave(raw, error);
    return null;
  }

  const parseMs = nowMs() - parseStart;
  const validationStart = nowMs();
  try {
    const envelope = validateCurrentSaveValue(parsed);
    latestSaveLoadPerformance = {
      ...base,
      parseMs,
      validationMs: nowMs() - validationStart,
      totalMs: nowMs() - totalStart,
      recovered: false,
    };
    return { raw, envelope };
  } catch (error) {
    latestSaveLoadPerformance = {
      ...base,
      parseMs,
      validationMs: nowMs() - validationStart,
      totalMs: nowMs() - totalStart,
      recovered: true,
      failureReason: error instanceof Error ? error.message : String(error),
    };
    quarantineInvalidSave(raw, error);
    return null;
  }
}

function hasSamePersistedState<T>(a: StorageValue<T> | null, b: StorageValue<T>): boolean {
  if (!a || a.version !== b.version) return false;
  if (!isRecord(a.state) || !isRecord(b.state)) return Object.is(a.state, b.state);
  const aState = a.state as JsonRecord;
  const bState = b.state as JsonRecord;
  const aKeys = Object.keys(aState);
  const bKeys = Object.keys(bState);
  return aKeys.length === bKeys.length
    && aKeys.every((key) => Object.prototype.hasOwnProperty.call(bState, key)
      && Object.is(aState[key], bState[key]));
}

/**
 * Zustand persistence boundary that queues the envelope as an object. This
 * lets the compression Worker perform JSON serialization as well as LZ work,
 * and skips writes triggered only by non-persisted UI state changes.
 */
export function createCurrentSavePersistStorage<T>(): PersistStorage<T> {
  let lastValue: StorageValue<T> | null = null;
  return {
    getItem: (name) => {
      // 水合即同步归属：这一页之后能写的，只有它读到的那一份。
      syncCompressedStorageOwner(name);
      const loaded = readCurrentSave(name);
      if (!loaded) return null;
      const envelope = loaded.envelope as unknown as StorageValue<T>;
      lastValue = envelope;
      latestEnvelope = envelope;
      return envelope;
    },
    setItem: (name, value) => {
      // 读不出来的存档还在等用户处置：Zustand 每次 set() 都会走到这里，
      // 一次写入就足以把唯一一份证据顶掉，所以一律拒绝，直到用户明确删除。
      if (latestRecovery) return;
      if (hasSamePersistedState(lastValue, value)) return;
      lastValue = value;
      const queued = EDITION === 'personal' ? value : { ...value, edition: EDITION, presetId: PRESET_ID };
      latestEnvelope = queued;
      queueCompressedJSONValue(name, queued);
    },
    removeItem: (name) => {
      lastValue = null;
      latestEnvelope = null;
      compressedStorage.removeItem(name);
    },
  };
}

/**
 * 这一页内存里最新的存档信封。写入被另一个标签页拒绝、或因配额失败时，
 * 磁盘上那份更旧，导出要走这里。
 */
export function getLatestSaveEnvelope(): unknown {
  return latestEnvelope;
}

/**
 * 旧版本写下的隔离副本。旧实现把整份原文塞进诊断键后删掉活动键，已经中招的
 * 用户只能靠这个键取回数据，所以它仍然要读。
 */
export function readLegacySaveRecoveryDiagnostic(): SaveRecoveryDiagnostic | null {
  try {
    const raw = localStorage.getItem(SAVE_DIAGNOSTIC_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const { recoveredAt, reason, payload } = parsed;
    if (typeof reason !== 'string' || typeof payload !== 'string') return null;
    return {
      recoveredAt: typeof recoveredAt === 'string' ? recoveredAt : '',
      reason,
      payload,
    };
  } catch {
    return null;
  }
}

/** 本次会话的隔离记录优先，否则回落到旧版本留下的诊断副本。 */
export function getSaveRecoveryDiagnostic(): SaveRecoveryDiagnostic | null {
  return latestRecovery ?? readLegacySaveRecoveryDiagnostic();
}

/**
 * 用户明确放弃：清掉被隔离的存档、旧诊断副本，以及任何在途写入。
 * 走 `compressedStorage.removeItem` 而不是裸 `localStorage.removeItem`，
 * 否则待写队列会在 `beforeunload` 时把刚删掉的存档重新写回来。
 */
export function discardQuarantinedSave(): void {
  latestRecovery = null;
  latestEnvelope = null;
  try {
    compressedStorage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // 存储不可用时内存状态已清空，下一次加载会重新尝试读取。
  }
  try {
    localStorage.removeItem(SAVE_DIAGNOSTIC_KEY);
  } catch {
    // 同上。
  }
}

export function getLatestSaveLoadPerformance(): SaveLoadPerformance | null {
  return latestSaveLoadPerformance;
}

export function __resetSaveRecoveryForTests(): void {
  latestRecovery = null;
  latestSaveLoadPerformance = null;
  latestEnvelope = null;
}

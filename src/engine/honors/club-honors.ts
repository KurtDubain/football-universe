import type { GameWorld } from '../season/season-manager';
import type { Trophy } from '../../types/team';
import type {
  Player,
  PlayerPosition,
  PlayerSeasonStats,
  PlayerSeasonStatsHistoryEntry,
} from '../../types/player';
import { computePlayerCareerTotals } from '../players/career-totals';
import { playerCareerAwards } from '../players/player-honors';
import { playerTeamStatKey } from '../players/stats';
import { RECENT_RETIREMENT_LIMIT } from '../players/retirement-archive';
import {
  PLAYER_STATS_HISTORY_SEASONS,
  TEAM_SEASON_RECORDS_PER_TEAM,
  TRANSFER_HISTORY_SEASONS,
} from '../season/storage-limits';

/**
 * 俱乐部荣誉的只读推导。
 *
 * 存档里没有任何「球员 × 俱乐部奖杯」的字段：球队奖杯只记在 `teamTrophies`
 * 上，球员只留下逐季数据（`playerStatsHistory`）、转会记录和退役档案。这里
 * 把三者对起来，回答两个问题——「这名球员随队拿过哪些奖杯」和「这支球队
 * 历史上有哪些名帅与功勋球员」。
 *
 * 全部函数只读 world、不写 world、不消耗随机数，也不新增任何存档字段。
 * 代价是精度受存档裁剪规则限制，见 {@link CLUB_HONOR_LIMITS}。
 */

/** 存档裁剪规则里与本页相关的上限，UI 的说明文案直接读这里，避免两处口径不一致。 */
export const CLUB_HONOR_LIMITS = {
  /** 逐季明细只保留最近这么多季（`storage-limits.ts`）。 */
  playerHistorySeasons: PLAYER_STATS_HISTORY_SEASONS,
  /** 转会记录只保留最近这么多季，更早的加盟季无法核对。 */
  transferSeasons: TRANSFER_HISTORY_SEASONS,
  /** 每支球队的赛季战绩只保留最近这么多条。 */
  teamRecordSeasons: TEAM_SEASON_RECORDS_PER_TEAM,
  /** 退役名单只保留最近这么多位，其余仅保留拿过个人奖或被关注的。 */
  recentRetirements: RECENT_RETIREMENT_LIMIT,
} as const;

type SeasonFactSource = 'history' | 'current' | 'archive';

interface PlayerClubSeasonFact {
  season: number;
  teamId: string;
  teamName: string;
  /** 逐季数据行；档案赛季没有。 */
  row?: PlayerSeasonStats | PlayerSeasonStatsHistoryEntry;
  source: SeasonFactSource;
}

/** 一名球员在一家俱乐部的效力汇总。 */
export interface PlayerClubStint {
  teamId: string;
  teamName: string;
  /** 效力赛季，升序。 */
  seasons: number[];
  appearances: number;
  goals: number;
  assists: number;
  minutes: number;
  /**
   * 逐季明细是否覆盖全部效力赛季。false 表示更早的赛季只剩退役档案里的
   * 赛季号，出场与进球无从统计。
   */
  statsComplete: boolean;
  /** 随队拿到的俱乐部奖杯，按赛季升序。 */
  trophies: Trophy[];
  /**
   * 这些赛季只有退役档案里的赛季号、无法逐季核实：转会记录被裁剪之后，
   * 「赛季末才加盟」这种情况已经排除不掉，奖杯归属只能算存档说法。
   */
  unverifiedSeasons: number[];
}

/** 一位教练在一家俱乐部的一段执教。 */
export interface ClubCoachTenure {
  coachId: string;
  coachName: string;
  rating: number | null;
  fromSeason: number;
  toSeason: number | null;
  seasons: number;
  fired: boolean;
  /** 这一段执教期间拿到的奖杯。 */
  trophies: Trophy[];
  /** 生涯奖杯总数。 */
  careerTrophies: number;
  isCurrent: boolean;
  retired: boolean;
}

/** 球队名人堂里的一名球员。 */
export interface ClubLegendPlayer {
  uuid: string;
  name: string;
  position: PlayerPosition;
  retired: boolean;
  peakRating: number;
  /** 在本队的效力赛季，升序。 */
  seasons: number[];
  appearances: number;
  goals: number;
  assists: number;
  /** 随队奖杯。 */
  trophies: Trophy[];
  unverifiedSeasons: number[];
  /** 本队逐季明细是否完整；false 时出场与进球只是可查到的部分。 */
  statsComplete: boolean;
  careerGoals: number;
  awardCount: number;
  /** 通过哪条记录认出他效力过本队。 */
  knownVia: 'active' | 'archive' | 'lastClub';
}

/** 现役球员索引，批量调用时复用，避免反复扫全联盟阵容。 */
export function buildPlayerIndex(world: Pick<GameWorld, 'squads'>): Map<string, Player> {
  const index = new Map<string, Player>();
  for (const squad of Object.values(world.squads ?? {})) {
    for (const player of squad) index.set(player.uuid, player);
  }
  return index;
}

function teamNameOf(world: Pick<GameWorld, 'teamBases'>, teamId: string, fallback?: string): string {
  return world.teamBases[teamId]?.name ?? fallback ?? teamId;
}

function currentClubStats(
  world: Pick<GameWorld, 'playerStats' | 'playerStatSegments'>,
  playerId: string,
  teamId: string,
): PlayerSeasonStats | undefined {
  const segment = world.playerStatSegments?.[playerTeamStatKey(playerId, teamId)];
  if (segment) return segment;
  const stats = world.playerStats?.[playerId];
  return stats && stats.teamId === teamId ? stats : undefined;
}

/**
 * 这名球员每个赛季效力于谁。
 *
 * 优先级：逐季明细 > 本季现役数据 > 退役档案。同一赛季只认第一条，
 * 所以档案里的转会季不会覆盖真实的逐季记录。
 */
function playerClubSeasonFacts(
  world: GameWorld,
  playerId: string,
  playerIndex?: Map<string, Player>,
): PlayerClubSeasonFact[] {
  const facts: PlayerClubSeasonFact[] = [];
  const seen = new Set<number>();
  const currentSeason = world.seasonState?.seasonNumber ?? 0;

  for (const row of world.playerStatsHistory?.[playerId] ?? []) {
    if (seen.has(row.season)) continue;
    seen.add(row.season);
    facts.push({
      season: row.season,
      teamId: row.teamId,
      teamName: teamNameOf(world, row.teamId, row.teamName),
      row,
      source: 'history',
    });
  }

  const live = playerIndex?.get(playerId)
    ?? Object.values(world.squads ?? {}).flat().find(player => player.uuid === playerId);
  if (live && !seen.has(currentSeason)) {
    const row = currentClubStats(world, playerId, live.teamId);
    if (row) {
      seen.add(currentSeason);
      facts.push({
        season: currentSeason,
        teamId: live.teamId,
        teamName: teamNameOf(world, live.teamId),
        row,
        source: 'current',
      });
    }
  }

  // 赛季末才加盟的球队不算「该季效力」：转会窗口在赛季归档之后才处理，
  // 那座奖杯是球员到来之前拿的。逐季明细已经覆盖的赛季不受影响。
  const arrivals = new Set(
    (world.transferHistory ?? [])
      .filter(transfer => transfer.playerId === playerId)
      .map(transfer => `${transfer.season}:${transfer.toTeamId}`),
  );
  const retired = (world.retirementHistory ?? []).find(player => player.uuid === playerId);
  // 退役季就在最后效力球队度过：退役流程跑在转会窗口之前，所以这一季他确实在队。
  // 没有 careerSummary 的旧档只剩这一条线索，缺了它整段履历会凭空消失。
  if (retired && !seen.has(retired.seasonRetired)) {
    seen.add(retired.seasonRetired);
    facts.push({
      season: retired.seasonRetired,
      teamId: retired.teamId,
      teamName: teamNameOf(world, retired.teamId, retired.teamName),
      source: 'archive',
    });
  }
  for (const team of retired?.careerSummary?.teams ?? []) {
    for (const season of team.seasons) {
      if (seen.has(season)) continue;
      if (arrivals.has(`${season}:${team.teamId}`)) continue;
      seen.add(season);
      facts.push({
        season,
        teamId: team.teamId,
        teamName: teamNameOf(world, team.teamId, team.teamName),
        source: 'archive',
      });
    }
  }

  return facts.sort((a, b) => a.season - b.season);
}

/** 这名球员效力过的每家俱乐部，以及随队拿到的奖杯。 */
export function playerClubStints(
  world: GameWorld,
  playerId: string,
  options: { playerIndex?: Map<string, Player> } = {},
): PlayerClubStint[] {
  const groups = new Map<string, PlayerClubStint & { missingStats: number }>();

  for (const fact of playerClubSeasonFacts(world, playerId, options.playerIndex)) {
    const group = groups.get(fact.teamId) ?? {
      teamId: fact.teamId,
      teamName: fact.teamName,
      seasons: [],
      appearances: 0,
      goals: 0,
      assists: 0,
      minutes: 0,
      statsComplete: true,
      trophies: [],
      unverifiedSeasons: [],
      missingStats: 0,
    };
    group.seasons.push(fact.season);
    if (fact.row) {
      group.appearances += fact.row.appearances;
      group.goals += fact.row.goals;
      group.assists += fact.row.assists;
      group.minutes += fact.row.minutesPlayed ?? fact.row.appearances * 90;
    } else {
      group.missingStats += 1;
    }
    // 本季奖杯要到赛季末才归档，此刻还不存在。
    if (fact.source !== 'current') {
      const won = (world.teamTrophies[fact.teamId] ?? [])
        .filter(trophy => trophy.seasonNumber === fact.season);
      group.trophies.push(...won);
      if (fact.source === 'archive' && won.length > 0) group.unverifiedSeasons.push(fact.season);
    }
    groups.set(fact.teamId, group);
  }

  return [...groups.values()]
    .map(({ missingStats, ...stint }) => ({ ...stint, statsComplete: missingStats === 0 }))
    .map(stint => ({ ...stint, trophies: [...stint.trophies].sort((a, b) => a.seasonNumber - b.seasonNumber) }))
    .sort((a, b) => (b.seasons.at(-1) ?? 0) - (a.seasons.at(-1) ?? 0));
}

/** 执教过这支球队的每一段履历，奖杯多的排前面。 */
export function clubCoachTenures(
  world: GameWorld,
  teamId: string,
): ClubCoachTenure[] {
  const currentSeason = world.seasonState?.seasonNumber ?? 0;
  const tenures: ClubCoachTenure[] = [];

  for (const [coachId, career] of Object.entries(world.coachCareers ?? {})) {
    for (const entry of career) {
      if (entry.teamId !== teamId) continue;
      const base = world.coachBases[coachId];
      const toSeason = entry.toSeason;
      tenures.push({
        coachId,
        coachName: base?.name ?? coachId,
        rating: base?.rating ?? null,
        fromSeason: entry.fromSeason,
        toSeason,
        seasons: Math.max(1, (toSeason ?? currentSeason) - entry.fromSeason + 1),
        fired: entry.fired,
        trophies: [...entry.trophies].sort((a, b) => a.seasonNumber - b.seasonNumber),
        careerTrophies: world.coachTrophies[coachId]?.length ?? 0,
        isCurrent: toSeason === null,
        retired: world.coachStates[coachId]?.retired === true,
      });
    }
  }

  return tenures.sort((a, b) =>
    b.trophies.length - a.trophies.length
    || b.seasons - a.seasons
    || (b.rating ?? 0) - (a.rating ?? 0)
    || b.fromSeason - a.fromSeason);
}

/**
 * 效力过这支球队的球员名单。
 *
 * 来源有三：逐季明细里出现过本队的人（现役或已退役）、本队现役阵容、
 * 退役档案里记载效力过本队的人。名单按随队奖杯排序。
 */
export function clubLegendPlayers(
  world: GameWorld,
  teamId: string,
): ClubLegendPlayer[] {
  const playerIndex = buildPlayerIndex(world);
  const retiredById = new Map((world.retirementHistory ?? []).map(player => [player.uuid, player]));
  const candidates = new Set<string>();

  for (const [playerId, rows] of Object.entries(world.playerStatsHistory ?? {})) {
    if (rows.some(row => row.teamId === teamId)) candidates.add(playerId);
  }
  for (const player of world.squads[teamId] ?? []) candidates.add(player.uuid);
  for (const retired of retiredById.values()) {
    if (retired.teamId === teamId) candidates.add(retired.uuid);
    else if (retired.careerSummary?.teams.some(team => team.teamId === teamId)) candidates.add(retired.uuid);
  }

  const legends: ClubLegendPlayer[] = [];
  for (const uuid of candidates) {
    const live = playerIndex.get(uuid);
    const retired = retiredById.get(uuid);
    if (!live && !retired) continue;
    const stint = playerClubStints(world, uuid, { playerIndex }).find(item => item.teamId === teamId);
    if (!stint) continue;
    legends.push({
      uuid,
      name: live?.name ?? retired!.name,
      position: live?.position ?? retired!.position,
      retired: !live,
      peakRating: live?.peakRating ?? retired!.peakRating,
      seasons: stint.seasons,
      appearances: stint.appearances,
      goals: stint.goals,
      assists: stint.assists,
      trophies: stint.trophies,
      unverifiedSeasons: stint.unverifiedSeasons,
      statsComplete: stint.statsComplete,
      careerGoals: computePlayerCareerTotals(world, uuid).goals,
      awardCount: playerCareerAwards(world, uuid).length,
      knownVia: live
        ? 'active'
        : retired?.careerSummary?.teams.some(team => team.teamId === teamId) ? 'archive' : 'lastClub',
    });
  }

  return legends.sort((a, b) =>
    b.trophies.length - a.trophies.length
    || b.goals - a.goals
    || b.appearances - a.appearances
    || b.seasons.length - a.seasons.length
    || b.peakRating - a.peakRating
    || a.name.localeCompare(b.name));
}

import type { GameWorld } from '../season/season-manager';
import type { Trophy } from '../../types/team';
import type { PlayerAward, PlayerAwardType } from '../../types/award';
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

/**
 * 名人堂的入选规则。UI 的说明文案直接读这里，避免两处口径不一致。
 *
 * 贡献分只累计**已结束**的赛季：本季数据没有冻结的赛季评分，把它算进来
 * 只会让榜单随每一轮跳动。
 */
export const CLUB_MERIT_RULES = {
  /** 每支球队的功勋球员席位。 */
  playerSeats: 8,
  /** 每支球队的功勋教练席位。 */
  coachSeats: 3,
  /** 在本队至少效力这么多季才进候选，一两季的过客不占席位。 */
  minPlayerSeasons: 3,
  /** 逐季明细完整时，本队出场至少这么多场。 */
  minPlayerAppearances: 60,
  /** 奖杯只加小分：每座约等于一名主力小半个赛季的贡献量。 */
  trophyBonus: 600,
  /** 本队期间的个人奖项加成，按奖项分量。 */
  awardBonus: {
    mvp: 1500,
    golden_boot: 1000,
    best_forward: 800,
    best_midfielder: 800,
    best_defender: 800,
    best_goalkeeper: 800,
    young_player: 300,
  } as Record<PlayerAwardType, number>,
  /** 教练：每执教一季的基础分。 */
  coachSeasonScore: 100,
  /** 教练：任内每座奖杯。 */
  coachTrophyBonus: 120,
  /** 教练：任内每次带队升级。 */
  coachPromotionBonus: 200,
  /** 教练：任内每次非夺冠季的前三。 */
  coachTopFinishBonus: 60,
  /** 教练至少执教这么多季，或任内拿过奖，才进候选。 */
  minCoachSeasons: 2,
  /** 王朝核心：本队至少这么多冠。 */
  dynastyTrophies: 3,
  /** 一队一城：本队至少这么多季。 */
  oneClubSeasons: 10,
  /** 队史出场王的最低出场门槛。 */
  appearanceKingMin: 100,
  /** 队史射手王的最低进球门槛。 */
  goalKingMin: 30,
  /** 每人最多挂几个称号，超过就只留分量重的。 */
  maxTitlesEach: 2,
} as const;

export type ClubMeritTitleKind =
  | 'all_time_best'
  | 'uncrowned_core'
  | 'dynasty_core'
  | 'one_club'
  | 'appearance_king'
  | 'goal_king'
  | 'merit_coach'
  | 'title_coach'
  | 'promoter';

/** 称号的中文名。放在推导层，页面与发布验证脚本读同一份。 */
export const CLUB_MERIT_TITLE_LABELS: Record<ClubMeritTitleKind, string> = {
  all_time_best: '队史第一人',
  uncrowned_core: '无冕核心',
  dynasty_core: '王朝核心',
  one_club: '一队一城',
  appearance_king: '队史出场王',
  goal_king: '队史射手王',
  merit_coach: '功勋教头',
  title_coach: '冠军教头',
  promoter: '带队升班',
};

/** 球队名人堂里的一名功勋球员。 */
export interface ClubMeritPlayer {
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
  /** 随队奖杯数。 */
  trophyCount: number;
  /** 本队期间的个人奖项数。 */
  awardCount: number;
  /** 本队贡献分。 */
  merit: number;
  /** 按出场加权的本队赛季评分均分；没有可评分的赛季时为 null。 */
  clubRating: number | null;
  /** 本队逐季明细是否完整；false 时出场与进球只是可查到的部分。 */
  statsComplete: boolean;
  titles: ClubMeritTitleKind[];
}

/** 球队名人堂里的一位功勋教练。 */
export interface ClubMeritCoach {
  coachId: string;
  coachName: string;
  rating: number | null;
  fromSeason: number;
  toSeason: number | null;
  /** 在本队的执教季数，多段执教合并计数。 */
  seasons: number;
  fired: boolean;
  isCurrent: boolean;
  retired: boolean;
  trophyCount: number;
  /** 任内带队升级次数。 */
  promotions: number;
  /** 任内最佳联赛名次；没有赛季记录时为 null。 */
  bestPosition: number | null;
  merit: number;
  titles: ClubMeritTitleKind[];
}

/**
 * 本队已结束赛季的贡献量。
 *
 * 权重读**出场**而不是分钟：`seasonScore` 的置信度因子本身就按出场读样本量，
 * 再乘分钟会把「前锋 60 分钟被换下、门将踢满 90」重新变成位置税——这正是
 * 评分表 v6 去掉的东西，贡献分不该把它请回来。
 */
function clubContribution(
  world: GameWorld,
  playerId: string,
  teamId: string,
): { weighted: number; appearances: number } {
  let weighted = 0;
  let appearances = 0;
  for (const row of world.playerStatsHistory?.[playerId] ?? []) {
    if (row.teamId !== teamId) continue;
    if (row.seasonScore === undefined || !Number.isFinite(row.seasonScore)) continue;
    if (row.appearances <= 0) continue;
    weighted += row.seasonScore * row.appearances;
    appearances += row.appearances;
  }
  return { weighted, appearances };
}

/**
 * 这支球队的功勋球员，名额 {@link CLUB_MERIT_RULES.playerSeats} 位。
 *
 * 排序看本队贡献分：每季赛季评分 × 出场累计，加上随队奖杯与本队期间个人
 * 奖项的小加成。所以无冠球队的核心同样能进，王朝球队也不会被冠军成员塞满。
 */
export function clubMeritPlayers(world: GameWorld, teamId: string): ClubMeritPlayer[] {
  const rules = CLUB_MERIT_RULES;
  const legends = clubLegendPlayers(world, teamId);
  const awardsCache = new Map<string, PlayerAward[]>();
  const awardsOf = (uuid: string): PlayerAward[] => {
    let list = awardsCache.get(uuid);
    if (!list) {
      list = playerCareerAwards(world, uuid);
      awardsCache.set(uuid, list);
    }
    return list;
  };

  const inducted: ClubMeritPlayer[] = [];
  for (const legend of legends) {
    if (legend.seasons.length < rules.minPlayerSeasons) continue;
    // 逐季明细被裁掉的人查不到出场，只按赛季数放行，贡献分照实算（可能为 0）。
    if (legend.statsComplete && legend.appearances < rules.minPlayerAppearances) continue;

    const { weighted, appearances } = clubContribution(world, legend.uuid, teamId);
    const clubAwards = awardsOf(legend.uuid).filter(award => award.teamId === teamId);
    const awardBonus = clubAwards.reduce((sum, award) => sum + rules.awardBonus[award.type], 0);
    inducted.push({
      uuid: legend.uuid,
      name: legend.name,
      position: legend.position,
      retired: legend.retired,
      peakRating: legend.peakRating,
      seasons: legend.seasons,
      appearances: legend.appearances,
      goals: legend.goals,
      assists: legend.assists,
      trophyCount: legend.trophies.length,
      awardCount: clubAwards.length,
      merit: weighted
        + legend.trophies.length * rules.trophyBonus
        + awardBonus,
      clubRating: appearances > 0 ? weighted / appearances : null,
      statsComplete: legend.statsComplete,
      titles: [],
    });
  }

  inducted.sort((a, b) =>
    b.merit - a.merit
    || b.trophyCount - a.trophyCount
    || b.appearances - a.appearances
    || b.peakRating - a.peakRating
    || a.name.localeCompare(b.name));
  const seats = inducted.slice(0, rules.playerSeats);
  assignPlayerTitles(seats, legends, (world.teamTrophies[teamId] ?? []).length > 0);
  return seats;
}

/** 每种称号只给一人，每人最多 {@link CLUB_MERIT_RULES.maxTitlesEach} 个，按分量从重到轻。 */
function assignPlayerTitles(
  seats: ClubMeritPlayer[],
  pool: ClubLegendPlayer[],
  clubHasTrophies: boolean,
): void {
  const rules = CLUB_MERIT_RULES;
  const titles = new Map<string, ClubMeritTitleKind[]>();
  const room = (uuid: string) => (titles.get(uuid)?.length ?? 0) < rules.maxTitlesEach;
  const award = (uuid: string, kind: ClubMeritTitleKind) => {
    const list = titles.get(uuid) ?? [];
    if (list.length >= rules.maxTitlesEach || list.includes(kind)) return;
    list.push(kind);
    titles.set(uuid, list);
  };
  const seatOf = (uuid: string) => seats.find(player => player.uuid === uuid);

  // 榜首一个称号，按球队底色换名字：无冠球队叫「无冕核心」，榜首自己就是王朝
  // 的一部分时叫「王朝核心」，其余叫「队史第一人」。三个称号只留一个，避免
  // 「第一人」和「王朝核心」并排挂在同一个人身上。
  const top = seats[0];
  if (top) {
    const kind: ClubMeritTitleKind = !clubHasTrophies
      ? 'uncrowned_core'
      : top.trophyCount >= rules.dynastyTrophies ? 'dynasty_core' : 'all_time_best';
    award(top.uuid, kind);
  }
  // 出场王 / 射手王按整个候选池算，头衔只在他已入选时挂出来——否则「队史」就是假的。
  // 这两个排在「一队一城」前面：它们是硬指标，不会被忠诚奖挤掉。
  const goalKing = [...pool].sort((a, b) => b.goals - a.goals || b.appearances - a.appearances)[0];
  if (goalKing && goalKing.goals >= rules.goalKingMin) {
    const seat = seatOf(goalKing.uuid);
    if (seat) award(seat.uuid, 'goal_king');
  }
  const appearanceKing = [...pool].sort((a, b) => b.appearances - a.appearances || b.goals - a.goals)[0];
  if (appearanceKing && appearanceKing.appearances >= rules.appearanceKingMin) {
    const seat = seatOf(appearanceKing.uuid);
    if (seat) award(seat.uuid, 'appearance_king');
  }
  // 一队一城：效力满十季里贡献最高的那位。
  const oneClub = seats.find(player => player.seasons.length >= rules.oneClubSeasons && room(player.uuid));
  if (oneClub) award(oneClub.uuid, 'one_club');

  for (const player of seats) player.titles = titles.get(player.uuid) ?? [];
}

interface MergedTenure {
  coachId: string;
  coachName: string;
  rating: number | null;
  fromSeason: number;
  toSeason: number | null;
  seasons: number;
  fired: boolean;
  isCurrent: boolean;
  retired: boolean;
  trophies: Trophy[];
  spells: { from: number; to: number }[];
}

/**
 * 这支球队的功勋教练，名额 {@link CLUB_MERIT_RULES.coachSeats} 位。
 *
 * 同一教练在本队的多段执教合并成一行。排序看执教季数，奖杯、升级与前三
 * 只做加成，所以把一支中游球队带成常年前三的教练同样排得进来。
 */
export function clubMeritCoaches(world: GameWorld, teamId: string): ClubMeritCoach[] {
  const rules = CLUB_MERIT_RULES;
  const currentSeason = world.seasonState?.seasonNumber ?? 0;
  const records = world.teamSeasonRecords?.[teamId] ?? [];
  const leagueTitleSeasons = new Set(
    (world.teamTrophies[teamId] ?? [])
      .filter(trophy => trophy.type === 'league1' || trophy.type === 'league2' || trophy.type === 'league3')
      .map(trophy => trophy.seasonNumber),
  );

  const merged = new Map<string, MergedTenure>();
  for (const tenure of clubCoachTenures(world, teamId)) {
    const to = tenure.toSeason ?? currentSeason;
    const existing = merged.get(tenure.coachId);
    if (!existing) {
      merged.set(tenure.coachId, {
        coachId: tenure.coachId,
        coachName: tenure.coachName,
        rating: tenure.rating,
        fromSeason: tenure.fromSeason,
        toSeason: tenure.toSeason,
        seasons: tenure.seasons,
        fired: tenure.fired,
        isCurrent: tenure.isCurrent,
        retired: tenure.retired,
        trophies: [...tenure.trophies],
        spells: [{ from: tenure.fromSeason, to }],
      });
      continue;
    }
    existing.fromSeason = Math.min(existing.fromSeason, tenure.fromSeason);
    existing.toSeason = existing.isCurrent || tenure.isCurrent
      ? null
      : Math.max(existing.toSeason ?? tenure.toSeason ?? to, tenure.toSeason ?? to);
    existing.seasons += tenure.seasons;
    existing.fired = existing.fired || tenure.fired;
    existing.isCurrent = existing.isCurrent || tenure.isCurrent;
    existing.trophies.push(...tenure.trophies);
    existing.spells.push({ from: tenure.fromSeason, to });
  }

  const candidates: ClubMeritCoach[] = [];
  for (const tenure of merged.values()) {
    if (tenure.seasons < rules.minCoachSeasons && tenure.trophies.length === 0) continue;

    let promotions = 0;
    let topFinishes = 0;
    let bestPosition: number | null = null;
    for (const record of records) {
      if (record.coachId !== tenure.coachId) continue;
      if (!tenure.spells.some(spell => record.seasonNumber >= spell.from && record.seasonNumber <= spell.to)) continue;
      if (record.promoted) promotions += 1;
      if (bestPosition === null || record.leaguePosition < bestPosition) bestPosition = record.leaguePosition;
      // 夺冠季的名次分归奖杯，不重复给。
      if (record.leaguePosition <= 3 && !leagueTitleSeasons.has(record.seasonNumber)) topFinishes += 1;
    }

    candidates.push({
      coachId: tenure.coachId,
      coachName: tenure.coachName,
      rating: tenure.rating,
      fromSeason: tenure.fromSeason,
      toSeason: tenure.toSeason,
      seasons: tenure.seasons,
      fired: tenure.fired,
      isCurrent: tenure.isCurrent,
      retired: tenure.retired,
      trophyCount: tenure.trophies.length,
      promotions,
      bestPosition,
      merit: tenure.seasons * rules.coachSeasonScore
        + tenure.trophies.length * rules.coachTrophyBonus
        + promotions * rules.coachPromotionBonus
        + topFinishes * rules.coachTopFinishBonus,
      titles: [],
    });
  }

  candidates.sort((a, b) =>
    b.merit - a.merit
    || b.trophyCount - a.trophyCount
    || b.seasons - a.seasons
    || b.fromSeason - a.fromSeason);
  const seats = candidates.slice(0, rules.coachSeats);
  assignCoachTitles(seats);
  return seats;
}

/** 教练称号：功勋教头给榜首，冠军教头与带队升班各给一人，每人最多两个。 */
function assignCoachTitles(seats: ClubMeritCoach[]): void {
  const rules = CLUB_MERIT_RULES;
  const titles = new Map<string, ClubMeritTitleKind[]>();
  const room = (coachId: string) => (titles.get(coachId)?.length ?? 0) < rules.maxTitlesEach;
  const award = (coachId: string, kind: ClubMeritTitleKind) => {
    const list = titles.get(coachId) ?? [];
    if (list.length >= rules.maxTitlesEach || list.includes(kind)) return;
    list.push(kind);
    titles.set(coachId, list);
  };

  if (seats[0]) award(seats[0].coachId, 'merit_coach');
  const titleCoach = seats.find(coach => coach.trophyCount > 0 && room(coach.coachId));
  if (titleCoach) award(titleCoach.coachId, 'title_coach');
  const promoter = seats.find(coach => coach.promotions > 0 && room(coach.coachId));
  if (promoter) award(promoter.coachId, 'promoter');

  for (const coach of seats) coach.titles = titles.get(coach.coachId) ?? [];
}

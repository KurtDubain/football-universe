import { describe, expect, it } from 'vitest';
import { initializeGameWorld, type GameWorld } from '../season/season-manager';
import { emptyPlayerStat } from '../players/stats';
import type { PlayerCareerTotals } from '../players/career-totals';
import type { PlayerPosition, PlayerSeasonStatsHistoryEntry } from '../../types/player';
import type { CoachBase, CoachState } from '../../types/coach';
import type { SeasonRecord } from '../../types/team';
import {
  CLUB_MERIT_RULES,
  clubCoachTenures,
  clubLegendPlayers,
  clubMeritCoaches,
  clubMeritPlayers,
  playerClubStints,
} from './club-honors';

function historyRow(
  season: number,
  teamId: string,
  overrides: Partial<PlayerSeasonStatsHistoryEntry> = {},
): PlayerSeasonStatsHistoryEntry {
  return {
    season,
    teamId,
    position: 'FW',
    goals: 0,
    assists: 0,
    appearances: 10,
    yellowCards: 0,
    redCards: 0,
    teamGoalsConceded: 20,
    teamMatches: 30,
    ...overrides,
  };
}

const careerTotals: PlayerCareerTotals = {
  seasons: 4,
  appearances: 100,
  starts: 90,
  substituteAppearances: 10,
  minutesPlayed: 8000,
  goals: 40,
  assists: 10,
  yellowCards: 5,
  redCards: 0,
  cleanSheets: 0,
  saves: 0,
  keyBlocks: 0,
  bigChances: 40,
  keyPasses: 10,
  routineSaves: 0,
  shotsOnTargetFaced: 0,
  cleanSheetMinutes: 0,
  goalsConcededWhileOnPitch: 0,
  interceptions: 0,
  clearances: 0,
  currentSeasonIncluded: false,
};

function coachBase(id: string, name: string, rating: number): CoachBase {
  return {
    id,
    name,
    rating,
    style: 'balanced',
    attackBuff: 0,
    defenseBuff: 0,
    moraleBuff: 0,
    leagueBuff: 0,
    cupBuff: 0,
    pressureResistance: 50,
    riskBias: 0,
    stabilityBuff: 0,
    age: 45,
  };
}

function coachState(id: string, currentTeamId: string | null, retired = false): CoachState {
  return { id, currentTeamId, isUnemployed: currentTeamId === null, unemployedSince: null, retired };
}

describe('playerClubStints', () => {
  it('把逐季明细按俱乐部聚合，并把球队奖杯算作随队荣誉', () => {
    const world = initializeGameWorld(20260713);
    const [clubA, clubB] = Object.keys(world.teamBases);
    const player = world.squads[clubA][0];
    world.seasonState.seasonNumber = 4;
    world.playerStatSegments = {};
    world.playerStats[player.uuid] = {
      ...emptyPlayerStat(player.uuid, clubA),
      appearances: 6,
      goals: 2,
      assists: 1,
      minutesPlayed: 500,
    };
    world.playerStatsHistory[player.uuid] = [
      historyRow(1, clubA, { goals: 5, assists: 2, appearances: 20, minutesPlayed: 1800 }),
      historyRow(2, clubA, { goals: 7, assists: 1, appearances: 25, minutesPlayed: 2200 }),
      historyRow(3, clubB, { goals: 3, assists: 0, appearances: 18, minutesPlayed: 1500 }),
    ];
    world.teamTrophies[clubA] = [
      { type: 'league1', seasonNumber: 1 },
      { type: 'league_cup', seasonNumber: 2 },
    ];
    world.teamTrophies[clubB] = [{ type: 'super_cup', seasonNumber: 3 }];

    const stints = playerClubStints(world, player.uuid);

    expect(stints.map(stint => stint.teamId)).toEqual([clubA, clubB]);
    expect(stints[0].seasons).toEqual([1, 2, 4]);
    expect(stints[0].appearances).toBe(51);
    expect(stints[0].goals).toBe(14);
    expect(stints[0].assists).toBe(4);
    expect(stints[0].minutes).toBe(4500);
    expect(stints[0].statsComplete).toBe(true);
    expect(stints[0].trophies).toEqual([
      { type: 'league1', seasonNumber: 1 },
      { type: 'league_cup', seasonNumber: 2 },
    ]);
    expect(stints[0].unverifiedSeasons).toEqual([]);
    expect(stints[1].seasons).toEqual([3]);
    expect(stints[1].trophies).toEqual([{ type: 'super_cup', seasonNumber: 3 }]);
  });

  it('赛季末才加盟的球队不算该季效力，档案里的转会季会被剔除', () => {
    const world = initializeGameWorld(20260713);
    const [clubA, clubB] = Object.keys(world.teamBases);
    const uuid = 'retired-arrival';
    world.retirementHistory = [{
      uuid,
      name: '老将',
      teamId: clubB,
      teamName: world.teamBases[clubB].name,
      position: 'MF',
      peakRating: 82,
      age: 36,
      seasonRetired: 4,
      careerGoals: 40,
      careerSummary: {
        awards: [],
        totals: careerTotals,
        teams: [
          { teamId: clubA, teamName: world.teamBases[clubA].name, seasons: [1, 2] },
          { teamId: clubB, teamName: world.teamBases[clubB].name, seasons: [3, 4] },
        ],
      },
    }];
    // S3 赛季末从 A 转到 B：S3 的奖杯是加盟之前拿的，不能算到他头上。
    world.transferHistory = [{
      season: 3,
      windowIndex: 40,
      playerId: uuid,
      playerName: '老将',
      playerNumber: 8,
      position: 'MF',
      fromTeamId: clubA,
      fromTeamName: world.teamBases[clubA].name,
      toTeamId: clubB,
      toTeamName: world.teamBases[clubB].name,
      type: 'transfer',
      reason: '强援加盟',
    }];

    const stints = playerClubStints(world, uuid);

    expect(stints.find(stint => stint.teamId === clubA)?.seasons).toEqual([1, 2]);
    expect(stints.find(stint => stint.teamId === clubB)?.seasons).toEqual([4]);
  });

  it('逐季明细覆盖的赛季优先于退役档案，档案无法推翻已核实的归属', () => {
    const world = initializeGameWorld(20260713);
    const [clubA, clubB] = Object.keys(world.teamBases);
    const uuid = 'retired-conflict';
    world.playerStatsHistory[uuid] = [historyRow(3, clubA, { goals: 4 })];
    world.retirementHistory = [{
      uuid,
      name: '旧档',
      teamId: clubA,
      teamName: world.teamBases[clubA].name,
      position: 'DF',
      peakRating: 78,
      age: 35,
      seasonRetired: 4,
      careerGoals: 12,
      careerSummary: {
        awards: [],
        totals: careerTotals,
        teams: [{ teamId: clubB, teamName: world.teamBases[clubB].name, seasons: [3] }],
      },
    }];

    const stints = playerClubStints(world, uuid);

    expect(stints).toHaveLength(1);
    expect(stints[0].teamId).toBe(clubA);
    expect(stints[0].seasons).toEqual([3, 4]);
  });

  it('只有档案赛季号的奖杯单独计数，且该段数据不标记为完整', () => {
    const world = initializeGameWorld(20260713);
    const [clubA] = Object.keys(world.teamBases);
    const uuid = 'retired-archive-only';
    world.teamTrophies[clubA] = [{ type: 'league1', seasonNumber: 2 }];
    world.retirementHistory = [{
      uuid,
      name: '远古名宿',
      teamId: clubA,
      teamName: world.teamBases[clubA].name,
      position: 'FW',
      peakRating: 88,
      age: 38,
      seasonRetired: 6,
      careerGoals: 150,
      careerSummary: {
        awards: [],
        totals: careerTotals,
        teams: [{ teamId: clubA, teamName: world.teamBases[clubA].name, seasons: [2] }],
      },
    }];

    const [stint] = playerClubStints(world, uuid);

    expect(stint.trophies).toEqual([{ type: 'league1', seasonNumber: 2 }]);
    expect(stint.unverifiedSeasons).toEqual([2]);
    expect(stint.statsComplete).toBe(false);
  });
});

describe('clubCoachTenures', () => {
  it('只返回执教过本队的履历，奖杯多的排前面', () => {
    const world = initializeGameWorld(20260713);
    const [clubA, clubB] = Object.keys(world.teamBases);
    world.seasonState.seasonNumber = 10;
    world.coachBases = {
      'c-1': coachBase('c-1', '老帅', 70),
      'c-2': coachBase('c-2', '名帅', 88),
    };
    world.coachStates = {
      'c-1': coachState('c-1', null, true),
      'c-2': coachState('c-2', clubA),
    };
    world.coachTrophies = {
      'c-1': [{ type: 'league1', seasonNumber: 2 }],
      'c-2': [{ type: 'league1', seasonNumber: 5 }, { type: 'super_cup', seasonNumber: 6 }],
    };
    world.coachCareers = {
      'c-1': [{ teamId: clubA, teamName: 'A', fromSeason: 1, toSeason: 3, fired: true, trophies: [{ type: 'league1', seasonNumber: 2 }] }],
      'c-2': [
        { teamId: clubB, teamName: 'B', fromSeason: 1, toSeason: 2, fired: false, trophies: [] },
        { teamId: clubA, teamName: 'A', fromSeason: 4, toSeason: null, fired: false, trophies: [{ type: 'league1', seasonNumber: 5 }, { type: 'super_cup', seasonNumber: 6 }] },
      ],
    };

    const tenures = clubCoachTenures(world, clubA);

    expect(tenures.map(tenure => tenure.coachId)).toEqual(['c-2', 'c-1']);
    expect(tenures[0].coachName).toBe('名帅');
    expect(tenures[0].trophies).toHaveLength(2);
    expect(tenures[0].isCurrent).toBe(true);
    expect(tenures[0].seasons).toBe(7);
    expect(tenures[0].careerTrophies).toBe(2);
    expect(tenures[1].fired).toBe(true);
    expect(tenures[1].retired).toBe(true);
    expect(tenures[1].seasons).toBe(3);
  });
});

describe('clubLegendPlayers', () => {
  it('汇总现役与退役档案中效力过本队的球员，随队奖杯多的排前面', () => {
    const world = initializeGameWorld(20260713);
    const [clubA, clubB] = Object.keys(world.teamBases);
    world.seasonState.seasonNumber = 4;
    world.playerStatSegments = {};
    const active = world.squads[clubA][0];
    world.playerStats[active.uuid] = { ...emptyPlayerStat(active.uuid, clubA), appearances: 5, goals: 1 };
    world.playerStatsHistory[active.uuid] = [historyRow(1, clubA, { goals: 10, appearances: 30 })];
    world.teamTrophies[clubA] = [
      { type: 'league1', seasonNumber: 1 },
      { type: 'league_cup', seasonNumber: 2 },
    ];
    world.retirementHistory = [
      {
        uuid: 'legend-archive',
        name: '功勋名宿',
        teamId: clubB,
        teamName: world.teamBases[clubB].name,
        position: 'FW',
        peakRating: 90,
        age: 37,
        seasonRetired: 3,
        careerGoals: 120,
        careerSummary: {
          awards: [],
          totals: careerTotals,
          teams: [{ teamId: clubA, teamName: world.teamBases[clubA].name, seasons: [1, 2] }],
        },
      },
      {
        uuid: 'legend-last-club',
        name: '告别者',
        teamId: clubA,
        teamName: world.teamBases[clubA].name,
        position: 'GK',
        peakRating: 80,
        age: 39,
        seasonRetired: 3,
        careerGoals: 0,
      },
    ];

    const legends = clubLegendPlayers(world, clubA);

    expect(legends[0].uuid).toBe('legend-archive');
    expect(legends[0].knownVia).toBe('archive');
    expect(legends[0].retired).toBe(true);
    expect(legends[0].trophies).toHaveLength(2);
    expect(legends[0].unverifiedSeasons).toEqual([1, 2]);
    expect(legends[0].statsComplete).toBe(false);

    const activeLegend = legends.find(legend => legend.uuid === active.uuid);
    expect(activeLegend?.knownVia).toBe('active');
    expect(activeLegend?.retired).toBe(false);
    expect(activeLegend?.goals).toBe(11);
    expect(activeLegend?.trophies).toHaveLength(1);

    const lastClub = legends.find(legend => legend.uuid === 'legend-last-club');
    expect(lastClub?.knownVia).toBe('lastClub');
    expect(lastClub?.trophies).toHaveLength(0);
  });
});

/** 只留下推导要读的字段，让每个用例都从一个干净的世界开始。 */
function emptyHallWorld(seed = 20260713): { world: GameWorld; clubA: string; clubB: string } {
  const world = initializeGameWorld(seed);
  const [clubA, clubB] = Object.keys(world.teamBases);
  world.seasonState.seasonNumber = 20;
  world.squads = {};
  world.playerStats = {};
  world.playerStatSegments = {};
  world.playerStatsHistory = {};
  world.retirementHistory = [];
  world.teamTrophies = {};
  world.teamSeasonRecords = {};
  world.playerAwardsHistory = [];
  world.transferHistory = [];
  return { world, clubA, clubB };
}

interface MeritSeason {
  season: number;
  appearances: number;
  goals?: number;
  seasonScore: number;
}

/** 往世界里放一名已退役、逐季明细齐全的本队球员。 */
function retiredMeritPlayer(
  world: GameWorld,
  teamId: string,
  uuid: string,
  name: string,
  rows: MeritSeason[],
  options: { position?: PlayerPosition; peakRating?: number } = {},
): void {
  const seasons = rows.map(row => row.season);
  world.playerStatsHistory[uuid] = rows.map(row => historyRow(row.season, teamId, {
    appearances: row.appearances,
    goals: row.goals ?? 0,
    seasonScore: row.seasonScore,
  }));
  world.retirementHistory.push({
    uuid,
    name,
    teamId,
    teamName: world.teamBases[teamId].name,
    position: options.position ?? 'FW',
    peakRating: options.peakRating ?? 80,
    age: 36,
    // 退役季就落在最后一个效力季上，避免推导凭空多出一年。
    seasonRetired: Math.max(...seasons),
    careerGoals: rows.reduce((sum, row) => sum + (row.goals ?? 0), 0),
    careerSummary: {
      awards: [],
      totals: careerTotals,
      teams: [{ teamId, teamName: world.teamBases[teamId].name, seasons }],
    },
  });
}

function seasonRecord(
  seasonNumber: number,
  coachId: string,
  overrides: Partial<SeasonRecord> = {},
): SeasonRecord {
  return {
    seasonNumber,
    leagueLevel: 1,
    leaguePosition: 5,
    leaguePlayed: 38,
    leagueWon: 18,
    leagueDrawn: 8,
    leagueLost: 12,
    leagueGF: 60,
    leagueGA: 40,
    leaguePoints: 62,
    coachId,
    promoted: false,
    relegated: false,
    ...overrides,
  };
}

describe('clubMeritPlayers', () => {
  it('按本队贡献分排序，无冠核心压过只靠奖杯的冠军成员', () => {
    const { world, clubA } = emptyHallWorld();
    world.teamTrophies[clubA] = [
      { type: 'league1', seasonNumber: 1 },
      { type: 'league1', seasonNumber: 2 },
      { type: 'league1', seasonNumber: 3 },
    ];
    // 随队三冠，但只有 60 场、评分平平。
    retiredMeritPlayer(world, clubA, 'champion', '冠军替补', [
      { season: 1, appearances: 20, seasonScore: 55 },
      { season: 2, appearances: 20, seasonScore: 55 },
      { season: 3, appearances: 20, seasonScore: 55 },
    ]);
    // 一座奖杯都没有，但踢得久、踢得好。
    retiredMeritPlayer(world, clubA, 'core', '无冠核心', [
      { season: 4, appearances: 30, seasonScore: 80 },
      { season: 5, appearances: 30, seasonScore: 80 },
      { season: 6, appearances: 30, seasonScore: 80 },
      { season: 7, appearances: 30, seasonScore: 80 },
      { season: 8, appearances: 30, seasonScore: 80 },
      { season: 9, appearances: 30, seasonScore: 80 },
    ]);

    const seats = clubMeritPlayers(world, clubA);

    expect(seats.map(player => player.uuid)).toEqual(['core', 'champion']);
    expect(seats[0].trophyCount).toBe(0);
    expect(seats[0].merit).toBe(180 * 80);
    expect(seats[1].merit).toBe(60 * 55 + 3 * CLUB_MERIT_RULES.trophyBonus);
  });

  it('席位封顶，只待一季的过客和出场不够的人都不进候选', () => {
    const { world, clubA } = emptyHallWorld();
    retiredMeritPlayer(world, clubA, 'one-season', '一季过客', [
      { season: 1, appearances: 38, seasonScore: 99 },
    ]);
    retiredMeritPlayer(world, clubA, 'bench', '替补', [
      { season: 1, appearances: 15, seasonScore: 70 },
      { season: 2, appearances: 15, seasonScore: 70 },
      { season: 3, appearances: 15, seasonScore: 70 },
    ]);
    for (let index = 0; index < CLUB_MERIT_RULES.playerSeats + 2; index += 1) {
      retiredMeritPlayer(world, clubA, `regular-${index}`, `主力${index}`, [
        { season: 1, appearances: 30, seasonScore: 60 + index },
        { season: 2, appearances: 30, seasonScore: 60 + index },
        { season: 3, appearances: 30, seasonScore: 60 + index },
      ]);
    }

    const seats = clubMeritPlayers(world, clubA);

    expect(seats).toHaveLength(CLUB_MERIT_RULES.playerSeats);
    expect(seats.map(player => player.uuid)).not.toContain('one-season');
    expect(seats.map(player => player.uuid)).not.toContain('bench');
    expect(seats[0].uuid).toBe(`regular-${CLUB_MERIT_RULES.playerSeats + 1}`);
  });

  it('贡献分只累计已结束的赛季，本季数据不进评分', () => {
    const { world, clubA } = emptyHallWorld();
    retiredMeritPlayer(world, clubA, 'history', '名宿', [
      { season: 1, appearances: 20, seasonScore: 70 },
      { season: 2, appearances: 20, seasonScore: 70 },
      { season: 3, appearances: 20, seasonScore: 70 },
    ]);
    // 现役球员：本季 30 场还没有冻结的赛季评分。
    const live = { uuid: 'live', name: '现役', position: 'MF' as PlayerPosition, peakRating: 84 };
    world.squads[clubA] = [{ ...live, teamId: clubA } as never];
    world.playerStats[live.uuid] = {
      ...emptyPlayerStat(live.uuid, clubA),
      appearances: 30,
      goals: 12,
      minutesPlayed: 2600,
    };
    world.playerStatsHistory[live.uuid] = [
      historyRow(1, clubA, { appearances: 20, seasonScore: 70 }),
      historyRow(2, clubA, { appearances: 20, seasonScore: 70 }),
      historyRow(3, clubA, { appearances: 20, seasonScore: 70 }),
    ];

    const seats = clubMeritPlayers(world, clubA);
    const seat = seats.find(player => player.uuid === 'live')!;

    expect(seat.appearances).toBe(90);
    expect(seat.merit).toBe(60 * 70);
    expect(seat.clubRating).toBe(70);
  });

  it('无冠球队的榜首叫无冕核心，有冠球队按榜首自己的奖杯数叫王朝核心或队史第一人', () => {
    const { world, clubA, clubB } = emptyHallWorld();
    retiredMeritPlayer(world, clubA, 'a-core', '无冠大腿', [
      { season: 1, appearances: 30, seasonScore: 80 },
      { season: 2, appearances: 30, seasonScore: 80 },
      { season: 3, appearances: 30, seasonScore: 80 },
    ]);
    world.teamTrophies[clubB] = [
      { type: 'league1', seasonNumber: 1 },
      { type: 'league1', seasonNumber: 2 },
      { type: 'league1', seasonNumber: 3 },
    ];
    retiredMeritPlayer(world, clubB, 'b-dynasty', '王朝大腿', [
      { season: 1, appearances: 30, seasonScore: 80 },
      { season: 2, appearances: 30, seasonScore: 80 },
      { season: 3, appearances: 30, seasonScore: 80 },
    ]);
    retiredMeritPlayer(world, clubB, 'b-one', '只拿一冠', [
      { season: 4, appearances: 20, seasonScore: 60 },
      { season: 5, appearances: 20, seasonScore: 60 },
      { season: 6, appearances: 20, seasonScore: 60 },
    ]);

    expect(clubMeritPlayers(world, clubA)[0].titles).toEqual(['uncrowned_core']);
    expect(clubMeritPlayers(world, clubB)[0].titles).toEqual(['dynasty_core']);

    // 榜首自己只有一冠时退回「队史第一人」。
    world.playerStatsHistory['b-dynasty'] = [
      historyRow(4, clubB, { appearances: 20, seasonScore: 60 }),
      historyRow(5, clubB, { appearances: 20, seasonScore: 60 }),
      historyRow(6, clubB, { appearances: 20, seasonScore: 60 }),
    ];
    world.retirementHistory.find(player => player.uuid === 'b-dynasty')!.careerSummary!.teams = [
      { teamId: clubB, teamName: world.teamBases[clubB].name, seasons: [4, 5, 6] },
    ];
    world.teamTrophies[clubB] = [{ type: 'league1', seasonNumber: 4 }];
    const reseated = clubMeritPlayers(world, clubB);
    expect(reseated[0].uuid).toBe('b-one');
    expect(reseated[0].titles).toEqual(['all_time_best']);
  });

  it('出场王与射手王按整个候选池算，每人最多挂两个称号', () => {
    const { world, clubA } = emptyHallWorld();
    retiredMeritPlayer(world, clubA, 'ironman', '铁人', [
      { season: 1, appearances: 38, goals: 1, seasonScore: 60 },
      { season: 2, appearances: 38, goals: 1, seasonScore: 60 },
      { season: 3, appearances: 38, goals: 1, seasonScore: 60 },
      { season: 4, appearances: 38, goals: 1, seasonScore: 60 },
    ]);
    retiredMeritPlayer(world, clubA, 'striker', '射手', [
      { season: 1, appearances: 30, goals: 20, seasonScore: 78 },
      { season: 2, appearances: 30, goals: 20, seasonScore: 78 },
      { season: 3, appearances: 30, goals: 20, seasonScore: 78 },
    ]);

    const seats = clubMeritPlayers(world, clubA);
    const ironman = seats.find(player => player.uuid === 'ironman')!;
    const striker = seats.find(player => player.uuid === 'striker')!;

    expect(striker.titles).toContain('goal_king');
    expect(ironman.titles).toContain('appearance_king');
    for (const player of seats) {
      expect(player.titles.length).toBeLessThanOrEqual(CLUB_MERIT_RULES.maxTitlesEach);
      expect(new Set(player.titles).size).toBe(player.titles.length);
    }
    // 每种称号全队只给一个人。
    const kinds = seats.flatMap(player => player.titles);
    expect(new Set(kinds).size).toBe(kinds.length);
  });
});

describe('clubMeritCoaches', () => {
  it('同一教练的多段执教合并成一行，奖杯只做加成', () => {
    const { world, clubA } = emptyHallWorld();
    world.coachBases = { 'c-1': coachBase('c-1', '老帅', 70), 'c-2': coachBase('c-2', '杯赛教练', 88) };
    world.coachStates = { 'c-1': coachState('c-1', null, true), 'c-2': coachState('c-2', null) };
    world.coachTrophies = { 'c-1': [], 'c-2': [{ type: 'league_cup', seasonNumber: 9 }] };
    world.coachCareers = {
      'c-1': [
        { teamId: clubA, teamName: 'A', fromSeason: 1, toSeason: 2, fired: false, trophies: [] },
        { teamId: clubA, teamName: 'A', fromSeason: 5, toSeason: 8, fired: false, trophies: [] },
      ],
      'c-2': [{ teamId: clubA, teamName: 'A', fromSeason: 9, toSeason: 9, fired: false, trophies: [{ type: 'league_cup', seasonNumber: 9 }] }],
    };
    world.teamSeasonRecords[clubA] = [
      seasonRecord(1, 'c-1', { leaguePosition: 3 }),
      seasonRecord(2, 'c-1', { leaguePosition: 3 }),
      seasonRecord(5, 'c-1', { leaguePosition: 4 }),
      seasonRecord(6, 'c-1', { leaguePosition: 2, promoted: true }),
      seasonRecord(9, 'c-2', { leaguePosition: 8 }),
    ];

    const seats = clubMeritCoaches(world, clubA);

    expect(seats).toHaveLength(2);
    expect(seats[0].coachId).toBe('c-1');
    expect(seats[0].seasons).toBe(6);
    expect(seats[0].fromSeason).toBe(1);
    expect(seats[0].toSeason).toBe(8);
    expect(seats[0].promotions).toBe(1);
    expect(seats[0].bestPosition).toBe(2);
    expect(seats[0].titles).toContain('promoter');
    // 一座杯赛奖杯换不来六个赛季的执教。
    expect(seats[1].coachId).toBe('c-2');
    expect(seats[1].merit).toBe(1 * CLUB_MERIT_RULES.coachSeasonScore + CLUB_MERIT_RULES.coachTrophyBonus);
  });

  it('席位封顶，只待一季又没拿奖的教练不进候选', () => {
    const { world, clubA } = emptyHallWorld();
    world.coachBases = {};
    world.coachStates = {};
    world.coachTrophies = {};
    world.coachCareers = {
      'c-short': [{ teamId: clubA, teamName: 'A', fromSeason: 1, toSeason: 1, fired: true, trophies: [] }],
    };
    for (let index = 0; index < CLUB_MERIT_RULES.coachSeats + 2; index += 1) {
      const id = `c-${index}`;
      world.coachBases[id] = coachBase(id, `教练${index}`, 70);
      world.coachStates[id] = coachState(id, null);
      world.coachCareers[id] = [{
        teamId: clubA,
        teamName: 'A',
        fromSeason: 2 + index * 3,
        toSeason: 4 + index * 3,
        fired: false,
        trophies: [],
      }];
    }

    const seats = clubMeritCoaches(world, clubA);

    expect(seats).toHaveLength(CLUB_MERIT_RULES.coachSeats);
    expect(seats.map(coach => coach.coachId)).not.toContain('c-short');
    expect(seats[0].titles).toContain('merit_coach');
  });

  it('夺冠季的名次分不重复给，奖杯已经算过', () => {
    const { world, clubA } = emptyHallWorld();
    world.coachBases = { 'c-1': coachBase('c-1', '冠军教练', 80) };
    world.coachStates = { 'c-1': coachState('c-1', null) };
    world.coachTrophies = { 'c-1': [{ type: 'league1', seasonNumber: 1 }] };
    world.coachCareers = {
      'c-1': [{ teamId: clubA, teamName: 'A', fromSeason: 1, toSeason: 2, fired: false, trophies: [{ type: 'league1', seasonNumber: 1 }] }],
    };
    world.teamTrophies[clubA] = [{ type: 'league1', seasonNumber: 1 }];
    world.teamSeasonRecords[clubA] = [
      seasonRecord(1, 'c-1', { leaguePosition: 1 }),
      seasonRecord(2, 'c-1', { leaguePosition: 2 }),
    ];

    const [seat] = clubMeritCoaches(world, clubA);

    expect(seat.merit).toBe(
      2 * CLUB_MERIT_RULES.coachSeasonScore
      + CLUB_MERIT_RULES.coachTrophyBonus
      + CLUB_MERIT_RULES.coachTopFinishBonus,
    );
    expect(seat.titles).toContain('title_coach');
  });
});

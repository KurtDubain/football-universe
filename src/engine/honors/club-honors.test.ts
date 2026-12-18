import { describe, expect, it } from 'vitest';
import { initializeGameWorld } from '../season/season-manager';
import { emptyPlayerStat } from '../players/stats';
import type { PlayerCareerTotals } from '../players/career-totals';
import type { PlayerSeasonStatsHistoryEntry } from '../../types/player';
import type { CoachBase, CoachState } from '../../types/coach';
import { clubCoachTenures, clubLegendPlayers, playerClubStints } from './club-honors';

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

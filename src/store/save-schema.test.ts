// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { executeCurrentWindow, initializeGameWorld, initializeNewSeason } from '../engine/season/season-manager';
import type { GameWorld } from '../engine/season/season-manager';
import type { NarrativeMemoryEntry } from '../engine/observation/narrative-types';
import { retainPlayerArchives } from '../engine/players/retirement-archive';
import { __flushCompressedStorageForTests, compressedStorage } from './compressed-storage';
import {
  __resetSaveRecoveryForTests,
  createCurrentSavePersistStorage,
  currentSaveStorage,
  discardQuarantinedSave,
  getLatestSaveLoadPerformance,
  getSaveRecoveryDiagnostic,
  parseCurrentSave,
  readLegacySaveRecoveryDiagnostic,
  SAVE_DIAGNOSTIC_KEY,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
} from './save-schema';

function makeSave(seasonNumber = 3) {
  const initializedWorld = initializeGameWorld(20260730);
  const world = {
    ...initializedWorld,
    seasonState: {
      ...initializedWorld.seasonState,
      seasonNumber,
    },
  };
  const favoriteTeamId = Object.keys(world.teamBases)[0];
  return {
    version: SAVE_SCHEMA_VERSION,
    state: {
      initialized: true,
      lastResults: [],
      lastNews: [],
      favoriteTeamId: null,
      favoriteTeamIds: [favoriteTeamId],
      favoritePlayerIds: [],
      narrativeMemory: [] as NarrativeMemoryEntry[],
      world,
    },
  };
}

function makeSeasonFiveSave() {
  const initializedWorld = initializeGameWorld(20260730);
  const world = initializeNewSeason({
    ...initializedWorld,
    seasonState: {
      ...initializedWorld.seasonState,
      seasonNumber: 4,
    },
  });
  const favoriteTeamId = Object.keys(world.teamBases)[0];
  return {
    version: SAVE_SCHEMA_VERSION,
    state: {
      initialized: true,
      lastResults: [],
      lastNews: [],
      favoriteTeamId: null,
      favoriteTeamIds: [favoriteTeamId],
      favoritePlayerIds: [],
      narrativeMemory: [] as NarrativeMemoryEntry[],
      world,
    },
  };
}

beforeEach(() => {
  __flushCompressedStorageForTests();
  localStorage.clear();
  __resetSaveRecoveryForTests();
});

it('round-trips optional compact retirement facts without changing the schema or requiring them in old saves', () => {
  const save = makeSave();
  const player = Object.values(save.state.world.squads).flat()[0];
  const world = save.state.world;
  world.retirementHistory = [{ uuid: player.uuid, name: player.name, teamId: player.teamId,
    teamName: world.teamBases[player.teamId].name, position: player.position,
    peakRating: player.peakRating, age: 36, seasonRetired: 2, careerGoals: 0 }];
  world.squads[player.teamId] = world.squads[player.teamId].filter(item => item.uuid !== player.uuid);
  const legacy = parseCurrentSave(JSON.stringify(save));
  expect(legacy.state.world.retirementHistory[0].careerSummary).toBeUndefined();
  expect(legacy.state.world.retirementHistory[0].careerScore).toBeUndefined();
  world.retirementHistory[0].careerScore = { minutes: 1800, weightedTotal: 126000, complete: false };
  world.retirementHistory = retainPlayerArchives(world, [player.uuid]);
  const restored = parseCurrentSave(JSON.stringify(save));
  expect(restored.version).toBe(SAVE_SCHEMA_VERSION);
  expect(restored.state.world.retirementHistory).toEqual(world.retirementHistory);
  expect(restored.state.world.rngState).toBe(world.rngState);
  expect(restored.state.world.seasonState).toEqual(world.seasonState);
  // Ceiling is minutes x PLAYER_SCORE_CEILING (1800 x 120), not minutes x 100.
  world.retirementHistory[0].careerScore!.weightedTotal = 216001;
  expect(() => parseCurrentSave(JSON.stringify(save))).toThrow('生涯评分汇总无效');
  world.retirementHistory[0].careerScore!.weightedTotal = 126000;
  world.retirementHistory[0].careerSummary!.totals.minutesPlayed = -1;
  expect(() => parseCurrentSave(JSON.stringify(save))).toThrow('退役生涯汇总无效');
});

it('loads last-season-honor match snapshots with the existing save version', () => {
  const save = makeSave();
  save.state.world.playerAwardsHistory = Object.values(save.state.world.squads).flat().map(player => ({
    season: 2, type: 'mvp', playerId: player.uuid, playerName: player.name, playerNumber: player.number,
    teamId: player.teamId, teamName: player.teamId, statValue: 83, statLabel: '综合83',
  }));
  // A season opens on a fixture-less window, so advance to the first matchday.
  for (let step = 0; step < 8
    && !save.state.world.seasonState.calendar.some(window => window.results.length > 0); step++) {
    save.state.world = executeCurrentWindow(save.state.world).world;
  }
  expect(save.state.world.seasonState.calendar.flatMap(window => window.results ?? [])
    .some(result => result.featuredPlayers?.some(player => player.reason === 'previous_award'))).toBe(true);
  expect(parseCurrentSave(JSON.stringify(save)).state.world).toEqual(save.state.world);
});

describe('current schema hydration boundary', () => {
  it('repairs retained league titles on load without changing results or duplicating awards', () => {
    const save = makeSave();
    const world = save.state.world;
    const teamId = Object.keys(world.teamBases)[0];
    const coachId = Object.keys(world.coachStates).find(id => world.coachStates[id].currentTeamId === teamId)!;
    world.teamSeasonRecords[teamId] = [{ seasonNumber: 1, leagueLevel: 2, leaguePosition: 1,
      leaguePlayed: 14, leagueWon: 10, leagueDrawn: 2, leagueLost: 2, leagueGF: 30,
      leagueGA: 10, leaguePoints: 32, coachId, promoted: true, relegated: false }];
    const fixed = parseCurrentSave(JSON.stringify(save));
    const trophy = { type: 'league2', seasonNumber: 1 };
    expect(fixed.state.world.teamTrophies[teamId]).toContainEqual(trophy);
    expect(fixed.state.world.coachTrophies[coachId]).toContainEqual(trophy);
    expect(fixed.state.world.coachCareers[coachId][0].trophies).toContainEqual(trophy);
    for (const key of Object.keys(world) as (keyof typeof world)[]) {
      if (!['teamTrophies', 'coachTrophies', 'coachCareers', 'coachRetirementHistory'].includes(key)) {
        expect(fixed.state.world[key], key).toEqual(world[key]);
      }
    }
    expect(parseCurrentSave(JSON.stringify(fixed))).toEqual(fixed);
    expect(fixed.version).toBe(save.version);
  });
  it('normalizes the TSMC abbreviation in fresh and legacy saves without a schema migration', () => {
    const fresh = makeSave();
    expect(fresh.state.world.teamBases.tsmc_fc.shortName).toBe('台积');

    fresh.state.world.teamBases.tsmc_fc.shortName = 'Env';
    const playerId = Object.keys(fresh.state.world.playerStatsHistory)[0];
    fresh.state.world.playerStatsHistory[playerId] = [{
      teamId: 'tsmc_fc',
      teamShortName: 'Env',
    } as never];
    const loaded = parseCurrentSave(JSON.stringify(fresh));

    expect(loaded.state.world.teamBases.tsmc_fc.shortName).toBe('台积');
    expect(loaded.state.world.playerStatsHistory[playerId][0].teamShortName).toBe('台积');
    expect(loaded.version).toBe(SAVE_SCHEMA_VERSION);
  });

  it('reads, decompresses, parses, and validates a persisted envelope only once', () => {
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(makeSave(12)));
    __flushCompressedStorageForTests();
    const parse = vi.spyOn(JSON, 'parse');
    const storage = createCurrentSavePersistStorage();

    const loaded = storage.getItem(SAVE_STORAGE_KEY);
    const performance = getLatestSaveLoadPerformance();

    expect(loaded).toMatchObject({ state: { initialized: true } });
    expect(parse).toHaveBeenCalledTimes(1);
    expect(performance).toMatchObject({
      source: 'compressed',
      recovered: false,
    });
    expect(performance?.compressedChars).toBeGreaterThan(0);
    expect(performance?.decompressedChars).toBeGreaterThan(performance?.compressedChars ?? 0);
    expect(performance?.parseMs).toBeGreaterThanOrEqual(0);
    expect(performance?.validationMs).toBeGreaterThanOrEqual(0);
    parse.mockRestore();
  });

  it('hydrates a valid current save through Zustand JSON storage', () => {
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(makeSave(7)));
    __flushCompressedStorageForTests();

    type TestState = { initialized: boolean; world: unknown };
    const useTestStore = create<TestState>()(
      persist<TestState>(
        () => ({ initialized: false, world: null }),
        {
          name: SAVE_STORAGE_KEY,
          version: SAVE_SCHEMA_VERSION,
          storage: createJSONStorage(() => currentSaveStorage),
        },
      ),
    );

    expect(useTestStore.getState().initialized).toBe(true);
    expect(useTestStore.getState().world).toMatchObject({
      seasonState: { seasonNumber: 7 },
    });
    expect(getSaveRecoveryDiagnostic()).toBeNull();
  });

  it('accepts current-version saves created before optional defensive fields existed', () => {
    const save = makeSave();
    for (const stat of Object.values(save.state.world.playerStats)) {
      delete stat.routineSaves;
      delete stat.shotsOnTargetFaced;
      delete stat.cleanSheetMinutes;
      delete stat.goalsConcededWhileOnPitch;
      delete stat.interceptions;
      delete stat.clearances;
      delete stat.teamMatchesAllCompetitions;
      delete stat.missedMatches;
      delete stat.injuryAbsenceMatches;
    }
    for (const stat of Object.values(save.state.world.playerStatSegments ?? {})) {
      delete stat.routineSaves;
      delete stat.shotsOnTargetFaced;
      delete stat.cleanSheetMinutes;
      delete stat.goalsConcededWhileOnPitch;
      delete stat.interceptions;
      delete stat.clearances;
      delete stat.teamMatchesAllCompetitions;
      delete stat.missedMatches;
      delete stat.injuryAbsenceMatches;
    }
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
    __flushCompressedStorageForTests();
    expect(currentSaveStorage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
  });

  it('loads a save written before club doctrine existed and round-trips one that has it', () => {
    // B2 is additive: a v26 save with no clubDoctrines record must still load,
    // and the engine derives a deterministic starting doctrine on read rather
    // than the save needing a migration.
    const legacy = makeSave();
    delete (legacy.state.world as Partial<GameWorld>).clubDoctrines;
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacy));
    __flushCompressedStorageForTests();
    const loadedLegacy = currentSaveStorage.getItem(SAVE_STORAGE_KEY);
    expect(loadedLegacy).not.toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
    expect(parseCurrentSave(loadedLegacy as string).state.world.clubDoctrines).toBeUndefined();

    __flushCompressedStorageForTests();
    localStorage.clear();

    const modern = makeSave();
    const teamId = Object.keys(modern.state.world.teamBases)[0];
    modern.state.world.clubDoctrines = {
      [teamId]: { academy: 0.8, spending: 0.2, selling: 0.3, patience: 0.7 },
    };
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(modern));
    __flushCompressedStorageForTests();
    const loaded = currentSaveStorage.getItem(SAVE_STORAGE_KEY);
    expect(loaded).not.toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
    const world = parseCurrentSave(loaded as string).state.world;
    expect(world.clubDoctrines?.[teamId]?.academy).toBe(0.8);
    expect(world.clubDoctrines?.[teamId]?.patience).toBe(0.7);
  });

  it('loads a save written before the academy existed and round-trips one that has it', () => {
    // B3 is additive on exactly the same terms as B2: a v26 save with no
    // academyLevels record must still load, and every reader falls back to the
    // league-average level rather than the save needing a migration. This is the
    // contract that lets SAVE_SCHEMA_VERSION stay at 26.
    const legacy = makeSave();
    delete (legacy.state.world as Partial<GameWorld>).academyLevels;
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacy));
    __flushCompressedStorageForTests();
    const loadedLegacy = currentSaveStorage.getItem(SAVE_STORAGE_KEY);
    expect(loadedLegacy).not.toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
    expect(parseCurrentSave(loadedLegacy as string).state.world.academyLevels).toBeUndefined();

    __flushCompressedStorageForTests();
    localStorage.clear();

    const modern = makeSave();
    const teamId = Object.keys(modern.state.world.teamBases)[0];
    modern.state.world.academyLevels = {
      [teamId]: { level: 71.5, investmentStreak: 12, lastInvested: 18.4 },
    };
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(modern));
    __flushCompressedStorageForTests();
    const loaded = currentSaveStorage.getItem(SAVE_STORAGE_KEY);
    expect(loaded).not.toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
    const world = parseCurrentSave(loaded as string).state.world;
    expect(world.academyLevels?.[teamId]?.level).toBe(71.5);
    expect(world.academyLevels?.[teamId]?.investmentStreak).toBe(12);
    expect(world.academyLevels?.[teamId]?.lastInvested).toBe(18.4);
  });

  it('accepts bounded presentation memory and defaults older saves to an empty list', async () => {
    const save = makeSave();
    save.state.narrativeMemory = [{
      arcKey: 'team:t1:story:dark_horse',
      fingerprint: 'fingerprint-1',
      lastChangedAt: 8,
      lastSelectedAt: 9,
    }];
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
    __flushCompressedStorageForTests();

    const loaded = await createCurrentSavePersistStorage<{ narrativeMemory: NarrativeMemoryEntry[] }>()
      .getItem(SAVE_STORAGE_KEY);
    expect(loaded?.state).toMatchObject({ narrativeMemory: save.state.narrativeMemory });

    const olderSave = makeSave();
    (olderSave.state as { narrativeMemory?: unknown }).narrativeMemory = undefined;
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(olderSave));
    __flushCompressedStorageForTests();
    const olderLoaded = await createCurrentSavePersistStorage<{ narrativeMemory: NarrativeMemoryEntry[] }>()
      .getItem(SAVE_STORAGE_KEY);
    expect(olderLoaded?.state).toMatchObject({ narrativeMemory: [] });
  });

  it('keeps an in-progress selective continental cup save readable', () => {
    const save = makeSeasonFiveSave();
    const cups = save.state.world.continentalCups;
    for (const [cup, groupCount] of [
      [cups.mainland_cup, 2],
      [cups.southern_cup, 1],
      [cups.eastern_cup, 1],
    ] as const) {
      if (!cup) throw new Error('Expected active continental cup');
      cup.groups = cup.groups.slice(0, groupCount);
      cup.participantIds = cup.groups.flatMap(group => group.teamIds);
      const participants = new Set(cup.participantIds);
      cup.qualificationOrder = cup.qualificationOrder.filter(teamId => participants.has(teamId));
    }
    let continentalWindows = 0;
    save.state.world.seasonState.calendar = save.state.world.seasonState.calendar.filter(window => {
      if (window.type !== 'continental_cup') return true;
      continentalWindows += 1;
      return continentalWindows <= 5;
    });

    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
    __flushCompressedStorageForTests();

    expect(currentSaveStorage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
  });

  it.each([
    ['malformed JSON', '{not-json'],
    ['wrong version', JSON.stringify({ ...makeSave(), version: SAVE_SCHEMA_VERSION - 1 })],
    ['missing world fields', JSON.stringify({
      ...makeSave(),
      state: { ...makeSave().state, world: { seasonState: { seasonNumber: 1, calendar: [] } } },
    })],
    ['missing nested runtime fields', JSON.stringify({
      ...makeSave(),
      state: {
        ...makeSave().state,
        world: { ...makeSave().state.world, rngState: undefined },
      },
    })],
    ['duplicate player UUID', (() => {
      const save = makeSave();
      const teamIds = Object.keys(save.state.world.squads);
      save.state.world.squads[teamIds[1]][0].uuid = save.state.world.squads[teamIds[0]][0].uuid;
      return JSON.stringify(save);
    })()],
    ['invalid observation theme', JSON.stringify({
      ...makeSave(),
      state: { ...makeSave().state, observationThemePreference: 'score_boost' },
    })],
    ['invalid favorite player list', JSON.stringify({
      ...makeSave(),
      state: { ...makeSave().state, favoritePlayerIds: ['p-1', 'p-1'] },
    })],
    ['invalid narrative memory', JSON.stringify({
      ...makeSave(),
      state: {
        ...makeSave().state,
        narrativeMemory: [{
          arcKey: 'duplicate',
          fingerprint: 'a',
          lastChangedAt: 1,
          lastSelectedAt: -1,
        }],
      },
    })],
    ['out-of-range tactical snapshot', (() => {
      const save = makeSave();
      // A season opens on a fixture-less window, so advance to the first matchday.
      for (let step = 0; step < 8
        && !save.state.world.seasonState.calendar.some(window => window.results.length > 0); step++) {
        save.state.world = executeCurrentWindow(save.state.world).world;
      }
      const result = save.state.world.seasonState.calendar.flatMap(window => window.results)[0];
      if (!result?.homeTactics) throw new Error('Expected a completed match with tactics');
      result.homeTactics.attackDelta = 99;
      return JSON.stringify(save);
    })()],
    ['focus player outside the real starting lineup', (() => {
      const save = makeSave();
      // A season opens on a fixture-less window, so advance to the first matchday.
      for (let step = 0; step < 8
        && !save.state.world.seasonState.calendar.some(window => window.results.length > 0); step++) {
        save.state.world = executeCurrentWindow(save.state.world).world;
      }
      const result = save.state.world.seasonState.calendar.flatMap(window => window.results)[0];
      if (!result) throw new Error('Expected a completed match');
      result.featuredPlayers = [{
        playerId: 'not-a-starter',
        playerName: '伪造焦点',
        teamId: result.homeTeamId,
        position: 'FW',
        ratingAtKickoff: 99,
        marginalUnitImpact: 3,
        impactUnit: 'attack',
        reason: 'ability',
      }];
      return JSON.stringify(save);
    })()],
    ['out-of-range player season score', (() => {
      const save = makeSave();
      const stat = Object.values(save.state.world.playerStats)[0] as typeof save.state.world.playerStats[string] & { seasonScore?: number };
      stat.seasonScore = 121;
      return JSON.stringify(save);
    })()],
    ['invalid observer archive counters', (() => {
      const save = makeSave();
      const teamId = Object.keys(save.state.world.teamBases)[0];
      save.state.world.observerSeasonTrajectories = [{
        seasonNumber: 1,
        teamId,
        leagueLevel: 1,
        checkpoints: [
          { phase: 'opening', played: 4, position: 1, points: 10, goalDifference: 4 },
          { phase: 'midseason', played: 8, position: 1, points: 20, goalDifference: 8 },
          { phase: 'run_in', played: 12, position: 1, points: 30, goalDifference: 12 },
          { phase: 'final', played: 16, position: 1, points: 40, goalDifference: 16 },
        ],
        judgment: { total: 3, correct: 4, currentStreak: 4, bestStreak: 4 },
      }];
      return JSON.stringify(save);
    })()],
    ['league cup fixture missing neutral venue', (() => {
      const save = makeSave();
      delete save.state.world.leagueCup.rounds[0].fixtures[0].isNeutralVenue;
      return JSON.stringify(save);
    })()],
    ['super cup group fixture falsely marked neutral', (() => {
      const save = makeSave();
      save.state.world.superCup.groups[0].fixtures[0].isNeutralVenue = true;
      return JSON.stringify(save);
    })()],
    ['continental group fixture using an illegal fourth round', (() => {
      const save = makeSeasonFiveSave();
      save.state.world.continentalCups.mainland_cup!.groups[0].fixtures[0].round = 4;
      return JSON.stringify(save);
    })()],
    ['club doctrine naming a club that does not exist', (() => {
      const save = makeSave();
      save.state.world.clubDoctrines = {
        ghost_club: { academy: 0.5, spending: 0.5, selling: 0.5, patience: 0.5 },
      };
      return JSON.stringify(save);
    })()],
    ['club doctrine axis outside [0, 1]', (() => {
      const save = makeSave();
      const teamId = Object.keys(save.state.world.teamBases)[0];
      save.state.world.clubDoctrines = {
        [teamId]: { academy: 1.4, spending: 0.5, selling: 0.5, patience: 0.5 },
      };
      return JSON.stringify(save);
    })()],
    ['academy level naming a club that does not exist', (() => {
      const save = makeSave();
      save.state.world.academyLevels = {
        ghost_club: { level: 50, investmentStreak: 0, lastInvested: 0 },
      };
      return JSON.stringify(save);
    })()],
    ['academy level outside [0, 100]', (() => {
      const save = makeSave();
      const teamId = Object.keys(save.state.world.teamBases)[0];
      save.state.world.academyLevels = {
        [teamId]: { level: 140, investmentStreak: 0, lastInvested: 0 },
      };
      return JSON.stringify(save);
    })()],
    ['academy investment streak below zero', (() => {
      const save = makeSave();
      const teamId = Object.keys(save.state.world.teamBases)[0];
      save.state.world.academyLevels = {
        [teamId]: { level: 50, investmentStreak: -3, lastInvested: 0 },
      };
      return JSON.stringify(save);
    })()],
    ['academy spend below zero', (() => {
      const save = makeSave();
      const teamId = Object.keys(save.state.world.teamBases)[0];
      save.state.world.academyLevels = {
        [teamId]: { level: 50, investmentStreak: 0, lastInvested: -12 },
      };
      return JSON.stringify(save);
    })()],
    ['invalid World Cup host archive result', (() => {
      const save = makeSave(4);
      const hostTeamId = Object.keys(save.state.world.teamBases)[0];
      save.state.world.worldCupEditions = [{
        seasonNumber: 4,
        announcedSeasonNumber: 4,
        hostTeamId,
        hostResult: '神秘成绩',
      }];
      return JSON.stringify(save);
    })()],
  ])('reports %s without deleting it or writing a diagnostic copy', (_label, payload) => {
    localStorage.setItem(SAVE_STORAGE_KEY, payload);

    // 读取失败，但数据必须原样留下：旧实现先删活动键、再把整份未压缩原文写进
    // 诊断键，十几 MB 的存档必然触发配额错误并被吞掉，结果什么都不剩。
    expect(currentSaveStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(SAVE_STORAGE_KEY)).toBe(payload);
    expect(localStorage.getItem(SAVE_DIAGNOSTIC_KEY)).toBeNull();
    expect(getSaveRecoveryDiagnostic()?.payload).toBe(payload);
  });

  it('discards a reported save only when the user asks, and drops the pending write queue', () => {
    localStorage.setItem(SAVE_STORAGE_KEY, '{not-json');
    expect(currentSaveStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(getSaveRecoveryDiagnostic()).not.toBeNull();

    discardQuarantinedSave();

    expect(localStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(getSaveRecoveryDiagnostic()).toBeNull();
  });

  it('clears a queued write so a later flush cannot resurrect a discarded save', () => {
    compressedStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(makeSave()));
    // 写入还在 250ms 防抖队列里，磁盘上什么都没有。
    expect(localStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();

    discardQuarantinedSave();
    __flushCompressedStorageForTests();

    expect(localStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();
  });

  it('refuses every write while a reported save is still waiting for the user', () => {
    localStorage.setItem(SAVE_STORAGE_KEY, '{not-json');
    const storage = createCurrentSavePersistStorage<{ world: unknown }>();
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();

    // Zustand 在每次 set() 后都会调 setItem；覆盖活动键等于把唯一一份证据删掉。
    storage.setItem(SAVE_STORAGE_KEY, { state: { world: null }, version: SAVE_SCHEMA_VERSION });
    __flushCompressedStorageForTests();
    expect(localStorage.getItem(SAVE_STORAGE_KEY)).toBe('{not-json');

    // 用户明确删除之后才恢复写入。
    discardQuarantinedSave();
    storage.setItem(SAVE_STORAGE_KEY, { state: { world: null }, version: SAVE_SCHEMA_VERSION });
    __flushCompressedStorageForTests();
    expect(localStorage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
  });

  it('still surfaces a legacy diagnostic copy written by an older build', () => {
    const payload = JSON.stringify(makeSave());
    localStorage.setItem(SAVE_DIAGNOSTIC_KEY, JSON.stringify({
      recoveredAt: '2026-12-01T00:00:00.000Z',
      reason: `仅支持当前版本存档（需要 v${SAVE_SCHEMA_VERSION}）`,
      payload,
    }));

    expect(readLegacySaveRecoveryDiagnostic()?.payload).toBe(payload);
    expect(getSaveRecoveryDiagnostic()?.reason).toContain('仅支持当前版本存档');

    discardQuarantinedSave();

    expect(readLegacySaveRecoveryDiagnostic()).toBeNull();
  });
});

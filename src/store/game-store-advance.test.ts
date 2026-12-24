// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pastSeasonOpening } from '../engine/season/test-world';
import {
  __flushCompressedStorageForTests,
  __resetCompressedStorageForTests,
  compressedStorage,
} from './compressed-storage';
import { useGameStore } from './game-store';
import { ADVANCE_STALE_MESSAGE } from './advance-orchestration';
import { __resetSaveRecoveryForTests, SAVE_STORAGE_KEY } from './save-schema';

/**
 * 推进中途的写入钩子。包一层 `executeWindowWithObservationSettlement`，在第 N 个窗口算完之后
 * 同步执行一次写 `world` 的操作，用来复现「批量推进在循环里让出事件循环时，玩家点了别的按钮」。
 * 默认不挂钩（`write` 为 null），只统计调用次数。
 */
const midAdvance = vi.hoisted(() => ({
  afterWindow: 0,
  calls: 0,
  write: null as null | (() => void),
}));

vi.mock('./advance-orchestration', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./advance-orchestration')>();
  return {
    ...actual,
    executeWindowWithObservationSettlement: (
      ...args: Parameters<typeof actual.executeWindowWithObservationSettlement>
    ) => {
      const result = actual.executeWindowWithObservationSettlement(...args);
      midAdvance.calls += 1;
      if (midAdvance.write && midAdvance.calls === midAdvance.afterWindow) midAdvance.write();
      return result;
    },
  };
});

/**
 * Start a fresh game already standing on the first matchday.
 *
 * Every season opens with a fixture-less `pre_season` window carrying the
 * draw and the pre-season read. These tests are about advancing through
 * match-bearing windows, so they start one window later. Skipping the
 * opening window consumes no randomness, so the matchday reached here is
 * the one this seed produced before the opening window existed.
 */
async function startOnFirstMatchday(seed: number) {
  await useGameStore.getState().newGame(seed);
  useGameStore.setState({ world: pastSeasonOpening(useGameStore.getState().world!) });
}

describe('game store advance scheduling', () => {
  let frames: FrameRequestCallback[];

  async function completeAdvance(advance: Promise<boolean>): Promise<boolean> {
    expect(frames).toHaveLength(1);
    frames.shift()!(performance.now());
    expect(frames).toHaveLength(1);
    frames.shift()!(performance.now());
    return advance;
  }

  beforeEach(async () => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    __resetCompressedStorageForTests();
    localStorage.clear();
    useGameStore.setState({
      world: null,
      initialized: false,
      lastResults: [],
      lastNews: [],
      lastObservationSettlements: [],
      lastWorldResponse: null,
      isAdvancing: false,
      advanceError: null,
      advanceTick: 0,
      favoriteTeamId: null,
      favoriteTeamIds: [],
      narrativeMemory: [],
      starredFixtureIds: [],
      newAchievements: [],
    });
    compressedStorage.removeItem(SAVE_STORAGE_KEY);
    await startOnFirstMatchday(20260716);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetCompressedStorageForTests();
  });

  it('publishes busy feedback before engine work and rejects duplicate taps', async () => {
    const before = useGameStore.getState().world!.seasonState.currentWindowIndex;
    const first = useGameStore.getState().advanceWindow();
    const second = useGameStore.getState().advanceWindow();

    expect(useGameStore.getState().isAdvancing).toBe(true);
    expect(useGameStore.getState().world!.seasonState.currentWindowIndex).toBe(before);
    await second;

    expect(frames).toHaveLength(1);
    frames.shift()!(performance.now());
    expect(frames).toHaveLength(1);
    expect(useGameStore.getState().world!.seasonState.currentWindowIndex).toBe(before);
    frames.shift()!(performance.now());
    await first;

    expect(useGameStore.getState().isAdvancing).toBe(false);
    expect(useGameStore.getState().advanceTick).toBe(1);
    expect(useGameStore.getState().world!.seasonState.currentWindowIndex).toBe(before + 1);
    expect(useGameStore.getState().lastWorldResponse).toMatchObject({
      mode: 'single',
      advancedWindows: 1,
    });
    expect(useGameStore.getState().narrativeMemory.length).toBeGreaterThan(0);
    expect(useGameStore.getState().narrativeMemory.length).toBeLessThanOrEqual(32);
    expect(useGameStore.getState().advanceError).toBeNull();
  });

  it('restores interaction and publishes a readable error when engine work fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const validWorld = useGameStore.getState().world!;
    const brokenWorld = { ...validWorld, seasonState: undefined } as unknown as typeof validWorld;
    useGameStore.setState({ world: brokenWorld });

    const advance = useGameStore.getState().advanceWindow();
    frames.shift()!(performance.now());
    frames.shift()!(performance.now());
    const completed = await advance;

    expect(completed).toBe(false);
    expect(useGameStore.getState().isAdvancing).toBe(false);
    expect(useGameStore.getState().advanceError).toContain('本次推进没有完成');
    useGameStore.getState().dismissAdvanceError();
    expect(useGameStore.getState().advanceError).toBeNull();
    consoleError.mockRestore();
  });

  it('queues only favorite-team achievements and keeps batch advancement consistent', async () => {
    // Learn which clubs actually achieve something on this seed before picking
    // a favorite. Choosing one up front — the old code took teamBases[0] — makes
    // the filtering assertions vacuous whenever that club goes trophyless,
    // which is ordinary rather than exceptional.
    await completeAdvance(useGameStore.getState().advanceUntil('season_end'));
    await completeAdvance(useGameStore.getState().advanceWindow());
    const seasonAchievements = useGameStore.getState().world!.achievements;
    expect(seasonAchievements.length).toBeGreaterThan(0);
    const followed = seasonAchievements.find(achievement => achievement.teamId != null);
    expect(followed).toBeDefined();
    const favoriteTeamId = followed!.teamId!;

    // Replay the same seed with that club followed. Achievements are granted
    // only at season_end windows, so the batch run below spans exactly the same
    // stretch of calendar as advanceUntil + advanceWindow.
    await startOnFirstMatchday(20260716);
    useGameStore.getState().setFavoriteTeams([favoriteTeamId]);

    await completeAdvance(useGameStore.getState().advanceUntil('season_end'));
    expect(useGameStore.getState().getCurrentWindow()?.type).toBe('season_end');
    await completeAdvance(useGameStore.getState().advanceWindow());

    const singleNotifications = useGameStore.getState().newAchievements;
    expect(useGameStore.getState().world!.achievements.length).toBeGreaterThan(singleNotifications.length);
    expect(singleNotifications.length).toBeGreaterThan(0);
    expect(singleNotifications.every(achievement => achievement.teamId === favoriteTeamId)).toBe(true);

    await startOnFirstMatchday(20260716);
    useGameStore.getState().setFavoriteTeams([favoriteTeamId]);
    await completeAdvance(useGameStore.getState().batchAdvance(60));

    const batchNotifications = useGameStore.getState().newAchievements;
    expect(batchNotifications.map(achievement => achievement.id)).toEqual(
      singleNotifications.map(achievement => achievement.id),
    );
    expect(batchNotifications.every(achievement => achievement.teamId === favoriteTeamId)).toBe(true);
  });

  it('keeps world achievements without global toast spam when no team is followed', async () => {
    await completeAdvance(useGameStore.getState().batchAdvance(60));

    expect(useGameStore.getState().world!.achievements.length).toBeGreaterThan(0);
    expect(useGameStore.getState().newAchievements).toEqual([]);
  });

  it('skips through the real season boundary and retains complete generated history', async () => {
    const initialWorld = useGameStore.getState().world!;
    const startingSeason = initialWorld.seasonState.seasonNumber;
    const startingHistory = initialWorld.honorHistory.length;

    const skipped = await completeAdvance(useGameStore.getState().skipCurrentSeason());
    const state = useGameStore.getState();
    const world = state.world!;

    expect(skipped).toBe(true);
    expect(world.seasonState.seasonNumber).toBe(startingSeason + 1);
    expect(world.seasonState.currentWindowIndex).toBe(0);
    expect(world.seasonState.calendar[0].completed).toBe(false);
    expect(world.honorHistory.length).toBeGreaterThan(startingHistory);
    expect(world.honorHistory.at(-1)?.seasonNumber).toBe(startingSeason);
    expect(Object.values(world.playerStatsHistory).some(rows => (
      rows.some(row => row.season === startingSeason && (row.minutesPlayed ?? 0) > 0)
    ))).toBe(true);
    expect(state.lastWorldResponse).toMatchObject({
      mode: 'skip_season',
      seasonChanged: true,
      fromSeason: startingSeason,
      nextSeason: startingSeason + 1,
    });
    expect(state.lastWorldResponse?.completedMatches).toBeGreaterThan(0);
    expect(state.lastResults.length).toBeGreaterThan(0);
    expect(state.advanceTick).toBe(1);
  });

  it('clears transient universe state for a new game and a full reset', async () => {
    const achievement = {
      id: 'test-achievement',
      title: '测试成就',
      description: '不应进入新宇宙',
      seasonNumber: 1,
    };
    useGameStore.setState({
      advanceTick: 8,
      favoriteTeamId: 'old-team',
      favoriteTeamIds: ['old-team'],
      narrativeMemory: [{
        arcKey: 'old-arc',
        fingerprint: 'old-fingerprint',
        lastChangedAt: 1,
        lastSelectedAt: 1,
      }],
      starredFixtureIds: ['old-fixture'],
      newAchievements: [achievement],
    });

    await startOnFirstMatchday(20260809);
    expect(useGameStore.getState()).toMatchObject({
      advanceTick: 0,
      favoriteTeamId: null,
      favoriteTeamIds: [],
      narrativeMemory: [],
      starredFixtureIds: [],
      newAchievements: [],
    });

    useGameStore.setState({
      advanceTick: 3,
      narrativeMemory: [{
        arcKey: 'another-arc',
        fingerprint: 'another-fingerprint',
        lastChangedAt: 2,
        lastSelectedAt: 2,
      }],
      starredFixtureIds: ['another-fixture'],
      newAchievements: [achievement],
    });
    useGameStore.getState().resetGame();
    expect(useGameStore.getState()).toMatchObject({
      world: null,
      initialized: false,
      advanceTick: 0,
      narrativeMemory: [],
      starredFixtureIds: [],
      newAchievements: [],
    });
  });

  describe('推进锁', () => {
    beforeEach(() => {
      midAdvance.afterWindow = 0;
      midAdvance.calls = 0;
      midAdvance.write = null;
      __resetSaveRecoveryForTests();
    });

    afterEach(() => {
      midAdvance.write = null;
    });

    it('推进期间所有写 world 的入口都拿不到世界，推进照常提交', async () => {
      const before = useGameStore.getState().world!;
      const [champion, relegated] = Object.keys(before.teamBases);
      const fixtureId = before.seasonState.calendar[before.seasonState.currentWindowIndex].fixtures[0]?.id;
      // 解雇教练只对关注球队开放，先关注上，否则这条断言会因为权限检查而空转。
      useGameStore.getState().setFavoriteTeams([champion]);

      const advance = useGameStore.getState().advanceWindow();
      const state = useGameStore.getState();
      state.setPrediction(champion, relegated);
      state.useGodHand(champion, 'boost');
      state.fireCoach(champion);
      if (fixtureId) state.setObservationJudgment(fixtureId, 'goals', 'over-2');
      state.cancelObservationJudgment();
      state.acceptIncomingOffer('missing');
      state.rejectIncomingOffer('missing');
      state.counterIncomingOffer('missing');
      state.bidForOutgoingTarget('missing', 1);
      state.signFromFreeAgentPool('missing');
      state.closeTransferWindow(false);
      expect(state.trimStorage()).toBeNull();

      expect(useGameStore.getState().world).toBe(before);
      expect(await completeAdvance(advance)).toBe(true);
      const after = useGameStore.getState();
      expect(after.world).not.toBe(before);
      expect(after.world!.prediction).toBeUndefined();
      expect(after.world!.godHandUsed).toBeFalsy();
      expect(after.advanceError).toBeNull();

      // 锁只管推进期间：推进一结束，写入恢复正常。
      after.setPrediction(champion, relegated);
      expect(useGameStore.getState().world!.prediction).toEqual({ champion, relegated });
    });

    it('批量推进循环中途的写入被拒绝，结果与无人写入时逐字一致', async () => {
      await completeAdvance(useGameStore.getState().batchAdvance(12));
      const baseline = JSON.stringify(useGameStore.getState().world);

      await startOnFirstMatchday(20260716);
      const [champion, relegated] = Object.keys(useGameStore.getState().world!.teamBases);
      midAdvance.afterWindow = 3;
      midAdvance.write = () => useGameStore.getState().setPrediction(champion, relegated);

      const completed = await completeAdvance(useGameStore.getState().batchAdvance(12));

      expect(midAdvance.calls).toBeGreaterThanOrEqual(3);
      expect(completed).toBe(true);
      const state = useGameStore.getState();
      expect(state.world!.prediction).toBeUndefined();
      expect(state.advanceError).toBeNull();
      expect(JSON.stringify(state.world)).toBe(baseline);
    });

    it('推进期间重置后旧任务不回写，也不留下空壳存档', async () => {
      const advance = useGameStore.getState().advanceWindow();
      useGameStore.getState().resetGame();
      const completed = await completeAdvance(advance);

      expect(completed).toBe(false);
      const state = useGameStore.getState();
      expect(state.world).toBeNull();
      expect(state.initialized).toBe(false);
      expect(state.isAdvancing).toBe(false);
      expect(state.advanceError).toBeNull();
      __flushCompressedStorageForTests();
      expect(compressedStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();
      expect(localStorage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    });

    it('推进期间开新局后旧任务不回写新局', async () => {
      const advance = useGameStore.getState().advanceWindow();
      await useGameStore.getState().newGame(424242);
      const fresh = useGameStore.getState().world!;
      const completed = await completeAdvance(advance);

      expect(completed).toBe(false);
      expect(useGameStore.getState().world).toBe(fresh);
      expect(useGameStore.getState().world!.seed).toBe(424242);
      expect(useGameStore.getState().isAdvancing).toBe(false);
      expect(useGameStore.getState().advanceError).toBe(ADVANCE_STALE_MESSAGE);
    });
  });
});

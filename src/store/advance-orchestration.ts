import type { Achievement } from '../engine/achievements';
import {
  appendObserverSeasonTrajectory,
  buildObserverSeasonTrajectory,
} from '../engine/observation/season-trajectory';
import { settleObservationJudgment, type ObservationSettlement } from '../engine/observation/judgment';
import { buildObservationTheme, type ObservationThemePreference } from '../engine/observation/observation-theme';
import type { AdvanceWindowOutcome, AdvanceWorldResponse } from '../engine/observation/world-response';
import { advanceNarrativeMemory } from '../engine/observation/narrative-director';
import type { NarrativeMemoryEntry } from '../engine/observation/narrative-types';
import {
  executeCurrentWindow,
  type GameWorld,
  type NewsItem,
} from '../engine/season/season-manager';
import { getCurrentWindow } from '../engine/season/world-selectors';
import type { MatchResult } from '../types/match';
import type { GameStore } from './game-store';

export interface AdvanceCompletion {
  previousWorld: GameWorld;
  world: GameWorld;
  favoriteTeamIds: string[];
  lastResults: MatchResult[];
  lastNews: NewsItem[];
  lastObservationSettlements: ObservationSettlement[];
  lastWorldResponse: AdvanceWorldResponse | null;
}

interface AdvanceQueueState {
  advanceTick: number;
  newAchievements: Achievement[];
  narrativeMemory: NarrativeMemoryEntry[];
}

export interface CompletedAdvanceState {
  world: GameWorld;
  lastResults: MatchResult[];
  lastNews: NewsItem[];
  lastObservationSettlements: ObservationSettlement[];
  lastWorldResponse: AdvanceWorldResponse | null;
  isAdvancing: false;
  advanceTick: number;
  newAchievements: Achievement[];
  narrativeMemory: NarrativeMemoryEntry[];
}

function getAchievementNotifications(
  previousWorld: GameWorld,
  world: GameWorld,
  favoriteTeamIds: string[],
): Achievement[] {
  const previousIds = new Set((previousWorld.achievements ?? []).map(achievement => achievement.id));
  const favoriteIds = new Set(favoriteTeamIds);
  return (world.achievements ?? []).filter(achievement => (
    !previousIds.has(achievement.id)
    && (achievement.teamId == null || favoriteIds.has(achievement.teamId))
  ));
}

export function buildAdvanceCompletionState(
  state: AdvanceQueueState,
  completion: AdvanceCompletion,
): CompletedAdvanceState {
  const queuedIds = new Set(state.newAchievements.map(achievement => achievement.id));
  const newAchievements = getAchievementNotifications(
    completion.previousWorld,
    completion.world,
    completion.favoriteTeamIds,
  ).filter(achievement => !queuedIds.has(achievement.id));

  return {
    world: completion.world,
    lastResults: completion.lastResults,
    lastNews: completion.lastNews,
    lastObservationSettlements: completion.lastObservationSettlements,
    lastWorldResponse: completion.lastWorldResponse,
    isAdvancing: false,
    advanceTick: state.advanceTick + 1,
    newAchievements: [...state.newAchievements, ...newAchievements],
    narrativeMemory: advanceNarrativeMemory(
      state.narrativeMemory,
      completion.lastWorldResponse?.narrative,
      completion.world.totalElapsedWindows ?? 0,
    ),
  };
}

/**
 * 推进期间有别的操作换掉了 `world`（转会、上帝之手、重置、新局……）。这次推进的结果是按
 * 旧快照算出来的，直接提交会把那些改动悄悄盖回去，所以整次推进作废：玩家刚做的操作保留，
 * 推进锁放开，提示他重新推进。
 */
export const ADVANCE_STALE_MESSAGE = '推进期间存档被重置或换成了新局，本次推进已取消，当前存档保持不变。';

type AdvanceSet = (partial: Partial<GameStore> | ((state: GameStore) => Partial<GameStore>)) => void;

/**
 * 推进的唯一提交口。推进函数在 `await` 之前就抓了 `world` 快照，批量推进和跳季还会在循环里
 * 让出事件循环。期间写 `world` 的入口已经在 store 侧被推进锁挡住（`writableWorld`），所以走到
 * 这里身份对不上只剩整局替换：重置或开新局。这份结果是按旧快照算出来的，直接提交会把玩家刚
 * 开的局盖回去，所以身份对不上就整次推进作废：新局保留，锁放开，提示重新推进。
 */
export function commitAdvance(
  set: AdvanceSet,
  get: () => GameStore,
  completion: AdvanceCompletion,
): boolean {
  const currentWorld = get().world;
  if (currentWorld !== completion.previousWorld) {
    // 重置之后已经没有世界可保护：锁由 resetGame 放开，这里再 set 只会往欢迎页留一条
    // 没人看的提示，并触发一次持久化写入，把刚清掉的存档位置写回一份空壳。
    if (currentWorld) set({ isAdvancing: false, advanceError: ADVANCE_STALE_MESSAGE });
    return false;
  }
  set(state => buildAdvanceCompletionState(state, completion));
  return true;
}

export function executeWindowWithObservationSettlement(
  world: GameWorld,
  favoriteTeamIds: string[],
  observationThemePreference: ObservationThemePreference,
  favoritePlayerIds: string[] = [],
) {
  const currentWindow = getCurrentWindow(world);
  if (!currentWindow) throw new Error('当前没有可推进的比赛窗口');
  const seasonNumber = world.seasonState.seasonNumber;
  const windowIndex = world.seasonState.currentWindowIndex;
  const primaryTeamId = favoriteTeamIds[0];
  const observationTheme = currentWindow.type === 'season_end' && primaryTeamId
    ? buildObservationTheme(world, primaryTeamId, observationThemePreference)
    : null;
  const seasonTrajectory = currentWindow.type === 'season_end' && primaryTeamId
    ? buildObserverSeasonTrajectory(world, primaryTeamId, observationTheme)
    : null;
  const result = executeCurrentWindow(world, { favoriteTeamIds, favoritePlayerIds });
  const settlement = settleObservationJudgment(
    result.world.observationRecord,
    result.world.pendingObservationJudgment,
    result.results,
  );
  const observationSettlements = settlement.settlements;
  const outcome: AdvanceWindowOutcome = {
    seasonNumber,
    windowIndex,
    windowLabel: currentWindow.label,
    results: result.results,
    news: result.news,
    observationSettlements,
  };
  const settledWorld = observationSettlements.length > 0
    ? {
        ...result.world,
        pendingObservationJudgment: settlement.pending,
        observationRecord: settlement.record,
      }
    : result.world;

  return {
    ...result,
    observationSettlements,
    outcome,
    world: appendObserverSeasonTrajectory(settledWorld, seasonTrajectory),
  };
}

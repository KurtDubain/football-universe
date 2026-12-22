import { useState } from 'react';
import { compressToUTF16 } from 'lz-string';
import type { GameWorld } from '../engine/season/season-manager';
import {
  MATCH_HISTORY_SEASONS,
  PLAYER_AWARDS_SEASONS,
  PLAYER_STATS_HISTORY_SEASONS,
  TEAM_SEASON_RECORDS_PER_TEAM,
  TRANSFER_HISTORY_SEASONS,
} from '../engine/season/storage-limits';
import {
  MAX_ACTIVE_STORYLINES,
  MAX_STORYLINE_COOLDOWNS,
  MAX_STORYLINE_HISTORY,
} from '../engine/season/storylines';
import { OBSERVER_SEASON_TRAJECTORY_LIMIT } from '../engine/observation/season-trajectory';
import { WORLD_CUP_EDITION_HISTORY_LIMIT } from '../engine/cups/world-cup-host';
import { measureWorldSaveSize, type SaveSizeReport } from '../store/save-size';

/**
 * What the save is actually made of.
 *
 * The settings page used to show a single size number, which tells a player
 * nothing about what to trim. This panel breaks the save down by category and
 * states the caps that already exist — every number here is read from the
 * engine's own constants, so it cannot drift from what `enforceStorageLimits`
 * really does. Nothing on this page changes a cap; it only reports them.
 *
 * Measuring serialises and compresses the whole world, so it never runs on
 * render: the reader asks for it, sees "计算中", and only then pays the cost.
 */

type Phase = 'idle' | 'computing' | 'ready' | 'error';

const CATEGORY_LABELS: Record<string, string> = {
  seasonState: '赛季状态（赛历与积分榜）',
  currentResultCore: '本季赛果',
  currentEvents: '本季比赛事件',
  matchdaySnapshots: '出场阵容快照',
  playerHistory: '球员赛季数据',
  matchHistory: '交手记录',
  squads: '阵容',
  coaches: '教练',
  honorsAndTrophies: '荣誉与奖杯',
  transfers: '转会记录',
  finances: '财政账本',
  awards: '球员奖项',
  forecastsAndPredictions: '预测与观察',
  seasonBuffs: '赛季加成',
  storylines: '故事线',
  news: '新闻日志',
};

const COUNT_LABELS: Record<keyof SaveSizeReport['counts'], string> = {
  completedResults: '已完成比赛',
  eventRows: '比赛事件行',
  matchdaySnapshots: '出场阵容快照',
  playerHistoryRows: '球员赛季数据行',
  matchHistorySeasons: '交手记录赛季',
  transferHistorySeasons: '转会记录赛季',
  honorSeasons: '荣誉赛季',
  coaches: '教练',
  activeStorylines: '进行中故事线',
  completedStorylines: '已完结故事线',
  observerSeasonTrajectories: '观察轨迹',
};

const TRIM_RULES: readonly string[] = [
  `交手记录只保留最近 ${MATCH_HISTORY_SEASONS} 个赛季`,
  `转会记录只保留最近 ${TRANSFER_HISTORY_SEASONS} 个赛季`,
  `球员奖项只保留最近 ${PLAYER_AWARDS_SEASONS} 个赛季`,
  `球队赛季战绩每队最多 ${TEAM_SEASON_RECORDS_PER_TEAM} 条`,
  `球员赛季数据只保留最近 ${PLAYER_STATS_HISTORY_SEASONS} 个赛季`,
  `故事线：进行中最多 ${MAX_ACTIVE_STORYLINES} 条、冷却最多 ${MAX_STORYLINE_COOLDOWNS} 条、历史最多 ${MAX_STORYLINE_HISTORY} 条`,
  `观察轨迹最多 ${OBSERVER_SEASON_TRAJECTORY_LIMIT} 条`,
  `环球冠军杯届次最多 ${WORLD_CUP_EDITION_HISTORY_LIMIT} 条`,
];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export default function SaveCompositionPanel({ world }: { world: GameWorld }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [report, setReport] = useState<SaveSizeReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const measure = () => {
    setPhase('computing');
    setError(null);
    // Yield once so "计算中" reaches the screen before the serialise-and-compress
    // pass blocks the main thread on a long save.
    window.setTimeout(() => {
      try {
        setReport(measureWorldSaveSize(world, 'settings', compressToUTF16));
        setPhase('ready');
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '计算失败');
        setPhase('error');
      }
    }, 0);
  };

  const isOpen = phase !== 'idle';
  const categories = report
    ? Object.entries(report.categories).sort((a, b) => b[1].compressedBytes - a[1].compressedBytes)
    : [];

  return (
    <div data-testid="save-composition" className="mt-3 border-t border-slate-700/60 pt-3">
      <button
        type="button"
        data-testid="save-composition-toggle"
        aria-expanded={isOpen}
        aria-controls="save-composition-body"
        onClick={() => {
          if (isOpen) {
            setPhase('idle');
            return;
          }
          if (report) setPhase('ready');
          else measure();
        }}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-slate-700 px-4 py-2 text-left text-sm text-slate-200 transition-colors hover:bg-slate-600"
      >
        <span>
          存档构成
          <span className="block text-[10px] text-slate-500">各类占用、条目数与裁剪规则</span>
        </span>
        <span aria-hidden="true" className="text-xs text-slate-500">{isOpen ? '▼' : '▶'}</span>
      </button>

      {isOpen && (
        <div id="save-composition-body" className="mt-2 space-y-3">
          {phase === 'computing' && (
            <p role="status" aria-live="polite" className="text-xs text-slate-400">
              计算中… 大存档需要几秒。
            </p>
          )}

          {phase === 'error' && (
            <p role="status" aria-live="polite" className="text-xs text-red-300">
              无法计算存档构成：{error}
            </p>
          )}

          {phase === 'ready' && report && (
            <div data-testid="save-composition-report" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="text-slate-400">
                  第 {report.season} 赛季 · 压缩后{' '}
                  <span className="font-semibold text-slate-200">{formatBytes(report.total.compressedBytes)}</span>
                  <span className="text-slate-500">（原始 JSON {formatBytes(report.total.rawBytes)}）</span>
                </span>
                <button
                  type="button"
                  onClick={measure}
                  className="min-h-8 cursor-pointer text-[11px] text-blue-400 hover:text-blue-300"
                >
                  重新计算
                </button>
              </div>

              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold text-slate-400">各类占用</h4>
                <ul className="space-y-1">
                  {categories.map(([key, metric]) => {
                    const share = report.total.compressedBytes > 0
                      ? Math.min(100, Math.round((metric.compressedBytes / report.total.compressedBytes) * 100))
                      : 0;
                    return (
                      <li key={key} className="text-[11px]">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-slate-300">{CATEGORY_LABELS[key] ?? key}</span>
                          <span className="tabular-nums text-slate-400">{formatBytes(metric.compressedBytes)}</span>
                        </div>
                        <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-slate-700">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${share}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                  各项之和不会正好等于总大小：总大小还包含存档信封与上面没有单列的字段。
                </p>
              </div>

              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold text-slate-400">条目数</h4>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] sm:grid-cols-3">
                  {(Object.keys(COUNT_LABELS) as Array<keyof SaveSizeReport['counts']>).map(key => (
                    <div key={key} className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500">{COUNT_LABELS[key]}</dt>
                      <dd className="tabular-nums text-slate-300">{report.counts[key]}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold text-slate-400">裁剪规则</h4>
                <ul className="space-y-0.5 text-[11px] leading-relaxed text-slate-400">
                  {TRIM_RULES.map(rule => <li key={rule}>· {rule}</li>)}
                </ul>
                <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                  裁剪在每个赛季边界执行一次；这里只是说明，不会改动任何上限。
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

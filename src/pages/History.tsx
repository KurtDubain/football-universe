import { useState, useMemo } from 'react';
import { useUiSessionState } from '../app/ui-session-state';
import WorldProgressEmptyState from '../components/WorldProgressEmptyState';
import { Link } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { getTeamName, getCoachName } from '../utils/format';
import { formatMoney } from '../engine/economy/finance';
import SeasonReview from '../components/SeasonReview';
import AchievementHall from '../components/AchievementHall';
import InfoHint from '../components/InfoHint';
import { MATCH_HISTORY_SEASONS } from '../engine/season/storage-limits';
import type { GameWorld, GodHandIntervention } from '../engine/season/season-manager';
import { PageHeader, PageShell, SegmentedControl } from '../components/ui';
import { rankClubCoefficients } from '../engine/rankings/club-coefficient';
import { getObservationThemeLabel } from '../engine/observation/observation-theme';
import { describeObserverImpression } from '../engine/observation/season-archive';
import {
  buildSeasonHistorySummary,
  type SeasonHistoryEvent,
  type SeasonHistorySummary,
} from '../engine/history/season-history-summary';
import { Icon, type IconName } from '../components/Icon';
import { continentalCupConfig } from '../config/competitions';
import {
  bestRate,
  flattenSeasonRecords,
  type RecordHolder,
  type RecordResult,
} from '../engine/history/season-records';

export default function History() {
  const world = useGameStore((s) => s.world);
  const favoriteTeamIds = useGameStore((s) => s.favoriteTeamIds);

  if (!world) return <div className="text-slate-400">正在加载...</div>;
  return <HistoryContent world={world} favoriteTeamIds={favoriteTeamIds} />;
}

function HistoryContent({ world, favoriteTeamIds }: { world: GameWorld; favoriteTeamIds: string[] }) {
  const [expandedSeason, setExpandedSeason] = useState<number | null>(null);
  const [expandedCoefficient, setExpandedCoefficient] = useState<string | null>(null);
  const [detailedSeason, setDetailedSeason] = useState<number | null>(null);
  const [seasonRange, setSeasonRange] = useUiSessionState<'recent10' | 'recent40' | 'all'>('ui.history.range', 'recent10');
  const [tab, setTab] = useUiSessionState<'seasons' | 'coefficient' | 'records' | 'coaches' | 'hall'>('ui.history.tab', 'seasons');

  const honors = world.honorHistory;

  // All-time trophy leaders.
  // 此前在渲染体里直接构建 + 排序，每次无关的 state 变更（切 tab、改赛季范围）
  // 都会重跑一遍；同文件其他派生都用了 useMemo，这两处是遗漏。
  const trophyCounts = useMemo(() => {
    const rows: { teamId: string; name: string; count: number; color: string }[] = [];
    for (const [teamId, trophies] of Object.entries(world.teamTrophies)) {
      if (trophies.length > 0) {
        rows.push({
          teamId,
          name: getTeamName(teamId, world.teamBases),
          count: trophies.length,
          color: world.teamBases[teamId]?.color ?? '#666',
        });
      }
    }
    rows.sort((a, b) => b.count - a.count);
    return rows;
  }, [world.teamTrophies, world.teamBases]);

  // Phase H — wealth leaderboard (current cash by team).
  // Cash CAN go negative — separate richest / poorest views.
  const wealthRanking = useMemo(() => {
    const rows: { teamId: string; name: string; cash: number; color: string }[] = [];
    for (const [teamId, fin] of Object.entries(world.teamFinances ?? {})) {
      rows.push({
        teamId,
        name: getTeamName(teamId, world.teamBases),
        cash: fin.cash,
        color: world.teamBases[teamId]?.color ?? '#666',
      });
    }
    rows.sort((a, b) => b.cash - a.cash);
    return rows;
  }, [world.teamFinances, world.teamBases]);

  const coefficientRanking = useMemo(
    () => rankClubCoefficients(world.teamBases, world.teamSeasonRecords),
    [world.teamBases, world.teamSeasonRecords],
  );
  const currentSeasonNumber = world.seasonState.seasonNumber;
  const nextContinentalSeason = currentSeasonNumber <= continentalCupConfig.firstSeason
    ? continentalCupConfig.firstSeason
    : continentalCupConfig.firstSeason
      + Math.ceil(
        (currentSeasonNumber - continentalCupConfig.firstSeason) / continentalCupConfig.interval,
      ) * continentalCupConfig.interval;
  const expandedSummary = useMemo(
    () => expandedSeason === null ? null : buildSeasonHistorySummary(world, expandedSeason),
    [expandedSeason, world],
  );
  const visibleHonors = useMemo(() => {
    if (seasonRange === 'all') return honors;
    return honors.slice(seasonRange === 'recent40' ? -40 : -10);
  }, [honors, seasonRange]);

  // Fun records computed from season records.
  // All four competitive records use per-match rates so the 30-round top flight
  // and the 14-round lower tiers compete fairly, and every tie is preserved.
  const funRecords = useMemo(() => {
    if (honors.length === 0) return null;

    const allRecords = flattenSeasonRecords(
      world.teamSeasonRecords,
      tid => getTeamName(tid, world.teamBases),
    );
    if (allRecords.length === 0) return null;

    const pointsPerMatch = bestRate(allRecords, r => r.leaguePoints, 'max');
    const goalsPerMatch = bestRate(allRecords, r => r.leagueGF, 'max');
    const concededPerMatch = bestRate(allRecords, r => r.leagueGA, 'min');

    // Consecutive champions (same team winning L1 in a row)
    let maxConsec = 0, consecTeam = '', consecFrom = 0;
    let curConsec = 0, curTeam = '';
    for (const h of honors) {
      if (h.league1Champion === curTeam) {
        curConsec++;
      } else {
        curTeam = h.league1Champion;
        curConsec = 1;
      }
      if (curConsec > maxConsec) {
        maxConsec = curConsec;
        consecTeam = curTeam;
        consecFrom = h.seasonNumber - curConsec + 1;
      }
    }

    // Most coach changes in a season
    const mostChanges = honors.reduce((b, h) => h.coachChanges.length > (b?.coachChanges.length ?? 0) ? h : b, honors[0]);

    // Total goals across all seasons
    const totalGoals = allRecords.reduce((s, r) => s + r.leagueGF, 0);
    const totalMatches = allRecords.reduce((s, r) => s + r.leaguePlayed, 0) / 2;

    return {
      pointsPerMatch, goalsPerMatch, concededPerMatch,
      maxConsec, consecTeam, consecFrom,
      mostChanges,
      totalGoals, totalMatches,
      totalSeasons: honors.length,
    };
  }, [honors, world.teamSeasonRecords, world.teamBases]);

  // Coach career stats
  const coachStats = useMemo(() => {
    return Object.entries(world.coachCareers)
      .map(([coachId, career]) => {
        const base = world.coachBases[coachId];
        if (!base) return null;
        const trophies = world.coachTrophies[coachId] ?? [];
        const teamsManaged = new Set(career.map(c => c.teamId)).size;
        const totalSeasons = career.reduce((s, c) => s + ((c.toSeason ?? world.seasonState.seasonNumber) - c.fromSeason + 1), 0);
        const firedCount = career.filter(c => c.fired).length;
        return { coachId, name: base.name, rating: base.rating, trophies: trophies.length, teamsManaged, totalSeasons, firedCount };
      })
      .filter(Boolean)
      .sort((a, b) => b!.trophies - a!.trophies);
  }, [world.coachCareers, world.coachBases, world.coachTrophies, world.seasonState.seasonNumber]);

  const tabs = [
    { key: 'seasons' as const, label: '赛季历史' },
    { key: 'coefficient' as const, label: '俱乐部积分' },
    { key: 'records' as const, label: '趣味数据' },
    { key: 'hall' as const, label: '荣誉殿堂' },
    { key: 'coaches' as const, label: '名帅殿堂' },
  ];

  return (
    <PageShell width="standard" className="tabular-nums">
      <PageHeader
        title="历史荣誉"
        actions={(
          <SegmentedControl
            value={tab}
            onChange={setTab}
            ariaLabel="历史荣誉分类"
            stretch
            scrollable
            options={tabs.map(t => ({ value: t.key, label: t.label }))}
          />
        )}
      />

      {/* Trophy leaderboard */}
      {tab === 'hall' && trophyCounts.length > 0 && (
        <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">历史奖杯榜</h3>
          <div className="space-y-1.5">
            {trophyCounts.slice(0, 10).map((t, i) => (
              <div key={t.teamId} className="flex items-center gap-2">
                <span className={`w-5 text-center text-xs font-bold ${i === 0 ? 'text-amber-400' : i === 1 ? 'text-slate-300' : i === 2 ? 'text-amber-700' : 'text-slate-500'}`}>{i + 1}</span>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                <Link to={`/team/${t.teamId}`} className="text-sm text-slate-200 hover:text-blue-400 flex-1 truncate" title={t.name}>{t.name}</Link>
                <span className="text-sm font-bold text-amber-400">{t.count}</span>
                <span className="text-[10px] text-slate-500">座</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Current cash belongs to the statistics view. */}
      {tab === 'records' && wealthRanking.length > 0 && (
        <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">财富榜</h3>
            <span className="text-[10px] text-slate-600">当前现金</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
            {/* Richest 5 */}
            <div className="space-y-1.5">
              <div className="text-[10px] text-emerald-400/80 uppercase tracking-wider mb-1">最富有</div>
              {wealthRanking.slice(0, 5).map((t, i) => (
                <div key={t.teamId} className="flex items-center gap-2">
                  <span className={`w-5 text-center text-xs font-bold ${i === 0 ? 'text-emerald-400' : 'text-slate-500'}`}>{i + 1}</span>
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                  <Link to={`/team/${t.teamId}`} className="text-sm text-slate-200 hover:text-blue-400 flex-1 truncate" title={t.name}>{t.name}</Link>
                  <span className="text-sm font-bold text-emerald-300">{formatMoney(t.cash)}</span>
                </div>
              ))}
            </div>
            {/* Poorest 5 (only show if any have negative cash, OR show bottom 5) */}
            <div className="space-y-1.5">
              <div className="text-[10px] text-slate-400 uppercase tracking-wider mb-1">
                {wealthRanking.some(team => team.cash < 0) ? '财政告急' : '现金榜末位'}
              </div>
              {(() => {
                const slice = wealthRanking.slice(-5).reverse();
                return slice.map((t, i) => {
                  const tone = t.cash < 0 ? 'text-red-300' : t.cash < 10 ? 'text-amber-300' : 'text-slate-400';
                  return (
                    <div key={t.teamId} className="flex items-center gap-2">
                      <span className="w-5 text-center text-xs font-bold text-slate-500">{wealthRanking.length - i}</span>
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                      <Link to={`/team/${t.teamId}`} className="text-sm text-slate-200 hover:text-blue-400 flex-1 truncate" title={t.name}>{t.name}</Link>
                      <span className={`text-sm font-bold ${tone}`}>{formatMoney(t.cash)}</span>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ═══ Tab: 赛季历史 ═══ */}
      {tab === 'seasons' && (
        <>
          {(world.godHandHistory ?? []).length > 0 && (
            <section className="overflow-hidden rounded-lg border border-purple-800/40 bg-slate-800" data-testid="intervention-history">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 px-4 py-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">命运干预档案</h3>
                  <p className="mt-1 text-[11px] text-slate-500">这些赛季曾由观察者永久改写球队基础能力。</p>
                </div>
                <span className="text-[11px] text-purple-300">共 {(world.godHandHistory ?? []).length} 次</span>
              </div>
              <div className="divide-y divide-slate-700/60">
                {[...(world.godHandHistory ?? [])].reverse().slice(0, 8).map(intervention => (
                  <div key={intervention.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[4rem_minmax(8rem,1fr)_minmax(12rem,auto)] sm:items-center">
                    <span className="text-xs font-semibold text-purple-300">S{intervention.season}</span>
                    <Link to={`/team/${intervention.teamId}`} className="min-w-0 text-sm font-medium text-slate-200 hover:text-emerald-300">
                      {getTeamName(intervention.teamId, world.teamBases)}
                      <span className="ml-2 text-[11px] font-normal text-slate-500">{intervention.type === 'boost' ? '获得祝福' : '遭遇厄运'}</span>
                    </Link>
                    <span className="col-span-2 text-[11px] text-slate-500 sm:col-span-1 sm:text-right">
                      {intervention.effects.map(effect => `${godHandFieldLabel(effect.field)} ${formatDelta(effect.after - effect.before)}`).join(' · ')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(world.achievements ?? []).length > 0 && (
            <AchievementHall
              achievements={world.achievements ?? []}
              followedTeamIds={favoriteTeamIds}
              teamBases={world.teamBases}
            />
          )}

          {honors.length === 0 ? (
            <WorldProgressEmptyState
              world={world}
              title="首卷历史正在书写"
              description="完成首个赛季后，冠军、赛季故事与观察判断会在这里形成正式档案。"
              actionLabel="返回本季总览"
              actionTo="/"
            />
          ) : (
            <>
              {honors.length > 10 && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-y border-slate-700/60 py-2">
                  <div className="text-[11px] text-slate-500">
                    当前显示 {visibleHonors.length}/{honors.length} 个赛季
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-slate-400">
                    <span>历史范围</span>
                    <select
                      data-testid="season-history-range"
                      value={seasonRange}
                      onChange={(event) => {
                        setSeasonRange(event.target.value as typeof seasonRange);
                        setExpandedSeason(null);
                        setDetailedSeason(null);
                      }}
                      className="min-h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-xs text-slate-200"
                    >
                      <option value="recent10">最近 10 季</option>
                      <option value="recent40">最近 40 季</option>
                      <option value="all">全部赛季</option>
                    </select>
                  </label>
                </div>
              )}
              <div className="space-y-3">
              {[...visibleHonors].reverse().map((record) => {
                const isExpanded = expandedSeason === record.seasonNumber;
                const observerTrajectory = (world.observerSeasonTrajectories ?? [])
                  .find(entry => entry.seasonNumber === record.seasonNumber);
                const observerRecord = observerTrajectory
                  ? world.teamSeasonRecords[observerTrajectory.teamId]
                    ?.find(entry => entry.seasonNumber === record.seasonNumber)
                  : undefined;
                const observerImpression = observerTrajectory
                  ? describeObserverImpression(observerTrajectory.judgment)
                  : undefined;
                const storyCount = (world.storylineHistory ?? [])
                  .filter(storyline => storyline.seasonNumber === record.seasonNumber)
                  .length;
                return (
                  <div
                    key={record.seasonNumber}
                    data-testid="season-history-row"
                    className="overflow-hidden rounded-lg border border-slate-700 bg-slate-800"
                  >
                    <button
                      data-testid="season-history-toggle"
                      onClick={() => {
                        setExpandedSeason(isExpanded ? null : record.seasonNumber);
                        setDetailedSeason(null);
                      }}
                      aria-expanded={isExpanded}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-slate-700/30 transition-colors cursor-pointer text-left"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-sm font-bold text-slate-100">第{record.seasonNumber}赛季</span>
                        <span className="text-xs text-amber-400">冠军: {getTeamName(record.league1Champion, world.teamBases)}</span>
                        {observerTrajectory && observerRecord && (
                          <span
                            className="text-[11px] text-emerald-300"
                            title={`主要观察：${getTeamName(observerTrajectory.teamId, world.teamBases)}`}
                          >
                            观察：{world.teamBases[observerTrajectory.teamId]?.shortName ?? getTeamName(observerTrajectory.teamId, world.teamBases)}
                            {' '}第{observerRecord.leaguePosition}
                          </span>
                        )}
                        {observerTrajectory?.theme && (
                          <span className="shrink-0 whitespace-nowrap rounded bg-emerald-950/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            主题：{getObservationThemeLabel(observerTrajectory.theme.type)}
                          </span>
                        )}
                        {observerImpression && (
                          <span className="shrink-0 whitespace-nowrap text-[10px] text-sky-300">
                            {observerImpression.label}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {storyCount > 0 && (
                          <span className="shrink-0 whitespace-nowrap rounded bg-emerald-950/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            {storyCount}条故事
                          </span>
                        )}
                        {record.worldCupWinner && <span className="text-[10px] bg-sky-900/50 text-sky-400 px-1.5 py-0.5 rounded">环球冠军杯</span>}
                        {record.worldCupHostId && <span className="rounded bg-emerald-950/70 px-1.5 py-0.5 text-[10px] text-emerald-300">主办：{getTeamName(record.worldCupHostId, world.teamBases)}</span>}
                        <span className="text-slate-500 text-xs">{isExpanded ? '▲' : '▼'}</span>
                      </div>
                    </button>
                    {isExpanded && (
                      <div className="border-t border-slate-700 px-4 pb-4">
                        {expandedSummary?.seasonNumber === record.seasonNumber && (
                          <SeasonHistorySummaryPanel summary={expandedSummary} />
                        )}
                        <div data-floating-advance-obstacle className="mt-3 border-t border-slate-700/60 pt-3">
                          <button
                            type="button"
                            data-testid="toggle-season-detail"
                            onClick={() => setDetailedSeason(
                              detailedSeason === record.seasonNumber ? null : record.seasonNumber,
                            )}
                            aria-expanded={detailedSeason === record.seasonNumber}
                            className="flex min-h-11 w-full items-center justify-between rounded-md border border-slate-700 px-3 text-left text-xs font-semibold text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-900/30 hover:text-white"
                          >
                            <span>{detailedSeason === record.seasonNumber ? '收起完整赛季档案' : '查看完整赛季档案'}</span>
                            <span aria-hidden="true">{detailedSeason === record.seasonNumber ? '−' : '+'}</span>
                          </button>
                          {detailedSeason === record.seasonNumber && (
                            <div className="mt-4" data-testid="season-detail">
                              <SeasonReview world={world} seasonNumber={record.seasonNumber} />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
            </>
          )}
        </>
      )}

      {/* ═══ Tab: 俱乐部积分 ═══ */}
      {tab === 'coefficient' && (
        <section className="overflow-hidden rounded-lg border border-slate-700 bg-slate-800">
          <div className="border-b border-slate-700 px-4 py-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">五赛季俱乐部积分</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  联赛与杯赛成绩计分，近季权重更高；洲际杯覆盖区域内全部球队，积分用于分档和同分排序。
                </p>
              </div>
              <span className="text-[11px] text-slate-500">
                {currentSeasonNumber === nextContinentalSeason ? '本届' : '下一届'}：S{nextContinentalSeason}
              </span>
            </div>
          </div>
          <div className="divide-y divide-slate-700/60">
            {coefficientRanking.map(entry => {
              const team = world.teamBases[entry.teamId];
              const hasHistory = entry.seasons.length > 0;
              const isExpanded = expandedCoefficient === entry.teamId;
              return (
                <div key={entry.teamId}>
                  <div
                    data-testid="club-coefficient-row"
                    className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-3 py-2.5 sm:grid-cols-[2.5rem_minmax(10rem,1fr)_minmax(12rem,auto)_4.5rem] sm:px-4"
                  >
                    <span className={`col-start-1 row-start-1 text-center text-sm font-bold ${entry.rank <= 3 ? 'text-amber-300' : 'text-slate-500'}`}>{entry.rank}</span>
                    <Link to={`/team/${entry.teamId}`} className="col-start-2 row-start-1 min-w-0 text-sm font-medium text-slate-200 hover:text-emerald-300">
                      <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: team?.color ?? '#64748b' }} />
                      {team?.name ?? entry.teamId}
                      <span className="ml-2 text-[11px] font-normal text-slate-600">{team?.region?.split('+')[0]}</span>
                    </Link>
                    <span className={`col-start-3 row-start-1 text-right text-sm font-bold sm:col-start-4 ${hasHistory ? 'text-emerald-300' : 'text-slate-500'}`}>{entry.points.toFixed(1)}</span>
                    {/* 逐季拆解此前整块 hidden，详细算式又只挂在 title 上——移动端看不到、
                        触屏也点不出来。现在芯片换行到队名下方，算式改为点击展开的面板。 */}
                    <button
                      type="button"
                      onClick={() => setExpandedCoefficient(isExpanded ? null : entry.teamId)}
                      aria-expanded={isExpanded}
                      aria-label={`${team?.name ?? entry.teamId} 逐季积分算式`}
                      className="col-span-3 row-start-2 flex flex-wrap justify-start gap-1 text-left sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:justify-end"
                    >
                      {entry.seasons.length > 0 ? entry.seasons.map(season => (
                        <span key={season.seasonNumber} className="rounded border border-slate-700 bg-slate-900/50 px-1.5 py-0.5 text-[10px] text-slate-400">
                          S{season.seasonNumber} {season.points}
                        </span>
                      )) : <span className="text-[11px] text-slate-600">暂无赛季积分</span>}
                    </button>
                  </div>
                  {isExpanded && entry.seasons.length > 0 && (
                    <div className="px-3 pb-3 sm:px-4">
                      <ul className="space-y-0.5 rounded border border-slate-700/70 bg-slate-900/40 px-3 py-2 text-[11px] tabular-nums text-slate-400">
                        {entry.seasons.map(season => (
                          <li key={season.seasonNumber}>
                            S{season.seasonNumber}：{season.rawPoints} × {season.weight} = {season.points}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {world.honorHistory.length === 0 && (
            <p className="border-t border-slate-700 px-4 py-3 text-[11px] text-slate-500">
              完成首个赛季后开始累计；当前同为 0 分，暂按俱乐部声望与实力排序。
            </p>
          )}
        </section>
      )}

      {/* ═══ Tab: 趣味数据 ═══ */}
      {tab === 'records' && funRecords && (
        <div className="space-y-4">
          {/* Overview stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <RecordCard label="历史总赛季" value={`${funRecords.totalSeasons}`} />
            <RecordCard label="历史总进球" value={`${funRecords.totalGoals}`} />
            <RecordCard label="历史总场次" value={`${Math.round(funRecords.totalMatches)}`} />
          </div>

          {/* Highlight records — per-match rates so all three tiers compete fairly */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <RateRecordDetail
              emoji="🏆"
              title="最强统治赛季"
              result={funRecords.pointsPerMatch}
              formatDetail={h => `S${h.seasonNumber} · ${h.raw}分/${h.played}场 · 场均${h.value.toFixed(2)}分`}
              colorOf={id => world.teamBases[id]?.color}
            />
            <RateRecordDetail
              emoji="⚽"
              title="最强火力赛季"
              result={funRecords.goalsPerMatch}
              formatDetail={h => `S${h.seasonNumber} · ${h.raw}球/${h.played}场 · 场均${h.value.toFixed(2)}球`}
              colorOf={id => world.teamBases[id]?.color}
            />
            <RateRecordDetail
              emoji="🛡️"
              title="最稳防线赛季"
              result={funRecords.concededPerMatch}
              formatDetail={h => `S${h.seasonNumber} · 失${h.raw}球/${h.played}场 · 场均${h.value.toFixed(2)}球`}
              colorOf={id => world.teamBases[id]?.color}
            />
          </div>

          {/* Special records */}
          {funRecords.maxConsec >= 2 && (
            <div className="bg-amber-900/15 rounded-lg border border-amber-700/30 p-4">
              <div className="flex items-center gap-2">
                <span className="text-lg">👑</span>
                <div>
                  <div className="text-sm font-bold text-amber-300">
                    {getTeamName(funRecords.consecTeam, world.teamBases)} {funRecords.maxConsec}连冠
                  </div>
                  <div className="text-[10px] text-slate-500">S{funRecords.consecFrom} - S{funRecords.consecFrom + funRecords.maxConsec - 1}</div>
                </div>
              </div>
            </div>
          )}

          {funRecords.mostChanges.coachChanges.length >= 3 && (
            <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
              <div className="text-xs text-slate-400">
                最动荡赛季: 第{funRecords.mostChanges.seasonNumber}赛季 — {funRecords.mostChanges.coachChanges.length}次换帅
              </div>
            </div>
          )}
        </div>
      )}
      {tab === 'records' && !funRecords && (
        <p className="text-sm text-slate-500">完成至少一个赛季后显示趣味数据</p>
      )}

      {/* ═══ Tab: 荣誉殿堂 ═══ */}
      {tab === 'hall' && honors.length > 0 && (
        <div className="space-y-5">
          {/* Competition Kings */}
          <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">赛事之王</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(() => {
                const countByType = (type: string) => {
                  const counts: Record<string, number> = {};
                  for (const [tid, trophies] of Object.entries(world.teamTrophies)) {
                    const c = trophies.filter(t => t.type === type).length;
                    if (c > 0) counts[tid] = c;
                  }
                  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
                  return sorted[0] ?? null;
                };
                const kings = [
                  { type: 'league1', label: '联赛之王', emoji: '🏟️' },
                  { type: 'league_cup', label: '联赛杯之王', emoji: '🏆' },
                  { type: 'super_cup', label: '超级杯之王', emoji: '⭐' },
                  { type: 'world_cup', label: '环球杯之王', emoji: '🌍' },
                  { type: 'mainland_cup', label: '大陆杯之王', emoji: '🟧' },
                  { type: 'southern_cup', label: '南洲杯之王', emoji: '🟦' },
                  { type: 'eastern_cup', label: '东洲杯之王', emoji: '🟪' },
                ];
                return kings.map(k => {
                  const top = countByType(k.type);
                  if (!top) return (
                    <div key={k.type} className="bg-slate-700/30 rounded-lg p-3 text-center">
                      <div className="text-lg">{k.emoji}</div>
                      <div className="text-[10px] text-slate-500 mt-1">{k.label}</div>
                      <div className="text-xs text-slate-600 mt-1">暂无</div>
                    </div>
                  );
                  return (
                    <div key={k.type} className="bg-slate-700/30 rounded-lg p-3 text-center">
                      <div className="text-lg">{k.emoji}</div>
                      <div className="text-[10px] text-slate-500 mt-1">{k.label}</div>
                      <Link to={`/team/${top[0]}`} className="text-xs text-slate-200 font-bold mt-1 block hover:text-blue-400">{getTeamName(top[0], world.teamBases)}</Link>
                      <div className="text-sm font-black text-amber-400 mt-0.5">{top[1]}冠</div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Record Wall */}
          <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">纪录墙</h3>
            <div className="space-y-2">
              {(() => {
                const records: { icon: string; label: string; team: string; teamId: string; detail: string }[] = [];
                const allRecords = Object.entries(world.teamSeasonRecords);

                // Never relegated
                const neverRelegated = allRecords.filter(([, recs]) => recs.length >= 2 && recs.every(r => !r.relegated)).map(([tid]) => tid);
                if (neverRelegated.length > 0 && neverRelegated.length <= 8) {
                  records.push({ icon: '🌲', label: '常青树（从未降级）', team: neverRelegated.map(id => getTeamName(id, world.teamBases)).join('、'), teamId: neverRelegated[0], detail: '' });
                }

                // Most times relegated
                const relegCounts = allRecords.map(([tid, recs]) => ({ tid, count: recs.filter(r => r.relegated).length })).filter(x => x.count > 0).sort((a, b) => b.count - a.count);
                if (relegCounts[0]) {
                  records.push({ icon: '🛗', label: '最多降级', team: getTeamName(relegCounts[0].tid, world.teamBases), teamId: relegCounts[0].tid, detail: `${relegCounts[0].count}次` });
                }

                // Most times promoted
                const promoCounts = allRecords.map(([tid, recs]) => ({ tid, count: recs.filter(r => r.promoted).length })).filter(x => x.count > 0).sort((a, b) => b.count - a.count);
                if (promoCounts[0]) {
                  records.push({ icon: '🚀', label: '最多升级', team: getTeamName(promoCounts[0].tid, world.teamBases), teamId: promoCounts[0].tid, detail: `${promoCounts[0].count}次` });
                }

                // Elevator team (most combined prom+releg)
                const elevatorCounts = allRecords.map(([tid, recs]) => ({ tid, count: recs.filter(r => r.promoted || r.relegated).length })).sort((a, b) => b.count - a.count);
                if (elevatorCounts[0] && elevatorCounts[0].count >= 3) {
                  records.push({ icon: '🎢', label: '电梯队', team: getTeamName(elevatorCounts[0].tid, world.teamBases), teamId: elevatorCounts[0].tid, detail: `${elevatorCounts[0].count}次升降级` });
                }

                // Never won L1
                const l1Winners = new Set(honors.map(h => h.league1Champion));
                const l1Teams = allRecords.filter(([, recs]) => recs.some(r => r.leagueLevel === 1)).map(([tid]) => tid);
                const neverWon = l1Teams.filter(id => !l1Winners.has(id));
                if (neverWon.length > 0 && neverWon.length <= 6) {
                  records.push({ icon: '😤', label: '无冕之王（顶级联赛从未夺冠）', team: neverWon.map(id => getTeamName(id, world.teamBases)).join('、'), teamId: neverWon[0], detail: '' });
                }

                return records.map((r, i) => (
                  <div key={i} className="flex items-center gap-3 bg-slate-700/20 rounded-lg p-3">
                    <span className="text-xl shrink-0">{r.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] text-slate-500">{r.label}</div>
                      <div className="text-xs text-slate-200 font-medium mt-0.5 truncate" title={r.team}>{r.team}</div>
                    </div>
                    {r.detail && <span className="text-xs text-amber-400 font-bold shrink-0">{r.detail}</span>}
                  </div>
                ));
              })()}
            </div>
          </div>

          {/* Coach Records */}
          <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">教练纪录</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(() => {
                const coachCards: { icon: string; label: string; name: string; coachId: string; detail: string }[] = [];

                // Longest tenure at one club
                let longestTenure = { coachId: '', teamName: '', seasons: 0 };
                for (const [cid, career] of Object.entries(world.coachCareers)) {
                  for (const entry of career) {
                    const len = (entry.toSeason ?? world.seasonState.seasonNumber) - entry.fromSeason + 1;
                    if (len > longestTenure.seasons) {
                      longestTenure = { coachId: cid, teamName: entry.teamName, seasons: len };
                    }
                  }
                }
                if (longestTenure.seasons > 0) {
                  coachCards.push({ icon: '🏠', label: '最长单队执教', name: getCoachName(longestTenure.coachId, world.coachBases), coachId: longestTenure.coachId, detail: `${longestTenure.teamName} ${longestTenure.seasons}季` });
                }

                // Most times fired
                let mostFired = { coachId: '', count: 0 };
                for (const [cid, career] of Object.entries(world.coachCareers)) {
                  const fireCount = career.filter(e => e.fired).length;
                  if (fireCount > mostFired.count) mostFired = { coachId: cid, count: fireCount };
                }
                if (mostFired.count > 0) {
                  coachCards.push({ icon: '🚪', label: '最多被解雇', name: getCoachName(mostFired.coachId, world.coachBases), coachId: mostFired.coachId, detail: `${mostFired.count}次` });
                }

                // Most teams managed
                let mostTeams = { coachId: '', count: 0 };
                for (const [cid, career] of Object.entries(world.coachCareers)) {
                  const teamCount = new Set(career.map(e => e.teamId)).size;
                  if (teamCount > mostTeams.count) mostTeams = { coachId: cid, count: teamCount };
                }
                if (mostTeams.count > 1) {
                  coachCards.push({ icon: '🧳', label: '最多执教球队', name: getCoachName(mostTeams.coachId, world.coachBases), coachId: mostTeams.coachId, detail: `${mostTeams.count}支` });
                }

                return coachCards.map((c, i) => (
                  <Link key={i} to={`/coach/${c.coachId}`} className="bg-slate-700/20 rounded-lg p-3 hover:bg-slate-700/40 transition-colors block">
                    <div className="text-center">
                      <div className="text-xl">{c.icon}</div>
                      <div className="text-[10px] text-slate-500 mt-1">{c.label}</div>
                      <div className="text-xs text-slate-200 font-bold mt-1">{c.name}</div>
                      <div className="text-[10px] text-amber-400 mt-0.5">{c.detail}</div>
                    </div>
                  </Link>
                ));
              })()}
            </div>
          </div>

          {/* Continental Power Rankings */}
          <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">大洲对抗
              <InfoHint label="大洲对抗的数据说明">
                球队数、平均 OVR、顶级联赛球队数与总奖杯读的是当前阵容与奖杯柜，全历史保存。
                <br />
                跨洲胜率只统计归档比赛，而归档只保留最近 {MATCH_HISTORY_SEASONS} 季，更早的跨洲交手已随存档裁剪。
              </InfoHint>
            </h3>
            {(() => {
              const continents: Record<string, { teams: string[]; trophies: number; avgOvr: number; l1Count: number; wins: number; losses: number }> = {};
              for (const [tid, base] of Object.entries(world.teamBases)) {
                const cont = base.region?.split('+')[0] ?? '未知';
                if (!continents[cont]) continents[cont] = { teams: [], trophies: 0, avgOvr: 0, l1Count: 0, wins: 0, losses: 0 };
                continents[cont].teams.push(tid);
                continents[cont].trophies += (world.teamTrophies[tid] ?? []).length;
                continents[cont].avgOvr += base.overall;
                if (world.teamStates[tid]?.leagueLevel === 1) continents[cont].l1Count++;
              }
              for (const c of Object.values(continents)) {
                c.avgOvr = c.teams.length > 0 ? Math.round(c.avgOvr / c.teams.length) : 0;
              }
              for (const m of (world.matchHistory ?? [])) {
                const hCont = world.teamBases[m.homeId]?.region?.split('+')[0];
                const aCont = world.teamBases[m.awayId]?.region?.split('+')[0];
                if (!hCont || !aCont || hCont === aCont) continue;
                if (m.homeGoals > m.awayGoals) {
                  if (continents[hCont]) continents[hCont].wins++;
                  if (continents[aCont]) continents[aCont].losses++;
                } else if (m.awayGoals > m.homeGoals) {
                  if (continents[aCont]) continents[aCont].wins++;
                  if (continents[hCont]) continents[hCont].losses++;
                }
              }
              const contColors: Record<string, string> = { '大陆': 'border-amber-600/40', '南洲': 'border-teal-600/40', '东洲': 'border-rose-600/40' };
              const sorted = Object.entries(continents).sort((a, b) => b[1].trophies - a[1].trophies);
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {sorted.map(([name, data]) => {
                    const total = data.wins + data.losses;
                    const winRate = total > 0 ? Math.round((data.wins / total) * 100) : 0;
                    return (
                      <div key={name} className={`bg-slate-700/20 rounded-lg p-3 border ${contColors[name] ?? 'border-slate-600/40'}`}>
                        <div className="text-sm font-bold text-slate-200 text-center mb-2">{name}</div>
                        <div className="grid grid-cols-2 gap-1 text-[10px]">
                          <span className="text-slate-500">球队数</span>
                          <span className="text-slate-300 text-right">{data.teams.length}</span>
                          <span className="text-slate-500">平均OVR</span>
                          <span className="text-slate-300 text-right">{data.avgOvr}</span>
                          <span className="text-slate-500">顶级联赛</span>
                          <span className="text-slate-300 text-right">{data.l1Count}队</span>
                          <span className="text-slate-500">总奖杯</span>
                          <span className="text-amber-400 text-right font-bold">{data.trophies}</span>
                          <span className="text-slate-500">跨洲胜率</span>
                          <span className={`text-right font-bold ${winRate >= 50 ? 'text-emerald-400' : 'text-red-400'}`}>{total > 0 ? `${winRate}%` : '-'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}
      {tab === 'hall' && honors.length === 0 && (
        <WorldProgressEmptyState
          world={world}
          title="荣誉殿堂等待首位冠军"
          description="首个赛季归档后，冠军履历与跨赛季荣誉会从这里开始累积。"
          actionLabel="查看本季赛程"
          actionTo="/calendar"
        />
      )}

      {/* ═══ Tab: 名帅殿堂 ═══ */}
      {tab === 'coaches' && (
        <div className="space-y-2">
          {coachStats.filter(cs => cs && (cs.trophies > 0 || cs.totalSeasons > 1)).map((cs) => {
            const c = cs!;
            return (
              <Link key={c.coachId} to={`/coach/${c.coachId}`} className="block bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-3 hover:border-slate-600 transition-colors hover-lift">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${c.rating >= 85 ? 'bg-amber-500' : c.rating >= 70 ? 'bg-blue-500' : 'bg-slate-600'}`}>
                    <span className="text-white font-bold text-xs">{c.rating}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-100">{c.name}</div>
                    <div className="flex gap-3 text-[10px] text-slate-500 mt-0.5">
                      <span>{c.totalSeasons}个赛季</span>
                      <span>{c.teamsManaged}支球队</span>
                      {c.firedCount > 0 && <span className="text-red-400">{c.firedCount}次解雇</span>}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-bold text-amber-400">{c.trophies}</div>
                    <div className="text-[9px] text-slate-500">奖杯</div>
                  </div>
                </div>
              </Link>
            );
          })}
          {coachStats.every(cs => !cs || (cs.trophies === 0 && cs.totalSeasons <= 1)) && (
            <WorldProgressEmptyState
              world={world}
              title="名帅履历仍在形成"
              description="完成更多赛季后，冠军、长期执教与逆袭经历会筛选出具有代表性的教练。"
              actionLabel="观察现役教练"
              actionTo="/coaches"
            />
          )}
        </div>
      )}
    </PageShell>
  );
}

const EVENT_PRESENTATION: Record<SeasonHistoryEvent['type'], {
  icon: IconName;
  tone: string;
  border: string;
}> = {
  league: { icon: 'trophy', tone: 'text-amber-300', border: 'border-amber-700/50' },
  cups: { icon: 'medal', tone: 'text-sky-300', border: 'border-sky-700/50' },
  movement: { icon: 'trend-up', tone: 'text-emerald-300', border: 'border-emerald-700/50' },
  deviation: { icon: 'burst', tone: 'text-rose-300', border: 'border-rose-700/50' },
  story: { icon: 'sparkle', tone: 'text-violet-300', border: 'border-violet-700/50' },
  person: { icon: 'star-glow', tone: 'text-amber-300', border: 'border-amber-700/50' },
};

const LABEL_TONE: Record<SeasonHistorySummary['labels'][number]['type'], string> = {
  dynasty: 'border-amber-700/50 bg-amber-950/30 text-amber-200',
  drought: 'border-orange-700/50 bg-orange-950/30 text-orange-200',
  longevity: 'border-teal-700/50 bg-teal-950/30 text-teal-200',
  promotion_run: 'border-emerald-700/50 bg-emerald-950/30 text-emerald-200',
  relegation_run: 'border-rose-700/50 bg-rose-950/30 text-rose-200',
  decline: 'border-slate-600 bg-slate-900/50 text-slate-300',
};

function SeasonHistorySummaryPanel({ summary }: { summary: SeasonHistorySummary }) {
  return (
    <section className="pt-4" data-testid="season-history-summary">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-100">这个赛季发生了什么</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            只保留能够从冻结记录核对的关键事实
          </p>
        </div>
        <span className="text-[11px] text-slate-500">{summary.events.length} 条关键事件</span>
      </div>

      {summary.labels.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" aria-label="长期历史标签">
          {summary.labels.map(label => (
            <Link
              key={label.id}
              to={`/team/${label.teamId}`}
              title={label.detail}
              className={`rounded border px-2 py-1 text-[11px] font-semibold transition-colors hover:text-white ${LABEL_TONE[label.type]}`}
            >
              {label.title}
            </Link>
          ))}
        </div>
      )}

      <div className="mt-3 divide-y divide-slate-700/60 border-y border-slate-700/60">
        {summary.events.map(event => {
          const presentation = EVENT_PRESENTATION[event.type];
          return (
            <article
              key={event.id}
              data-event-type={event.type}
              className={`grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2 border-l-2 py-3 pl-2 ${presentation.border}`}
            >
              <Icon name={presentation.icon} size={16} className={`mt-0.5 ${presentation.tone}`} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h4 className="text-xs font-bold text-slate-200">{event.title}</h4>
                  {event.replayStatus === 'summary_only' && (
                    <span className="text-[10px] text-slate-500">仅保留摘要</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] leading-5 text-slate-400">{event.detail}</p>
                {(event.linkGroups?.length ?? 0) > 0 ? (
                  <div className="mt-2 space-y-2">
                    {event.linkGroups?.map(group => (
                      <div key={`${event.id}-${group.label}`} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
                        <span className="text-[10px] font-semibold text-slate-500">{group.label}</span>
                        <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                          {group.links.map(link => (
                            <Link
                              key={`${event.id}-${group.label}-${link.to}`}
                              to={link.to}
                              data-link-kind={link.kind}
                              className="text-[11px] font-medium text-sky-300 hover:text-white"
                            >
                              {link.label}
                            </Link>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : event.links.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                    {event.links.map(link => (
                      <Link
                        key={`${event.id}-${link.kind}-${link.to}-${link.label}`}
                        to={link.to}
                        data-link-kind={link.kind}
                        className={`text-[11px] font-medium hover:text-white ${
                          link.kind === 'match' ? 'text-emerald-300' : 'text-sky-300'
                        }`}
                      >
                        {link.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function godHandFieldLabel(field: GodHandIntervention['effects'][number]['field']): string {
  const labels: Record<GodHandIntervention['effects'][number]['field'], string> = {
    attack: '进攻',
    midfield: '中场',
    stability: '稳定',
    depth: '深度',
  };
  return labels[field];
}

function formatDelta(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

function RecordCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-3 text-center">
      <div className="text-xl font-bold text-slate-100">{value}</div>
      <div className="text-[10px] text-slate-500 mt-0.5">{label}</div>
    </div>
  );
}

/**
 * Record card backed by a per-match rate.
 *
 * Ties are shown in full rather than silently resolved: the headline names the
 * earliest holder and every other tied team is listed underneath.
 */
function RateRecordDetail({
  emoji,
  title,
  result,
  formatDetail,
  colorOf,
}: {
  emoji: string;
  title: string;
  result: RecordResult | null;
  formatDetail: (holder: RecordHolder) => string;
  colorOf: (teamId: string) => string | undefined;
}) {
  if (!result || result.holders.length === 0) return null;
  const [first, ...rest] = result.holders;
  // holders 是「队 + 季」记录：同一支球队两个赛季都拿过同一纪录时，按记录数说「N 队并列」是错的。
  const teamCount = new Set(result.holders.map(holder => holder.teamId)).size;
  return (
    <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-3 flex items-start gap-3">
      <span className="text-xl shrink-0">{emoji}</span>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
          <span>{title}</span>
          {result.tied && (
            <span className="px-1 py-px rounded bg-amber-900/40 text-amber-300 text-[9px]">
              {teamCount > 1 ? `${teamCount} 队并列` : `同一队 ${result.holders.length} 季`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: colorOf(first.teamId) ?? '#666' }} />
          <Link to={`/team/${first.teamId}`} className="text-sm font-semibold text-slate-200 hover:text-blue-400 truncate" title={first.teamName}>
            {first.teamName}
          </Link>
        </div>
        <div className="text-[10px] text-slate-400 mt-0.5">{formatDetail(first)}</div>
        {rest.length > 0 && (
          <div className="mt-1.5 pt-1.5 border-t border-slate-700/60 space-y-1">
            {rest.map(holder => (
              <div key={`${holder.teamId}-${holder.seasonNumber}`} className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: colorOf(holder.teamId) ?? '#666' }} />
                <Link to={`/team/${holder.teamId}`} className="text-[11px] text-slate-300 hover:text-blue-400 truncate" title={holder.teamName}>
                  {holder.teamName}
                </Link>
                <span className="text-[10px] text-slate-500 shrink-0">{formatDetail(holder)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}


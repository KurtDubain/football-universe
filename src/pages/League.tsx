import { Fragment, useMemo, useState, useSyncExternalStore } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { predictMatch } from '../engine/match/prediction';
import type { StandingEntry } from '../types/league';
import type { MatchFixture, MatchResult } from '../types/match';
import type { GameWorld } from '../engine/season/season-manager';
import MatchDetailModal from '../components/MatchDetailModal';
import { getTeamCoachId } from '../engine/coaches/coach-lookup';
import { getTopScorerByTeamFromSegments } from '../engine/players/stats';
import {
  getTeamName,
  getTeamShortName,
  formatForm,
  formatScoreline,
  getLeagueName,
  getStandingRank,
} from '../utils/format';
import { leagueConfigs } from '../config/competitions';
import { EmptyState, PageHeader, PageShell, Panel, SegmentedControl } from '../components/ui';
import TeamBadge from '../components/TeamBadge';
import { CompetitionMark } from '../components/FootballIdentity';
import { VenueTag } from '../components/VenueTag';
import { useUiSessionState } from '../app/ui-session-state';
import WorldProgressEmptyState from '../components/WorldProgressEmptyState';

/** 手机端积分榜实际可见的列数：# / 球队 / 赛 / 胜 / 平 / 负 / 净 / 分。 */
const MOBILE_STANDING_COLUMNS = 8;
const MOBILE_VIEWPORT_QUERY = '(max-width: 639px)';

function subscribeMobileViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_VIEWPORT_QUERY) : null;
  if (media) {
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

function getMobileViewportSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') return window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
  return window.innerWidth < 640;
}

/** 桌面端保持原表格：只有 <640px 才渲染可展开行。 */
function useIsMobileViewport(): boolean {
  return useSyncExternalStore(subscribeMobileViewport, getMobileViewportSnapshot, () => false);
}

export default function League() {
  const { level } = useParams<{ level: string }>();
  const world = useGameStore((s) => s.world);
  const [expandedRound, setExpandedRound] = useState<number | null>(null);
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);
  const [tab, setTab] = useUiSessionState<'standings' | 'schedule' | 'trend'>('ui.league.tab', 'standings');

  // Modal state
  const [selectedFixture, setSelectedFixture] = useState<MatchFixture | null>(null);
  const [selectedResult, setSelectedResult] = useState<MatchResult | null>(null);

  const leagueLevel = parseInt(level ?? '1', 10) as 1 | 2 | 3;

  // Per-team all-competition scorer; the column label makes this scope clear.
  // Memoised so we walk club segments once per render rather than per row.
  // Hook is declared BEFORE the early returns so the call order stays
  // stable across renders even before the world has loaded.
  const playerStats = world?.playerStats;
  const playerStatSegments = world?.playerStatSegments;
  const teamTopScorers = useMemo(
    () => (playerStats ? getTopScorerByTeamFromSegments(playerStatSegments, playerStats) : {}),
    [playerStatSegments, playerStats],
  );
  const isMobileViewport = useIsMobileViewport();

  if (!world) {
    return <div className="text-slate-400">正在加载...</div>;
  }

  const config = leagueConfigs.find((c) => c.level === leagueLevel);
  if (!config) {
    // A stale bookmark can name a league level this build no longer has, so the
    // page has to offer its own way out — the desktop layout has no back arrow.
    return (
      <EmptyState
        title="未找到联赛配置"
        description={`联赛等级 ${level ?? ''} 在当前版本中不存在。`}
        action={(
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-md bg-[var(--action)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--action-hover)]"
          >
            返回当前赛季
          </Link>
        )}
      />
    );
  }

  const standingsMap: Record<number, StandingEntry[]> = {
    1: world.league1Standings,
    2: world.league2Standings,
    3: world.league3Standings,
  };
  const standings = standingsMap[leagueLevel] ?? [];
  const totalTeams = standings.length;
  const directPromo = config.directPromotion;
  const playoffPromo = config.playoffPromotion;
  const directReleg = config.directRelegation;
  const playoffReleg = config.playoffRelegation;

  // Season stats
  const totalPlayed = standings.reduce((s, e) => s + e.played, 0) / 2;
  const totalGoals = standings.reduce((s, e) => s + e.goalsFor, 0);
  const avgGoals = totalPlayed > 0 ? (totalGoals / totalPlayed).toFixed(2) : '0.00';

  // Find top scorer team (most goals for)
  const topScorer = standings.length > 0
    ? standings.reduce((best, e) => (e.goalsFor > best.goalsFor ? e : best), standings[0])
    : null;

  function getRowZone(pos: number): 'promo' | 'playoff-promo' | 'playoff-releg' | 'releg' | 'mid' {
    if (leagueLevel > 1) {
      if (pos <= directPromo) return 'promo';
      if (pos <= directPromo + playoffPromo) return 'playoff-promo';
    }
    if (leagueLevel < 3) {
      if (pos > totalTeams - directReleg) return 'releg';
      if (pos > totalTeams - directReleg - playoffReleg) return 'playoff-releg';
    }
    return 'mid';
  }

  // 升级附加赛与降级附加赛曾经同色，读者只能靠名次猜自己在哪一侧。
  // 现在整条阶梯可读：绿(直接升级) → 琥珀(升级附加赛) → 中性 → 玫红(降级附加赛) → 红(直接降级)。
  function getRowBgClass(zone: string): string {
    switch (zone) {
      case 'promo':
        return 'bg-green-900/20';
      case 'playoff-promo':
        return 'bg-amber-900/15';
      case 'releg':
        return 'bg-red-900/20';
      case 'playoff-releg':
        return 'bg-rose-900/20';
      default:
        return '';
    }
  }

  function getPosBadgeClass(zone: string): string {
    switch (zone) {
      case 'promo':
        return 'bg-green-600 text-white';
      case 'playoff-promo':
        return 'bg-amber-600 text-white';
      case 'releg':
        return 'bg-red-600 text-white';
      case 'playoff-releg':
        return 'bg-rose-600 text-white';
      default:
        return 'bg-slate-700 text-slate-400';
    }
  }

  // Check if zone changes at this position (for separators)
  function isZoneBoundary(pos: number): boolean {
    if (pos <= 1) return false;
    return getRowZone(pos) !== getRowZone(pos - 1);
  }

  // Collect league round data
  const leagueWindows = world.seasonState.calendar.filter((w) => w.type === 'league');
  // 下面按窗口循环时原本每个窗口都 indexOf 一次整个赛历，是 O(n²)。一次性建表。
  const calendarIndexByWindow = new Map(world.seasonState.calendar.map((w, i) => [w, i]));

  type RoundData = {
    windowId: number;
    windowIndex: number;
    label: string;
    completed: boolean;
    fixtures: MatchFixture[];
    results: MatchResult[];
  };

  const rounds: RoundData[] = [];
  for (const win of leagueWindows) {
    const winIdx = calendarIndexByWindow.get(win) ?? -1;
    const levelFixtures = win.fixtures.filter((f) => {
      const homeState = world.teamStates[f.homeTeamId];
      return homeState && homeState.leagueLevel === leagueLevel;
    });
    const levelResults = win.results.filter((r) => {
      const homeState = world.teamStates[r.homeTeamId];
      return homeState && homeState.leagueLevel === leagueLevel;
    });
    if (levelFixtures.length > 0 || levelResults.length > 0) {
      rounds.push({
        windowId: win.id,
        windowIndex: winIdx,
        label: win.label,
        completed: win.completed,
        fixtures: levelFixtures,
        results: levelResults,
      });
    }
  }

  // Find fixture for a result
  const findFixtureForResult = (result: MatchResult): MatchFixture => {
    for (const win of world.seasonState.calendar) {
      const f = win.fixtures.find((fx) => fx.id === result.fixtureId);
      if (f) return f;
    }
    return {
      id: result.fixtureId,
      homeTeamId: result.homeTeamId,
      awayTeamId: result.awayTeamId,
      competitionType: result.competitionType,
      competitionName: result.competitionName,
      roundLabel: result.roundLabel,
    };
  };

  const handleFixtureClick = (fixture: MatchFixture) => {
    setSelectedFixture(fixture);
    setSelectedResult(null);
  };

  const handleResultClick = (result: MatchResult) => {
    const fixture = findFixtureForResult(result);
    setSelectedFixture(fixture);
    setSelectedResult(result);
  };

  const closeModal = () => {
    setSelectedFixture(null);
    setSelectedResult(null);
  };

  return (
    <PageShell className="tabular-nums">
      <PageHeader
        icon={<CompetitionMark type={leagueLevel === 1 ? 'league1' : leagueLevel === 2 ? 'league2' : 'league3'} size={52} title={`${getLeagueName(leagueLevel)}徽记`} />}
        title={getLeagueName(leagueLevel)}
        meta={`第 ${world.seasonState.seasonNumber} 赛季`}
        description={`${totalTeams} 支球队 · 双循环 ${config.rounds} 轮`}
        actions={(
          <SegmentedControl
            value={tab}
            onChange={setTab}
            ariaLabel="联赛视图"
            options={[
              { value: 'standings', label: '积分榜' },
              { value: 'schedule', label: '赛程表' },
              { value: 'trend', label: '走势' },
            ]}
          />
        )}
      />

      {/* Zone legend */}
      <div className="flex gap-4 text-xs text-slate-400 flex-wrap">
        {leagueLevel > 1 && directPromo > 0 && (
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-green-600 inline-block" /> 直接升级
          </span>
        )}
        {playoffPromo > 0 && (
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-amber-600 inline-block" /> 升级附加赛
          </span>
        )}
        {playoffReleg > 0 && (
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-rose-600 inline-block" /> 降级附加赛
          </span>
        )}
        {leagueLevel < 3 && directReleg > 0 && (
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-red-600 inline-block" /> 直接降级
          </span>
        )}
        <span className="text-slate-600">|</span>
        <span className="text-slate-500">
          共 {config.rounds} 轮 - {totalTeams} 队 - 双循环
        </span>
      </div>

      {/* ═══════ TAB: 积分榜 ═══════ */}
      {tab === 'standings' && (
        <>
          {/* Season stats bar */}
          <Panel className="flex flex-wrap gap-6 text-sm tabular-nums">
            <div>
              <span className="text-slate-500">已赛场次</span>
              <span className="ml-2 text-slate-200 font-semibold">{totalPlayed}</span>
            </div>
            <div>
              <span className="text-slate-500">总进球</span>
              <span className="ml-2 text-slate-200 font-semibold">{totalGoals}</span>
            </div>
            <div>
              <span className="text-slate-500">场均进球</span>
              <span className="ml-2 text-slate-200 font-semibold">{avgGoals}</span>
            </div>
            {topScorer && totalPlayed > 0 && (
              <div>
                <span className="text-slate-500">进攻最强</span>
                <span className="ml-2 text-slate-200 font-semibold">
                  {getTeamName(topScorer.teamId, world.teamBases)} ({topScorer.goalsFor}球)
                </span>
              </div>
            )}
          </Panel>

          {/* Standings table */}
          <Panel padded={false} className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-400 border-b border-slate-700">
                    <th className="text-center px-1.5 sm:px-2 py-2 w-8 sm:w-10">#</th>
                    <th className="text-left px-1.5 sm:px-2 py-2">球队</th>
                    <th className="text-right px-1 sm:px-2 py-2">赛</th>
                    <th className="text-right px-1 sm:px-2 py-2">胜</th>
                    <th className="text-right px-1 sm:px-2 py-2">平</th>
                    <th className="text-right px-1 sm:px-2 py-2">负</th>
                    <th className="hidden md:table-cell text-right px-2 py-2">进</th>
                    <th className="hidden sm:table-cell text-right px-2 py-2">失</th>
                    <th className="text-right px-1 sm:px-2 py-2"><span className="sm:hidden">净</span><span className="hidden sm:inline">净胜</span></th>
                    <th className="hidden md:table-cell text-left px-2 py-2">全赛事队内射手</th>
                    <th className="text-right px-1.5 sm:px-2 py-2 font-semibold">分</th>
                    <th className="hidden sm:table-cell text-left px-1 sm:px-2 py-2">形势</th>
                    <th className="hidden sm:table-cell text-center px-1 sm:px-2 py-2">近况</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((entry, i) => {
                    const pos = i + 1;
                    const visibleRank = getStandingRank(standings, entry.teamId);
                    const zone = visibleRank === null ? 'mid' : getRowZone(pos);
                    const teamBase = world.teamBases[entry.teamId];
                    const boundary = visibleRank !== null && isZoneBoundary(pos);
                    const teamName = getTeamName(entry.teamId, world.teamBases);
                    const detailsId = `league-standing-details-${entry.teamId}`;
                    const isRowExpanded = isMobileViewport && expandedTeamId === entry.teamId;
                    const toggleRow = () => {
                      setExpandedTeamId((current) => (current === entry.teamId ? null : entry.teamId));
                    };

                    const rankContent = (
                      <>
                        <span className={`inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 rounded-md text-[11px] sm:text-xs font-bold ${getPosBadgeClass(zone)}`}>
                          {visibleRank ?? '—'}
                        </span>
                        {entry.previousPosition != null && entry.played > 0 && (() => {
                          const diff = entry.previousPosition - pos;
                          if (diff > 0) return <span className="text-[11px] text-green-400">▲</span>;
                          if (diff < 0) return <span className="text-[11px] text-red-400">▼</span>;
                          return <span className="text-[11px] text-slate-600">—</span>;
                        })()}
                      </>
                    );

                    // 隐藏列与手机展开区共用同一份渲染结果，避免两处逻辑漂移。
                    const scorerContent = (() => {
                      const scorer = teamTopScorers[entry.teamId];
                      if (!scorer) return <span className="text-slate-600 text-xs">—</span>;
                      const player = Object.values(world.squads).flatMap((squad) => squad).find(p => p.uuid === scorer.playerId);
                      if (!player) return <span className="text-slate-600 text-xs">—</span>;
                      return (
                        <Link
                          to={`/player/${scorer.playerId}`}
                          className="text-xs text-slate-300 hover:text-blue-400 truncate inline-block max-w-[120px]"
                          title={`${player.name} ${scorer.goals}球`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="text-slate-200">{player.name}</span>
                          <span className="text-slate-500 ml-1">{scorer.goals}球</span>
                        </Link>
                      );
                    })();

                    const situationContent = (() => {
                      const totalRounds = config?.rounds ?? 30;
                      const played = entry.played;
                      const remaining = totalRounds - played;
                      if (remaining <= 0 || played < 3) return null;
                      const myIdx = i; // 行索引就是名次下标，indexOf 是 O(n²) 的多余查找
                      const leaderPts = standings[0]?.points ?? 0;
                      const myMaxPts = entry.points + remaining * 3;
                      const relegZone = config?.directRelegation ?? 2;
                      const playoffZone = config?.playoffRelegation ?? 1;
                      const relegIdx = standings.length - relegZone - playoffZone;

                      // 形势列只陈述积分事实。剩余轮次、对手强度与赛程难度都不在模拟
                      // 结果里，把分差折算成百分比只会是编造的概率；只有能证明的锁定态
                      // 才配做成徽章，其余一律给原始分差。
                      // 排名只可能被身后的球队追上，所以"数学锁定"只需比较相邻名次的
                      // 可达上限：chaser 是身后最近的球队，rivalAbove 是身前最近的。
                      const chaser = standings[myIdx + 1];
                      const chaserMax = chaser ? chaser.points + remaining * 3 : null;
                      const rivalAbove = myIdx > 0 ? standings[myIdx - 1]?.points ?? null : null;

                      const badge = (text: string, cls: string) => (
                        <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>
                      );
                      const gap = (label: string, diff: number) => (
                        <span className="text-[11px] text-slate-300">
                          {label} {diff > 0 ? '+' : ''}{diff} 分
                        </span>
                      );

                      if (chaserMax !== null && myIdx === 0 && entry.points > chaserMax) {
                        return badge('冠 ✓', 'bg-amber-500/20 text-amber-300');
                      }
                      if (chaserMax !== null && myIdx < relegIdx && entry.points > chaserMax) {
                        return badge('保级锁定', 'bg-emerald-500/15 text-emerald-300');
                      }
                      if (rivalAbove !== null && myIdx >= relegIdx && rivalAbove > myMaxPts) {
                        return badge('降级锁定', 'bg-red-500/20 text-red-300');
                      }

                      if (myIdx === 0) {
                        return (
                          <span className="text-[11px] text-slate-300">
                            领先 {entry.points - (standings[1]?.points ?? 0)} 分
                          </span>
                        );
                      }
                      if (myMaxPts >= leaderPts && myIdx <= 3) {
                        return gap('距榜首', entry.points - leaderPts);
                      }
                      if (myIdx >= relegIdx) {
                        return gap('距安全线', entry.points - (rivalAbove ?? 0));
                      }
                      if (leagueLevel > 1 && directPromo > 0) {
                        const promoLinePts = standings[directPromo - 1]?.points ?? 0;
                        if (myMaxPts >= promoLinePts) {
                          return gap('距升级线', entry.points - promoLinePts);
                        }
                      }
                      return gap('距降级线', entry.points - (standings[relegIdx]?.points ?? 0));
                    })();

                    const formContent = formatForm(entry.form.slice(-5)).map((f, fi) => (
                      <span key={fi} className={`inline-flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 rounded text-[11px] font-bold text-white ${f.color}`}>
                        {f.label}
                      </span>
                    ));

                    return (
                      <Fragment key={entry.teamId}>
                        <tr
                          data-testid="league-standing-row"
                          onClick={isMobileViewport ? toggleRow : undefined}
                          className={`border-t hover:bg-slate-700/30 transition-all hover-lift ${
                            boundary ? 'border-t-2' : 'border-slate-700/50'
                          } ${
                            boundary && (zone === 'releg' || zone === 'playoff-releg')
                              ? 'border-t-red-600/40'
                              : boundary
                              ? 'border-t-green-600/40'
                              : ''
                          } ${getRowBgClass(zone)} ${isMobileViewport ? 'cursor-pointer' : ''}`}
                        >
                          <td data-testid="league-standing-rank" className="text-center px-0 sm:px-2 py-2">
                            {isMobileViewport ? (
                              <button
                                type="button"
                                data-testid="league-standing-toggle"
                                aria-expanded={isRowExpanded}
                                aria-controls={detailsId}
                                aria-label={`${isRowExpanded ? '收起' : '展开'} ${teamName} 积分明细`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleRow();
                                }}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-0.5 rounded-md align-middle cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                              >
                                {rankContent}
                              </button>
                            ) : (
                              <div className="flex items-center justify-center gap-0.5">{rankContent}</div>
                            )}
                          </td>
                          <td className="px-1.5 sm:px-2 py-2">
                            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                              {teamBase && <TeamBadge teamId={entry.teamId} shortName={teamBase.shortName} color={teamBase.color} size={24} />}
                              <Link
                                to={`/team/${entry.teamId}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center text-slate-200 hover:text-blue-400 transition-colors whitespace-nowrap text-xs sm:min-h-0 sm:min-w-0 sm:justify-start sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                                title={teamName}
                              >
                                {getTeamShortName(entry.teamId, world.teamBases)}
                              </Link>
                              {teamBase?.region && (
                                <span className="hidden shrink-0 text-[11px] text-slate-500 sm:inline">{teamBase.region.split('+')[1]}</span>
                              )}
                            </div>
                          </td>
                          <td className="text-right px-1 sm:px-2 py-2 text-slate-400 text-xs sm:text-sm">{entry.played}</td>
                          <td className="text-right px-1 sm:px-2 py-2 text-slate-300 text-xs sm:text-sm">{entry.won}</td>
                          <td className="text-right px-1 sm:px-2 py-2 text-slate-300 text-xs sm:text-sm">{entry.drawn}</td>
                          <td className="text-right px-1 sm:px-2 py-2 text-slate-300 text-xs sm:text-sm">{entry.lost}</td>
                          <td className="hidden md:table-cell text-right px-2 py-2 text-slate-300">{entry.goalsFor}</td>
                          <td className="hidden sm:table-cell text-right px-2 py-2 text-slate-300">{entry.goalsAgainst}</td>
                          <td className="text-right px-1 sm:px-2 py-2 text-slate-300 text-xs sm:text-sm">
                            {entry.goalDifference > 0 ? `+${entry.goalDifference}` : entry.goalDifference}
                          </td>
                          <td className="hidden md:table-cell text-left px-2 py-2">
                            {scorerContent}
                          </td>
                          <td className="text-right px-1.5 sm:px-2 py-2 font-bold text-sm text-slate-100">{entry.points}</td>
                          <td className="hidden sm:table-cell text-left px-1 py-2">
                            {situationContent}
                          </td>
                          <td className="hidden sm:table-cell text-center px-1 sm:px-2 py-2">
                            <div className="flex gap-0.5 justify-center">
                              {formContent}
                            </div>
                          </td>
                        </tr>
                        {isMobileViewport && isRowExpanded && (
                          <tr
                            id={detailsId}
                            data-testid="league-standing-details"
                            className={`border-t border-slate-700/30 ${getRowBgClass(zone)}`}
                          >
                            <td colSpan={MOBILE_STANDING_COLUMNS} className="px-3 py-2.5">
                              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <dt className="text-slate-500">进</dt>
                                  <dd className="font-semibold text-slate-200 tabular-nums">{entry.goalsFor}</dd>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <dt className="text-slate-500">失</dt>
                                  <dd className="font-semibold text-slate-200 tabular-nums">{entry.goalsAgainst}</dd>
                                </div>
                                <div className="col-span-2 flex items-center justify-between gap-2">
                                  <dt className="shrink-0 text-slate-500">全赛事队内射手</dt>
                                  <dd className="min-w-0 text-right">{scorerContent}</dd>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <dt className="shrink-0 text-slate-500">形势</dt>
                                  <dd className="min-w-0 text-right">
                                    {situationContent ?? <span className="text-slate-600 text-xs">—</span>}
                                  </dd>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <dt className="shrink-0 text-slate-500">近况</dt>
                                  <dd>
                                    {formContent.length > 0 ? formContent : <span className="text-slate-600 text-xs">—</span>}
                                  </dd>
                                </div>
                              </dl>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}

      {/* ═══════ TAB: 赛程表 ═══════ */}
      {tab === 'schedule' && (
        <div className="space-y-2">
          {rounds.length === 0 && (
            <p className="text-sm text-slate-500">暂无赛程数据</p>
          )}
          {rounds.map((round, roundIdx) => {
            const isExpanded = expandedRound === round.windowId;
            const isCurrent =
              round.windowIndex === world.seasonState.currentWindowIndex;

            return (
              <div
                key={round.windowId}
                className={`bg-slate-800 rounded-xl border overflow-hidden transition-colors ${
                  isCurrent
                    ? 'border-blue-500/50 shadow-lg shadow-blue-900/10'
                    : 'border-slate-700'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={`league-round-${round.windowId}`}
                  onClick={() =>
                    setExpandedRound(isExpanded ? null : round.windowId)
                  }
                  className="w-full flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-700/30 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        round.completed
                          ? 'bg-green-500'
                          : isCurrent
                          ? 'bg-blue-500 animate-pulse'
                          : 'bg-slate-600'
                      }`}
                    />
                    <span
                      className={`font-medium ${
                        round.completed
                          ? 'text-slate-300'
                          : isCurrent
                          ? 'text-blue-300'
                          : 'text-slate-400'
                      }`}
                    >
                      第 {roundIdx + 1} 轮
                    </span>
                    {isCurrent && (
                      <span className="text-xs bg-blue-900 text-blue-300 px-2 py-0.5 rounded-md font-semibold">
                        当前
                      </span>
                    )}
                    {round.completed && (
                      <span className="text-xs text-green-500">已完成</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">
                      {round.completed ? round.results.length : round.fixtures.length}{' '}
                      场
                    </span>
                    <span className="text-slate-500 text-lg">
                      {isExpanded ? '\u2212' : '+'}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div id={`league-round-${round.windowId}`} className="border-t border-slate-700 p-3 space-y-2">
                    {round.completed
                      ? /* ──── Completed: show results ──── */
                        round.results.map((r) => {
                          const homeTeam = world.teamBases[r.homeTeamId];
                          const awayTeam = world.teamBases[r.awayTeamId];
                          const homeWon = r.homeGoals > r.awayGoals;
                          const awayWon = r.awayGoals > r.homeGoals;
                          // 常规时间比分是唯一决定胜负的比分，加时与点球只作标注。
                          const line = formatScoreline(r);

                          return (
                            <button
                              type="button"
                              key={r.fixtureId}
                              onClick={() => handleResultClick(r)}
                              className="w-full flex items-center text-left text-sm py-2 px-3 rounded-lg hover:bg-slate-700/40 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center gap-1.5 flex-1 justify-end min-w-0">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      homeTeam?.color ?? '#64748b',
                                  }}
                                />
                                <span
                                  className={`whitespace-nowrap pr-2 ${
                                    homeWon
                                      ? 'text-green-400 font-bold'
                                      : 'text-slate-200'
                                  }`}
                                >
                                  {getTeamShortName(r.homeTeamId, world.teamBases)}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 px-2 shrink-0">
                                <span
                                  className={`font-bold text-lg ${
                                    homeWon
                                      ? 'text-green-400'
                                      : awayWon
                                      ? 'text-red-400'
                                      : 'text-slate-300'
                                  }`}
                                >
                                  {line.score}
                                </span>
                                {line.detail && (
                                  <span className="text-xs text-amber-400 ml-1">
                                    ({line.detail})
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                <span
                                  className={`whitespace-nowrap pl-2 ${
                                    awayWon
                                      ? 'text-green-400 font-bold'
                                      : 'text-slate-200'
                                  }`}
                                >
                                  {getTeamShortName(r.awayTeamId, world.teamBases)}
                                </span>
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      awayTeam?.color ?? '#64748b',
                                  }}
                                />
                              </div>
                            </button>
                          );
                        })
                      : /* ──── Upcoming: show fixtures with predictions ──── */
                        round.fixtures.map((fixture) => {
                          const homeTeam = world.teamBases[fixture.homeTeamId];
                          const awayTeam = world.teamBases[fixture.awayTeamId];
                          const homeState =
                            world.teamStates[fixture.homeTeamId];
                          const awayState =
                            world.teamStates[fixture.awayTeamId];
                          const homeCoachId = getTeamCoachId(world.coachStates, fixture.homeTeamId);
                          const awayCoachId = getTeamCoachId(world.coachStates, fixture.awayTeamId);
                          const homeCoach = homeCoachId
                            ? world.coachBases[homeCoachId] ?? null
                            : null;
                          const awayCoach = awayCoachId
                            ? world.coachBases[awayCoachId] ?? null
                            : null;

                          if (
                            !homeTeam ||
                            !awayTeam ||
                            !homeState ||
                            !awayState
                          )
                            return null;

                          const pred = predictMatch(
                            homeTeam,
                            awayTeam,
                            homeState,
                            awayState,
                            homeCoach,
                            awayCoach,
                            {
                              fixture,
                              homeSquad: world.squads[fixture.homeTeamId],
                              awaySquad: world.squads[fixture.awayTeamId],
                              globalWindowIdx: world.totalElapsedWindows,
                            },
                          );

                          return (
                            <button
                              type="button"
                              key={fixture.id}
                              onClick={() => handleFixtureClick(fixture)}
                              className="w-full text-left bg-slate-700/20 rounded-lg p-3 space-y-2 hover:bg-slate-700/40 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center">
                                <div className="flex items-center gap-1.5 flex-1 justify-end min-w-0">
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{
                                      backgroundColor: homeTeam.color,
                                    }}
                                  />
                                  <span className="text-sm font-medium text-slate-200 whitespace-nowrap" title={homeTeam.name}>
                                    {homeTeam.shortName}
                                  </span>
                                  {!fixture.isNeutralVenue && (
                                    <span className="text-xs text-green-500 shrink-0">
                                      (主)
                                    </span>
                                  )}
                                </div>
                                <div className="text-center px-3 shrink-0">
                                  <div className="text-sm font-bold text-slate-400">
                                    VS
                                  </div>
                                  <VenueTag
                                    isNeutralVenue={fixture.isNeutralVenue}
                                    className="text-[10px]"
                                  />
                                </div>
                                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                  {!fixture.isNeutralVenue && (
                                    <span className="text-xs text-slate-500 shrink-0">
                                      (客)
                                    </span>
                                  )}
                                  <span className="text-sm font-medium text-slate-200 whitespace-nowrap" title={awayTeam.name}>
                                    {awayTeam.shortName}
                                  </span>
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{
                                      backgroundColor: awayTeam.color,
                                    }}
                                  />
                                </div>
                              </div>
                              {/* Mini prediction bar */}
                              <div>
                                <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-700">
                                  <div
                                    className="bg-green-500"
                                    style={{
                                      width: `${pred.homeWinPct}%`,
                                    }}
                                  />
                                  <div
                                    className="bg-slate-400"
                                    style={{
                                      width: `${pred.drawPct}%`,
                                    }}
                                  />
                                  <div
                                    className="bg-red-500"
                                    style={{
                                      width: `${pred.awayWinPct}%`,
                                    }}
                                  />
                                </div>
                                <div className="mt-0.5 flex justify-between text-[11px]">
                                  <span className="text-green-400">
                                    {pred.homeWinPct}%
                                  </span>
                                  <span className="text-slate-500">
                                    {pred.verdict}
                                  </span>
                                  <span className="text-red-400">
                                    {pred.awayWinPct}%
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ═══════ TAB: 走势 ═══════ */}
      {tab === 'trend' && (
        <TrendChart rounds={rounds} standings={standings} world={world} />
      )}

      {/* ═══════ Match Detail Modal ═══════ */}
      <MatchDetailModal
        isOpen={selectedFixture !== null}
        onClose={closeModal}
        fixture={selectedFixture ?? undefined}
        result={selectedResult ?? undefined}
        world={world}
      />
    </PageShell>
  );
}

// ══════════════════════════════════════════════════════════════
//  Trend chart — points accumulation per round (pure CSS)
// ══════════════════════════════════════════════════════════════

function TrendChart({ rounds, standings, world }: {
  rounds: { windowId: number; windowIndex: number; label: string; completed: boolean; fixtures: MatchFixture[]; results: MatchResult[] }[];
  standings: StandingEntry[];
  world: GameWorld;
}) {
  // Build cumulative points per team per round
  const completedRounds = rounds.filter(r => r.completed && r.results.length > 0);
  if (completedRounds.length === 0) {
    return (
      <WorldProgressEmptyState
        world={world}
        title="联赛走势等待首轮落点"
        description="完成一轮联赛后，积分轨迹会在这里逐轮延伸。"
        actionLabel="查看本轮赛程"
        actionTo="/calendar"
      />
    );
  }

  const teamIds = standings.map(s => s.teamId);
  // Only show top 6 teams for readability
  const showTeams = teamIds.slice(0, Math.min(6, teamIds.length));

  // Accumulate points round by round
  const cumPoints: Record<string, number[]> = {};
  for (const tid of showTeams) cumPoints[tid] = [];

  const runningPoints: Record<string, number> = {};
  for (const tid of showTeams) runningPoints[tid] = 0;

  for (const round of completedRounds) {
    for (const r of round.results) {
      if (!showTeams.includes(r.homeTeamId) && !showTeams.includes(r.awayTeamId)) continue;
      const hw = r.homeGoals > r.awayGoals;
      const aw = r.awayGoals > r.homeGoals;
      if (showTeams.includes(r.homeTeamId)) {
        runningPoints[r.homeTeamId] += hw ? 3 : (!hw && !aw) ? 1 : 0;
      }
      if (showTeams.includes(r.awayTeamId)) {
        runningPoints[r.awayTeamId] += aw ? 3 : (!hw && !aw) ? 1 : 0;
      }
    }
    for (const tid of showTeams) {
      cumPoints[tid].push(runningPoints[tid]);
    }
  }

  const maxPts = Math.max(...showTeams.map(tid => cumPoints[tid][cumPoints[tid].length - 1] ?? 0), 1);
  const chartH = 200;
  const roundCount = completedRounds.length;

  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
        积分走势 (前{showTeams.length}名)
      </h3>

      {/* Chart area */}
      <div className="relative overflow-x-auto">
        <svg
          viewBox={`0 0 ${Math.max(roundCount * 30 + 20, 300)} ${chartH + 30}`}
          className="w-full min-w-[300px]"
          style={{ height: `${chartH + 30}px` }}
        >
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map(ratio => {
            const y = chartH - ratio * chartH + 10;
            const pts = Math.round(ratio * maxPts);
            return (
              <g key={ratio}>
                <line x1="30" y1={y} x2={roundCount * 30 + 20} y2={y} stroke="#334155" strokeWidth="0.5" />
                <text x="0" y={y + 3} fill="#64748b" fontSize="9">{pts}</text>
              </g>
            );
          })}

          {/* Team lines */}
          {showTeams.map((tid) => {
            const pts = cumPoints[tid];
            const color = world.teamBases[tid]?.color ?? '#888';
            const points = pts.map((p, i) => {
              const x = 30 + i * ((roundCount > 1 ? (roundCount * 30 - 30) / (roundCount - 1) : 0));
              const y = chartH - (p / maxPts) * chartH + 10;
              return `${x},${y}`;
            }).join(' ');

            return (
              <g key={tid}>
                <polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" points={points} opacity="0.85" />
                {/* End dot */}
                {pts.length > 0 && (
                  <circle
                    cx={30 + (pts.length - 1) * ((roundCount > 1 ? (roundCount * 30 - 30) / (roundCount - 1) : 0))}
                    cy={chartH - (pts[pts.length - 1] / maxPts) * chartH + 10}
                    r="3" fill={color}
                  />
                )}
              </g>
            );
          })}

          {/* Round labels */}
          {completedRounds.map((_, i) => {
            if (roundCount > 15 && i % 3 !== 0) return null;
            const x = 30 + i * ((roundCount > 1 ? (roundCount * 30 - 30) / (roundCount - 1) : 0));
            return <text key={i} x={x} y={chartH + 25} fill="#64748b" fontSize="8" textAnchor="middle">{i + 1}</text>;
          })}
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 mt-3">
        {showTeams.map(tid => {
          const pts = cumPoints[tid][cumPoints[tid].length - 1] ?? 0;
          return (
            <div key={tid} className="flex items-center gap-1.5 text-xs">
              <span className="w-3 h-1 rounded-full shrink-0" style={{ backgroundColor: world.teamBases[tid]?.color ?? '#888' }} />
              <Link to={`/team/${tid}`} className="text-slate-300 hover:text-blue-400">{getTeamName(tid, world.teamBases)}</Link>
              <span className="text-slate-500">{pts}分</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

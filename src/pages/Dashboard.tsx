import { lazy, Suspense, useState, useEffect, useRef, useMemo, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useSwipe } from '../utils/use-swipe';
import { describePendingTransferAutoResolve } from '../engine/transfers/transfer-window-summary';

function confirmTransferAutoResolve(world: GameWorld | null, action: string): boolean {
  const warning = describePendingTransferAutoResolve(world, action);
  return !warning || window.confirm(warning);
}
import { useGameStore } from '../store/game-store';
import { predictMatch } from '../engine/match/prediction';
import { Icon, type IconName } from '../components/Icon';
import type { MatchFixture, MatchResult } from '../types/match';
import type { GameWorld, NewsItem } from '../engine/season/season-manager';
import type { TeamBase } from '../types/team';
import type { PlayerSeasonStats } from '../types/player';
import MatchDetailModal from '../components/MatchDetailModal';
import SeasonReview from '../components/SeasonReview';
import Celebration from '../components/Celebration';
import { celebrationDuration, type CelebrationType } from '../components/celebration-types';
import { getMatchTags, shouldCelebrate } from '../components/celebration-logic';
import ResultAnimation from '../components/ResultAnimation';
import MatchLive from '../components/MatchLive';
import TeamName from '../components/TeamName';
import { VenueTag } from '../components/VenueTag';
import { pickFocusMatches } from '../engine/season/match-importance';
import { getFixtureStorylineLabel } from '../engine/season/storylines';
import { detectPlayerHighlights } from '../engine/players/player-highlights';
import { getTopScorerByTeamFromSegments } from '../engine/players/stats';
import { getSeasonTopScorerRows } from '../engine/players/player-stat-selectors';
import { leagueGoalsOf } from '../engine/players/player-stat-fields';
import { buildTeamCoachMap, getTeamCoachId } from '../engine/coaches/coach-lookup';
import {
  getTeamName,
  getTeamShortName,
  formatForm,
  getCoachName,
  getSeasonWindowDisplay,
  getStandingRank,
  getStandingPositionLabel,
  getWindowTypeLabel,
  cnRoundLabel,
} from '../utils/format';
import {
  formatMoney,
  FIRE_SALE_PRICE_MAX,
  FIRE_SALE_PRICE_MIN,
} from '../engine/economy/finance';
import { curateNewsFeed, getNewsTier } from '../engine/season/news-feed';
import TeamBadge from '../components/TeamBadge';
import ObservationThemePanel from '../components/ObservationThemePanel';
import {
  describeDashboardAction,
  shouldAutoOpenTransferMarket,
} from '../engine/observation/dashboard-action';
import { describeTransferWindowHandoff } from '../engine/transfers/transfer-window-summary';
import { IcpFiling, SegmentedControl } from '../components/ui';
import { WorldMomentFeature } from '../components/WorldMomentFeature';
import { worldMomentKindForNews } from '../components/world-moment';
import { playUiFeedback } from '../feedback/game-feedback';
import { buildObservationTheme } from '../engine/observation/observation-theme';
import { buildMatchdayNarrativeDigest } from '../engine/observation/narrative-sources';
import NarrativeDigest from '../components/NarrativeDigest';
import SeasonNarrativeOverview from '../components/SeasonNarrativeOverview';
import SeasonOpeningPanel from '../components/SeasonOpeningPanel';
import { useAdvancePreferences } from '../app/advance-preferences';
import {
  getCurrentKeyNodeGuard,
  isInspectableKeyNode,
  type KeyNodeReason,
} from '../engine/observation/key-node';
import WorldResponseLoadingState from '../components/WorldResponseLoadingState';
const ObservationPanel = lazy(() => import('../components/ObservationPanel'));
const ObservationSettlementSummary = lazy(() => import('../components/ObservationSettlementSummary'));
const loadWorldResponseSummary = () => import('../components/WorldResponseSummary');
const WorldResponseSummary = lazy(loadWorldResponseSummary);

/**
 * Distress-sale warning copy. The price is rolled per sale and can land on
 * either side of market value, so the warning quotes the band as a share of
 * market value instead of promising a fixed 三成 that is no longer true.
 */
const FIRE_SALE_PRICE_LABEL = `${Math.round(FIRE_SALE_PRICE_MIN * 100)}%–${Math.round(FIRE_SALE_PRICE_MAX * 100)}%`;

/**
 * Compact money formatter for chip display.
 * Drops decimals when |n| ≥ 10 and uses a `€` glyph.
 */
function formatMoneyChip(n: number): string {
  return formatMoney(n);
}

type TabKey = 'matchday' | 'results' | 'overview' | 'review';

function keyNodeIcon(reason: KeyNodeReason): IconName {
  switch (reason) {
    case 'starred_match': return 'star';
    case 'story_climax': return 'fire';
    case 'favorite_match': return 'target';
    case 'playoff': return 'shield';
    default: return 'trophy';
  }
}

export default function Dashboard() {
  const world = useGameStore((s) => s.world);

  if (!world) {
    return <div className="text-slate-400">正在加载...</div>;
  }
  return <DashboardContent world={world} />;
}

function DashboardContent({ world }: { world: GameWorld }) {
  const navigate = useNavigate();
  const location = useLocation();
  const lastResults = useGameStore((s) => s.lastResults);
  const lastNews = useGameStore((s) => s.lastNews);
  const getCurrentWindow = useGameStore((s) => s.getCurrentWindow);
  const favoriteTeamIds = useGameStore((s) => s.favoriteTeamIds);
  const favoriteTeamId = useGameStore((s) => s.favoriteTeamId);
  const advanceTick = useGameStore((s) => s.advanceTick);
  const lastWorldResponse = useGameStore((s) => s.lastWorldResponse);
  const transferWindowHandoff = useGameStore((s) => s.lastTransferWindowHandoff);
  const dismissTransferWindowHandoff = useGameStore((s) => s.dismissTransferWindowHandoff);
  const advancePreferences = useAdvancePreferences();

  const [activeTab, setActiveTab] = useState<TabKey>(() => (
    (location.state as { showLatestResults?: boolean } | null)?.showLatestResults ? 'results' : 'matchday'
  ));
  const [tabDirection, setTabDirection] = useState<'forward' | 'backward'>('forward');
  const prevAdvanceTick = useRef(advanceTick);
  const previousWorldResponseId = useRef(lastWorldResponse?.id ?? null);
  const tabContentRef = useRef<HTMLDivElement>(null);
  const tabScrollPositions = useRef<Record<TabKey, number>>({ matchday: 0, results: 0, overview: 0, review: 0 });

  // Modal state
  const [selectedFixture, setSelectedFixture] = useState<MatchFixture | null>(null);
  const [selectedResult, setSelectedResult] = useState<MatchResult | null>(null);
  const [celebrationType, setCelebrationType] = useState<CelebrationType | null>(null);
  const [pendingLiveCelebration, setPendingLiveCelebration] = useState<CelebrationType | null>(null);
  const [liveResult, setLiveResult] = useState<MatchResult | null>(null);
  const [liveFeatured, setLiveFeatured] = useState(false);
  const starredFixtureIds = useGameStore((s) => s.starredFixtureIds);
  const clearStarredFixtures = useGameStore((s) => s.clearStarredFixtures);

  useEffect(() => {
    if (liveResult) void loadWorldResponseSummary();
  }, [liveResult]);

  // Auto-switch to results tab + trigger live/celebration after each advance
  // (advanceTick bumps in store on every successful advance — robust across
  //  any number of advances, unlike length-based heuristics).
  useEffect(() => {
    if (advanceTick === prevAdvanceTick.current) return;
    prevAdvanceTick.current = advanceTick;

    const responseId = lastWorldResponse?.id ?? null;
    if (responseId && responseId !== previousWorldResponseId.current) {
      tabScrollPositions.current.results = 0;
      if (activeTab === 'results' && tabContentRef.current) {
        tabContentRef.current.scrollTop = 0;
      }
    }
    previousWorldResponseId.current = responseId;

    const prevWindow = world?.seasonState.calendar[world.seasonState.currentWindowIndex - 1];
    if (!prevWindow && !lastWorldResponse) return;
    const completedWindowType = lastWorldResponse?.seasonChanged
      ? 'season_end'
      : prevWindow?.type ?? lastResults[0]?.competitionType ?? 'league';
    const completedWindowLabel = lastWorldResponse?.toLabel ?? prevWindow?.label ?? '';
    const nextCelebration = shouldCelebrate(completedWindowType, completedWindowLabel, lastResults);
    if (lastResults.length === 0) {
      setPendingLiveCelebration(null);
      setCelebrationType(nextCelebration);
      return;
    }

    // Priority 1: starred fixture in this batch → auto-live the first one
    const starredHit = starredFixtureIds.length > 0
      ? lastResults.find((r) => starredFixtureIds.includes(r.fixtureId))
      : undefined;
    // Priority 2: cup final
    const finalResult = lastResults.find(r =>
      r.roundLabel === 'Final' || r.roundLabel === '决赛'
    );
    if (starredHit) {
      setLiveFeatured(true);
      setLiveResult(starredHit);
      setPendingLiveCelebration(nextCelebration);
      // Clear starred (one-shot per advance)
      clearStarredFixtures();
    } else if (!advancePreferences.stayOnCurrentView && finalResult) {
      setLiveFeatured(true);
      setLiveResult(finalResult);
      setPendingLiveCelebration(nextCelebration);
    } else if (!advancePreferences.stayOnCurrentView) {
      setTabDirection('forward');
      setActiveTab('results');
      setPendingLiveCelebration(null);
      if (nextCelebration) setCelebrationType(nextCelebration);
    } else {
      setPendingLiveCelebration(null);
      setCelebrationType(nextCelebration);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advanceTick]);

  const currentWindow = getCurrentWindow();

  // v20 — auto-redirect to /market when transfer window opens
  useEffect(() => {
    if (shouldAutoOpenTransferMarket({
      transferWindowStatus: world?.transferWindow?.status,
      pathname: window.location.pathname,
      hasWorldResponse: Boolean(lastWorldResponse),
      windowType: currentWindow?.type,
    })) {
      navigate('/market');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world?.transferWindow?.status, lastWorldResponse?.id, currentWindow?.type]);
  // The first-observation onboarding belongs to the first window that actually
  // has a match. Seasons now open on a fixture-less `pre_season` window, so
  // "index 0" is no longer the same thing as "the opening matchday" — keying off
  // `totalElapsedWindows` plus a real fixture keeps the 01/02/03 path pointing
  // at a round it can actually walk through.
  const openingObservation = world.seasonState.seasonNumber === 1
    && world.totalElapsedWindows === 0
    && (currentWindow?.fixtures.length ?? 0) > 0;
  const transferWindowPresentation = transferWindowHandoff
    ? describeTransferWindowHandoff(transferWindowHandoff)
    : null;

  // Find the matching fixture for a result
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

  // Check if we have a completed season to review
  const lastCompletedSeason = world.honorHistory.length > 0
    ? world.honorHistory[world.honorHistory.length - 1].seasonNumber
    : null;
  const hasSeasonReview = lastCompletedSeason !== null;

  // teamId → coachId map for the current coach assignments. Used by the
  // favorite-team cards (top of dashboard) and any per-fixture lookups
  // further down. Memoised so the whole render does N=1 walks instead of
  // recomputing on every team card.
  const teamCoachMap = useMemo(
    () => buildTeamCoachMap(world.coachStates),
    [world],
  );

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'matchday', label: '比赛日' },
    { key: 'results', label: '战报' },
    { key: 'overview', label: '总览' },
    ...(hasSeasonReview ? [{ key: 'review' as TabKey, label: `S${lastCompletedSeason}档案` }] : []),
  ];

  const selectTab = (nextTab: TabKey) => {
    if (nextTab === activeTab) return;
    tabScrollPositions.current[activeTab] = tabContentRef.current?.scrollTop ?? 0;
    const currentIndex = tabs.findIndex(tab => tab.key === activeTab);
    const nextIndex = tabs.findIndex(tab => tab.key === nextTab);
    setTabDirection(nextIndex >= currentIndex ? 'forward' : 'backward');
    setActiveTab(nextTab);
  };

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (tabContentRef.current) {
        tabContentRef.current.scrollTop = tabScrollPositions.current[activeTab] ?? 0;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab]);

  // Mobile swipe — left/right between tabs
  const tabSwipeRef = useSwipe<HTMLDivElement>({
    ignoreVertical: true,
    onSwipeLeft: () => {
      const idx = tabs.findIndex(t => t.key === activeTab);
      if (idx >= 0 && idx < tabs.length - 1) selectTab(tabs[idx + 1].key);
    },
    onSwipeRight: () => {
      const idx = tabs.findIndex(t => t.key === activeTab);
      if (idx > 0) selectTab(tabs[idx - 1].key);
    },
  });

  return (
    <div
      data-testid="dashboard"
      data-opening={openingObservation ? 'true' : undefined}
      className="dashboard-shell max-w-6xl flex flex-col h-full tabular-nums"
    >
      <DashboardMasthead world={world} currentWindow={currentWindow} favoriteTeamId={favoriteTeamId} />

      {transferWindowHandoff && (
        <section
          data-testid="transfer-window-handoff-summary"
          className="mt-2 border-y border-cyan-700/35 bg-cyan-950/15 px-3 py-3 text-xs text-slate-300"
          aria-label={`S${transferWindowHandoff.season}转会窗口处理结果`}
        >
          <div className="flex items-start gap-3">
            <Icon name="handshake" size={18} className="mt-0.5 shrink-0 text-cyan-300" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-slate-100">S{transferWindowHandoff.season} 转会窗口已交接</h2>
                <span className="rounded-sm bg-cyan-900/40 px-1.5 py-0.5 text-[11px] text-cyan-200">
                  {transferWindowHandoff.mode === 'auto' ? '自动处理' : '按当前决定完成'}
                </span>
              </div>
              <p className="mt-1 leading-5 text-slate-300">
                {transferWindowPresentation?.conclusion}
              </p>
              <p className="text-[11px] text-slate-500">
                {transferWindowPresentation?.cashChanged
                  ? `现金变化 · ${transferWindowHandoff.cashChanges.filter(change => change.delta !== 0).map(change => (
                    `${change.teamName} ${change.delta > 0 ? '+' : ''}${formatMoney(change.delta)}`
                  )).join('、')}`
                  : '现金无变化'}
              </p>
              {(transferWindowPresentation?.details.length ?? 0) > 0 && (
                <details className="mt-1 text-[11px] text-slate-500">
                  <summary className="min-h-11 cursor-pointer py-3 text-cyan-300 sm:min-h-0 sm:py-0">查看处理明细</summary>
                  <p className="pb-1 leading-5">{transferWindowPresentation?.details.join(' · ')}</p>
                </details>
              )}
            </div>
            <button
              type="button"
              onClick={dismissTransferWindowHandoff}
              aria-label="关闭转会窗口处理摘要"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-800 hover:text-slate-200"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </section>
      )}

      {/* ═══════ Favorite Team Cards (up to 3) ═══════ */}
      {favoriteTeamIds.length > 0 && (() => {
        // Surface any negative-cash favorites as a Phase H alert banner.
        const broke = favoriteTeamIds.filter(tid => (world.teamFinances?.[tid]?.cash ?? 0) < 0);
        if (broke.length === 0) return null;
        return (
          <div className="bg-red-950/40 border border-red-800/50 text-red-200 rounded-lg px-3 py-2 text-xs flex items-start gap-2">
            <span className="text-red-300"><Icon name="warning" size={14} /></span>
            <div className="min-w-0">
              <div className="font-semibold mb-0.5">财政告急</div>
              <div className="text-[11px] text-red-300/90">
                {broke.map((tid, i) => {
                  const t = world.teamBases[tid];
                  const cash = world.teamFinances?.[tid]?.cash ?? 0;
                  return (
                    <span key={tid}>
                      {i > 0 && '、'}
                      <Link to={`/team/${tid}`} className="text-red-200 hover:text-white underline-offset-2 hover:underline">
                        {t?.name ?? tid}
                      </Link> ({formatMoney(cash)})
                    </span>
                  );
                })}
                {' '}—— 赛季结束时将以市价 {FIRE_SALE_PRICE_LABEL} 的随机价格被迫甩卖 €30M+ 球员（若有顶级买家），现金只能部分缓解。
              </div>
            </div>
          </div>
        );
      })()}
      {favoriteTeamIds.length > 0 && (
        <section data-testid="favorite-team-summaries" className="observer-club-strip mt-2" aria-label="关注球队">
          {favoriteTeamIds.map((tid) => {
            const fav = world.teamBases[tid];
            const favState = world.teamStates[tid];
            if (!fav || !favState) return null;
            const standings = favState.leagueLevel === 1 ? world.league1Standings : favState.leagueLevel === 2 ? world.league2Standings : world.league3Standings;
            const posEntry = standings.find(s => s.teamId === tid);
            const positionLabel = getStandingPositionLabel(standings, tid);
            const pts = posEntry?.points ?? 0;
            const coachName = (() => {
              const cid = teamCoachMap.get(tid);
              return cid ? getCoachName(cid, world.coachBases) : '无';
            })();
            const nextFixture = currentWindow?.fixtures.find(f => f.homeTeamId === tid || f.awayTeamId === tid);
            const opponentId = nextFixture ? (nextFixture.homeTeamId === tid ? nextFixture.awayTeamId : nextFixture.homeTeamId) : null;
            const cash = world.teamFinances?.[tid]?.cash ?? 0;
            const cashTone = cash < 0 ? 'finance-negative' : cash < 10 ? 'finance-warning' : 'finance-positive';

            const isPrimary = tid === favoriteTeamId;
            return (
              <article
                key={tid}
                data-primary={isPrimary}
                className="observer-club-summary px-3 py-2"
                style={{ '--club-color': fav.color ?? '#7f9184' } as CSSProperties}
              >
                {/* Row 1 — identity + standings + form. Single line on sm+, wraps on mobile. */}
                <div className="flex items-center gap-2 sm:gap-3 text-xs">
                  <TeamBadge teamId={tid} shortName={fav.shortName} color={fav.color} size={28} />
                  <Link
                    to={`/team/${tid}`}
                    // 内联链接在触屏上只有 16px 高，够不到 24×24 的命中区底线；这一行本来就被 28px 的队徽撑高，补到 24px 不会改变行高。
                    className="inline-flex min-h-6 shrink-0 items-center whitespace-nowrap font-semibold text-[var(--text-primary)] hover:text-white"
                    title={fav.name}
                  >
                    <span className="sm:hidden">{fav.shortName}</span>
                    <span className="hidden sm:inline">{fav.name}</span>
                  </Link>
                  {isPrimary && <span className="observer-primary-label shrink-0 px-1.5 py-0.5 text-[11px] font-semibold">主要观察</span>}
                  <span data-testid="favorite-team-standing" className="text-[var(--text-muted)] shrink-0">{positionLabel} · {pts}分 · OVR {fav.overall}</span>
                  <div className="flex gap-0.5 shrink-0 ml-auto">
                    {formatForm(favState.recentForm.slice(-5)).map((f, i) => (
                      <span key={i} className={`w-4 h-4 rounded text-[11px] font-bold text-white flex items-center justify-center ${f.color}`}>{f.label}</span>
                    ))}
                  </div>
                </div>
                {/* Row 2 — cash / coach / next fixture. Always visible (no horizontal scroll). */}
                <div className={`${isPrimary ? 'flex' : 'hidden sm:flex'} items-center gap-2 sm:gap-3 mt-1.5 text-[11px] sm:text-xs flex-wrap pl-8`}>
                  <span className={`inline-flex items-center gap-0.5 ${cashTone}`} title="球队现金">
                    <Icon name="money" size={12} /> {formatMoneyChip(cash)}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400 truncate inline-flex items-center gap-0.5" title={`主帅 ${coachName}`}>
                    <Icon name="tie" size={12} /> {coachName}
                  </span>
                  {opponentId && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-400">
                        下场 vs <span className="text-slate-200">{getTeamName(opponentId, world.teamBases)}</span>
                        {nextFixture?.isNeutralVenue ? (
                          <VenueTag
                            isNeutralVenue
                            icon
                            className="ml-1 text-[11px]"
                          />
                        ) : (
                          <span className="text-slate-500">{nextFixture?.homeTeamId === tid ? ' (主)' : ' (客)'}</span>
                        )}
                      </span>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* ═══════ Tab Bar ═══════ */}
      <SegmentedControl
        value={activeTab}
        onChange={selectTab}
        ariaLabel="主页视图"
        scrollable
        className="dashboard-tabs mt-2 w-full"
        options={tabs.map(tab => ({
          value: tab.key,
          label: (
            <>
              {tab.label}
              {tab.key === 'results' && lastResults.length > 0 && (
                <span className="ml-1 text-[11px] opacity-75">({lastResults.length})</span>
              )}
            </>
          ),
        }))}
      />

      {/* ═══════ Tab Content (swipe left/right to switch tabs on mobile) ═══════ */}
      <div
        ref={(node) => {
          tabSwipeRef.current = node;
          tabContentRef.current = node;
        }}
        data-testid="dashboard-tab-content"
        data-tab-direction={tabDirection}
        onScroll={event => { tabScrollPositions.current[activeTab] = event.currentTarget.scrollTop; }}
        className="dashboard-tab-content flex-1 overflow-auto pt-4 pb-2 touch-pan-y"
        key={activeTab}
      >
        {activeTab === 'matchday' && (
          <MatchdayTab
            world={world}
            currentWindow={currentWindow}
            lastResults={lastResults}
            onFixtureClick={handleFixtureClick}
          />
        )}

        {activeTab === 'results' && (
          <ResultsTab
            key={`results-${advanceTick}`}
            world={world}
            lastResults={lastResults}
            lastNews={lastNews}
            onResultClick={handleResultClick}
            onLiveView={(r) => {
              setPendingLiveCelebration(null);
              setLiveFeatured(false);
              setLiveResult(r);
            }}
            onSeasonReview={() => selectTab('review')}
            onObserveNext={() => selectTab('matchday')}
          />
        )}

        {activeTab === 'overview' && <OverviewTab world={world} />}

        {activeTab === 'review' && lastCompletedSeason && (
          <>
            <SeasonReview world={world} seasonNumber={lastCompletedSeason} />
            <SeasonArchiveHandoff
              world={world}
              archivedSeason={lastCompletedSeason}
              onObserveNext={() => selectTab('matchday')}
            />
          </>
        )}
        <IcpFiling />
      </div>

      {/* ═══════ Live Match View ═══════ */}
      {liveResult && (
        <MatchLive
          result={liveResult}
          teamBases={world.teamBases}
          featured={liveFeatured}
          onClose={() => {
            setLiveResult(null);
            setLiveFeatured(false);
            setTabDirection('forward');
            setActiveTab('results');
            if (pendingLiveCelebration) setCelebrationType(pendingLiveCelebration);
            setPendingLiveCelebration(null);
          }}
        />
      )}

      {/* ═══════ Celebration ═══════ */}
      {celebrationType && (
        <Celebration
          key={`${advanceTick}-${celebrationType}`}
          active
          type={celebrationType}
          duration={celebrationDuration(celebrationType)}
          seed={advanceTick}
        />
      )}

      {/* ═══════ Match Detail Modal ═══════ */}
      <MatchDetailModal
        isOpen={selectedFixture !== null}
        onClose={closeModal}
        fixture={selectedFixture ?? undefined}
        result={selectedResult ?? undefined}
        world={world}
      />
    </div>
  );
}

function DashboardMasthead({
  world,
  currentWindow,
  favoriteTeamId,
}: {
  world: GameWorld;
  currentWindow: ReturnType<ReturnType<typeof useGameStore.getState>['getCurrentWindow']>;
  favoriteTeamId: string | null;
}) {
  const {
    completedWindows,
    totalWindows,
    currentWindowNumber,
  } = getSeasonWindowDisplay(
    world.seasonState.calendar,
    world.seasonState.currentWindowIndex,
  );
  const primaryTeam = favoriteTeamId ? world.teamBases[favoriteTeamId] : null;
  const progress = totalWindows > 0 ? (completedWindows / totalWindows) * 100 : 0;

  return (
    <section className="season-masthead" aria-labelledby="season-desk-title">
      <div className="season-masthead-index" aria-label={`第 ${world.seasonState.seasonNumber} 赛季`}>
        <span>SEASON</span>
        <strong>{String(world.seasonState.seasonNumber).padStart(2, '0')}</strong>
      </div>
      <div className="season-masthead-copy min-w-0">
        <div className="ui-eyebrow text-[10px] text-[var(--competition-gold)]">
          OBSERVATION DESK · {currentWindow ? getWindowTypeLabel(currentWindow.type) : 'SEASON FILED'}
        </div>
        <h1 id="season-desk-title" className="ui-page-title pt-1">
          第 {world.seasonState.seasonNumber} 赛季观察台
        </h1>
        <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]" title={currentWindow?.label}>
          {currentWindow?.label ?? '本赛季全部窗口已完成'}
        </p>
      </div>
      <div className="season-masthead-status">
        {primaryTeam ? (
          <Link to={`/team/${primaryTeam.id}`} className="season-primary-club" title={`主要观察：${primaryTeam.name}`}>
            <TeamBadge teamId={primaryTeam.id} shortName={primaryTeam.shortName} color={primaryTeam.color} size={28} />
            <span>
              <small>主要观察</small>
              <strong>{primaryTeam.shortName}</strong>
            </span>
          </Link>
        ) : (
          <div className="season-primary-club" data-neutral="true">
            <Icon name="eye" size={18} />
            <span><small>观察视角</small><strong>全局</strong></span>
          </div>
        )}
        <div className="season-window-counter" data-testid="dashboard-window-progress">
          <span>窗口</span>
          <strong>{currentWindowNumber ?? totalWindows}<small>/{totalWindows}</small></strong>
        </div>
      </div>
      <div className="season-progress-track" aria-hidden="true">
        <span style={{ transform: `scaleX(${progress / 100})` }} />
      </div>
    </section>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  Tab: 比赛日
// ══════════════════════════════════════════════════════════════════════

export function MatchdayTab({
  world,
  currentWindow,
  lastResults,
  onFixtureClick,
}: {
  world: GameWorld;
  currentWindow: ReturnType<ReturnType<typeof useGameStore.getState>['getCurrentWindow']>;
  lastResults: MatchResult[];
  onFixtureClick: (f: MatchFixture) => void;
}) {
  const favoriteTeamIds = useGameStore((s) => s.favoriteTeamIds);
  const favoriteTeamId = useGameStore((s) => s.favoriteTeamId);
  const starredFixtureIds = useGameStore((s) => s.starredFixtureIds);
  const toggleStarFixture = useGameStore((s) => s.toggleStarFixture);
  const observationThemePreference = useGameStore((s) => s.observationThemePreference);
  const setObservationThemePreference = useGameStore((s) => s.setObservationThemePreference);
  const favoritePlayerIds = useGameStore((s) => s.favoritePlayerIds);
  const narrativeMemory = useGameStore((s) => s.narrativeMemory);
  const advanceWindow = useGameStore((s) => s.advanceWindow);
  const isAdvancing = useGameStore((s) => s.isAdvancing);
  const currentKeyNode = useMemo(
    () => getCurrentKeyNodeGuard(world, favoriteTeamIds, starredFixtureIds),
    [favoriteTeamIds, starredFixtureIds, world],
  );

  // Player highlights from the last batch of results — capped at 3.
  // Position is refined from `world.squads` when possible (the helper only
  // infers from event mix, but we have the real player record here).
  // Hooks live BEFORE the early returns so the call order stays stable.
  const playerHighlights = useMemo(() => {
    const detected = detectPlayerHighlights(lastResults);
    return detected.slice(0, 3).map(h => {
      // Refine position from the actual squad record (if the player still
      // resolves — they will, since lastResults is the latest batch).
      const squadPlayer = world.squads[h.teamId]?.find(p => p.uuid === h.playerId);
      return {
        ...h,
        position: squadPlayer?.position ?? h.position,
      };
    });
  }, [lastResults, world.squads]);

  // Per-team top scorer map — recomputed when club segments or fallback totals change.
  // Used by the FixtureCard "射手 X N球" lines on each side.
  const teamTopScorers = useMemo(
    () => getTopScorerByTeamFromSegments(world.playerStatSegments, world.playerStats),
    [world.playerStatSegments, world.playerStats],
  );

  // Advancing first toggles `isAdvancing` so feedback can paint before the
  // simulation starts. Keep the bounded world scan out of that feedback-only
  // render; none of its inputs change until a new world is committed.
  const matchdayNarrative = useMemo(() => {
    if (!currentWindow) return null;
    const focusMatches = pickFocusMatches(
      currentWindow.fixtures,
      world,
      favoriteTeamIds,
      2,
      favoriteTeamId,
    );
    const observationTheme = buildObservationTheme(
      world,
      favoriteTeamId,
      observationThemePreference,
    );
    return {
      focusMatches,
      digest: buildMatchdayNarrativeDigest({
        world,
        currentWindow,
        observationTheme,
        focusMatches,
        playerHighlights,
        favoriteTeamIds,
        favoritePlayerIds,
        primaryFavoriteTeamId: favoriteTeamId,
        memory: narrativeMemory,
      }),
    };
  }, [
    currentWindow,
    favoritePlayerIds,
    favoriteTeamId,
    favoriteTeamIds,
    narrativeMemory,
    observationThemePreference,
    playerHighlights,
    world,
  ]);

  if (!currentWindow) {
    return (
      <div className="text-center py-12">
        <p className="text-lg font-semibold text-slate-300">赛季已结束</p>
        <p className="text-sm text-slate-500 mt-1">所有赛事已完成，请查看总览或历史荣誉页面</p>
      </div>
    );
  }

  // The opening window is fixture-less by design and still has content to
  // show, so it must not fall into the empty-stage branch.
  if (currentWindow.fixtures.length === 0 && currentWindow.type !== 'pre_season') {
    return (
      <div className="text-center py-12">
        <p className="text-sm text-slate-500">本阶段无比赛安排</p>
      </div>
    );
  }

  // `currentWindow` guarantees a derived narrative payload above.
  const { focusMatches, digest: narrativeDigest } = matchdayNarrative!;
  const focusFixtureIds = new Set(focusMatches.map((f) => f.fixture.id));
  const observationRelationFixtureIds = new Set(narrativeDigest.observationRelationFixtureIds);
  const pulseRelationFixtureIds = new Set([
    ...(narrativeDigest.feature?.fixtureIds ?? []),
    ...narrativeDigest.signals.flatMap(item => item.fixtureIds ?? []),
  ]);
  const isOpeningObservation = world.seasonState.seasonNumber === 1
    && world.totalElapsedWindows === 0
    && currentWindow.fixtures.length > 0;
  const inspectableKeyNode = currentWindow.fixtures.length > 0
    && isInspectableKeyNode(currentKeyNode)
    ? currentKeyNode
    : null;
  const actionPresentation = describeDashboardAction({
    phase: 'matchday',
    hasPendingJudgment: Boolean(world.pendingObservationJudgment),
    hasStarredFocus: focusMatches.some(entry => starredFixtureIds.includes(entry.fixture.id)),
    isAdvancing,
    isOpeningObservation,
  });

  // Group every fixture so headers keep truthful counts. Focus fixtures are
  // omitted only from the expanded card grid because they already appear above.
  const groupMap = new Map<string, MatchFixture[]>();

  for (const f of currentWindow.fixtures) {
    const key = f.competitionName || f.competitionType;
    if (!groupMap.has(key)) groupMap.set(key, []);
    groupMap.get(key)!.push(f);
  }

  // Ordered: 顶级 → 甲级 → 乙级 → others
  const order = ['顶级联赛', '甲级联赛', '乙级联赛'];
  const sorted = [...groupMap.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]);
    const ib = order.indexOf(b[0]);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const primaryTeam = favoriteTeamId ? world.teamBases[favoriteTeamId] : null;
  const openNarrativeFixture = (fixtureId: string) => {
    const fixture = world.seasonState.calendar
      .flatMap(window => window.fixtures)
      .find(item => item.id === fixtureId);
    if (fixture) onFixtureClick(fixture);
  };

  return (
    <div className="space-y-5">
      <section
        data-testid="observation-runway"
        data-opening={isOpeningObservation ? 'true' : undefined}
        className="observation-runway"
      >
        <div className="flex min-h-11 items-center gap-2 border-b border-slate-700/60 px-3 py-2">
          <Icon name="eye" size={16} className="shrink-0 text-emerald-400" />
          <span className="shrink-0 text-xs font-bold text-slate-100">
            {isOpeningObservation
              ? '首次观察'
              : currentWindow.type === 'pre_season'
                ? '开幕'
                : '本轮观察'}
          </span>
          {isOpeningObservation ? (
            <ol className="opening-observation-path" aria-label="首次观察路线">
              <li><strong>01</strong><span>主题</span></li>
              <li><strong>02</strong><span>焦点</span></li>
              <li><strong>03</strong><span>揭晓</span></li>
            </ol>
          ) : primaryTeam ? (
            <>
              <span className="text-slate-700">|</span>
              <TeamBadge
                teamId={primaryTeam.id}
                shortName={primaryTeam.shortName}
                color={primaryTeam.color}
                size={22}
              />
              <Link
                to={`/team/${primaryTeam.id}`}
                // 行本身是 min-h-11；给链接补纵向内边距把命中区撑到 40px，文字仍在行内居中，截断照旧。
                className="min-w-0 truncate py-3 text-xs font-semibold text-blue-300 hover:text-blue-200"
                title={primaryTeam.name}
              >
                {primaryTeam.shortName}
              </Link>
            </>
          ) : null}
          {!isOpeningObservation && (
            <span className="ml-auto min-w-0 truncate text-right text-[11px] text-slate-500" title={currentWindow.label}>
              {currentWindow.label}
            </span>
          )}
        </div>

        {inspectableKeyNode && !isOpeningObservation && (
          <div
            data-testid="key-node-brief"
            data-key-node-reason={inspectableKeyNode.reason}
            className="key-node-brief"
          >
            <Icon
              name={keyNodeIcon(inspectableKeyNode.reason)}
              size={18}
              className="shrink-0 text-amber-300"
              accent="#f4c85b"
            />
            <div className="min-w-0 flex-1">
              <div className="ui-eyebrow text-[10px] text-amber-300">
                KEY NODE · {inspectableKeyNode.reasonLabel}
              </div>
              <p className="mt-0.5 text-xs leading-5 text-slate-300">
                {inspectableKeyNode.detail}
              </p>
            </div>
            <span className="hidden max-w-44 shrink-0 truncate text-right text-[11px] text-slate-500 sm:block" title={inspectableKeyNode.windowLabel}>
              {inspectableKeyNode.windowLabel}
            </span>
          </div>
        )}

        <ObservationThemePanel
          world={world}
          primaryTeamId={favoriteTeamId}
          preference={observationThemePreference}
          onPreferenceChange={setObservationThemePreference}
          embedded
          compact={isOpeningObservation}
        />

        {/* Focus matches stay inside the same observation flow. */}
        {focusMatches.length > 0 && (
          <section data-testid="focus-matches" className="border-t border-amber-700/35 px-3 py-2 sm:py-2.5">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-400">
              <Icon name="fire" size={16} accent="#f97316" /><span>本轮焦点战</span>
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {focusMatches.map(({ fixture, importance }, focusIndex) => {
                const ht = world.teamBases[fixture.homeTeamId];
                const at = world.teamBases[fixture.awayTeamId];
                if (!ht || !at) return null;
                const isStarred = starredFixtureIds.includes(fixture.id);
                const storylineLabel = getFixtureStorylineLabel(
                  world,
                  fixture.homeTeamId,
                  fixture.awayTeamId,
                );
                const relationLabel = observationRelationFixtureIds.has(fixture.id)
                  ? '与观察主题同线'
                  : pulseRelationFixtureIds.has(fixture.id)
                    ? '与世界脉搏同线'
                    : null;
                const observedTeamId = favoriteTeamId
                  && (fixture.homeTeamId === favoriteTeamId || fixture.awayTeamId === favoriteTeamId)
                  ? favoriteTeamId
                  : null;
                const observedScorer = observedTeamId ? teamTopScorers[observedTeamId] : undefined;
                const observedSquad = observedTeamId ? world.squads[observedTeamId] ?? [] : [];
                const keyPlayer = observedScorer
                  ? observedSquad.find(player => player.uuid === observedScorer.playerId)
                  : observedSquad.reduce<(typeof observedSquad)[number] | null>(
                      (best, player) => !best || player.rating > best.rating ? player : best,
                      null,
                    );
                const keyPlayerLabel = keyPlayer
                  ? observedScorer && observedScorer.goals > 0
                    ? `${keyPlayer.name} ${observedScorer.goals}球`
                    : `${keyPlayer.name} 评分${keyPlayer.rating}`
                  : null;
                const displayReasons = relationLabel
                  ? importance.reasons.filter(reason => !reason.includes('观察球队出战'))
                  : importance.reasons;
                const reasonLimit = Math.max(
                  0,
                  (storylineLabel || relationLabel ? 2 : 3) - (keyPlayerLabel ? 1 : 0),
                );
                return (
                  <div
                    key={fixture.id}
                    data-fixture-id={fixture.id}
                    data-secondary={focusIndex > 0 ? 'true' : 'false'}
                    className="matchday-focus-fixture"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playUiFeedback(isStarred ? 'toggle_off' : 'toggle_on');
                        toggleStarFixture(fixture.id);
                      }}
                      data-testid="focus-watch-toggle"
                      aria-label={isStarred ? '取消锁定焦点观战' : '锁定本场并在推进后无剧透观战'}
                      aria-pressed={isStarred}
                      className={`focus-watch-toggle press-scale inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center border transition-[color,background-color,border-color,box-shadow] ${isStarred ? 'border-amber-400/60 bg-amber-400/12 text-amber-300 shadow-[0_0_0_3px_rgba(251,191,36,0.08)]' : 'border-transparent bg-black/20 text-slate-500 hover:border-slate-600 hover:bg-slate-800 hover:text-slate-200'}`}
                      title={isStarred ? '已锁定无剧透观战' : '推进后直接进入无剧透直播'}
                    >
                      <Icon name={isStarred ? 'lock' : 'eye'} size={18} />
                    </button>
                    <button
                      type="button"
                      className="focus-fixture-open min-w-0 text-left"
                      onClick={() => onFixtureClick(fixture)}
                      aria-label={`查看 ${ht.name} 对 ${at.name} 的赛前信息`}
                    >
                      <div className="focus-fixture-main mb-1 flex items-center justify-between">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
                        <TeamBadge teamId={fixture.homeTeamId} shortName={ht.shortName} color={ht.color} size={26} />
                        <span className="truncate font-semibold text-slate-100" title={ht.name}>
                          <span className="sm:hidden">{ht.shortName}</span>
                          <span className="hidden sm:inline">{ht.name}</span>
                        </span>
                        <span className="mx-0.5 text-slate-500">vs</span>
                        <span className="truncate font-semibold text-slate-100" title={at.name}>
                          <span className="sm:hidden">{at.shortName}</span>
                          <span className="hidden sm:inline">{at.name}</span>
                        </span>
                        <TeamBadge teamId={fixture.awayTeamId} shortName={at.shortName} color={at.color} size={26} />
                      </div>
                    </div>
                    <div className="focus-fixture-details flex flex-wrap gap-1">
                      {relationLabel ? (
                        <span className="rounded bg-emerald-900/35 px-1.5 py-0.5 text-[11px] text-emerald-200">
                          {relationLabel}
                        </span>
                      ) : storylineLabel ? (
                        <span className="rounded bg-emerald-900/35 px-1.5 py-0.5 text-[11px] text-emerald-200">
                          {storylineLabel}
                        </span>
                      ) : null}
                      {keyPlayerLabel && (
                        <span className="rounded bg-sky-900/35 px-1.5 py-0.5 text-[11px] text-sky-200">
                          关键球员 {keyPlayerLabel}
                        </span>
                      )}
                      {displayReasons.slice(0, reasonLimit).map((r, i) => (
                        <span key={i} className="rounded bg-amber-900/30 px-1.5 py-0.5 text-[11px] text-amber-200">{r}</span>
                      ))}
                      <span className="ml-auto text-[11px] text-slate-500">{fixture.competitionName} · {cnRoundLabel(fixture.roundLabel)}</span>
                    </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {currentWindow.type === 'pre_season' ? (
          // ObservationPanel is built around a match prediction and renders
          // nothing without a fixture — which would take the advance button
          // with it. The opening window gets its own control.
          <div className="border-t border-slate-700/60 px-3 py-2.5">
            <button
              type="button"
              data-testid="season-opening-advance"
              aria-label="看完开幕内容并进入联赛首轮"
              aria-busy={isAdvancing}
              disabled={isAdvancing}
              onClick={() => {
                if (!confirmTransferAutoResolve(world, '推进')) return;
                playUiFeedback('advance');
                void advanceWindow();
              }}
              className="ui-action-feedback flex min-h-11 w-full items-center justify-center gap-2 rounded bg-[var(--action)] px-3 text-white transition-colors hover:bg-[var(--action-hover)] disabled:cursor-not-allowed disabled:bg-[var(--surface-raised)] disabled:text-[var(--text-disabled)]"
            >
              <Icon name="play" size={16} />
              <span className="text-xs font-semibold">{isAdvancing ? '推进中' : '进入联赛'}</span>
              <span className="hidden text-[11px] text-white/65 sm:inline">开幕 → 首轮</span>
            </button>
          </div>
        ) : (
          <div className="border-t border-slate-700/60 px-3 py-2.5">
            <Suspense fallback={<div aria-hidden className="h-11 w-full rounded border border-slate-700 bg-slate-900/50" />}>
              <ObservationPanel
                world={world}
                fixtures={focusMatches.length > 0 ? focusMatches.map(entry => entry.fixture) : currentWindow.fixtures.slice(0, 2)}
                embedded
                advanceAction={{
                  isAdvancing,
                  label: actionPresentation.label,
                  ariaLabel: actionPresentation.ariaLabel,
                  stageLabel: getWindowTypeLabel(currentWindow.type),
                  onAdvance: () => {
                    if (!confirmTransferAutoResolve(world, '推进')) return;
                    void advanceWindow();
                  },
                }}
              />
            </Suspense>
          </div>
        )}
      </section>

      {currentWindow.type === 'pre_season' ? (
        // The opening window has no fixtures, so the matchday digest and the
        // fixture grid would both render empty. The draw and the pre-season
        // read take their place.
        <SeasonOpeningPanel world={world} favoriteTeamIds={favoriteTeamIds} />
      ) : (
        <>
          <NarrativeDigest
            digest={narrativeDigest}
            windowLabel={currentWindow.label}
            onFixtureClick={openNarrativeFixture}
          />

          <FixtureGroupList
            key={`${world.seasonState.seasonNumber}:${world.seasonState.currentWindowIndex}`}
            groups={sorted}
            world={world}
            primaryTeamId={favoriteTeamId}
            focusFixtureIds={focusFixtureIds}
            teamTopScorers={teamTopScorers}
            onFixtureClick={onFixtureClick}
          />
        </>
      )}
    </div>
  );
}

const FIXTURE_GROUP_TONES: Record<string, string> = {
  '顶级联赛': 'bg-amber-500',
  '甲级联赛': 'bg-blue-500',
  '乙级联赛': 'bg-emerald-500',
};

function initialFixtureGroup(
  groups: Array<[string, MatchFixture[]]>,
  primaryTeamId: string | null,
): string | null {
  if (primaryTeamId) {
    const observed = groups.find(([, fixtures]) => fixtures.some(fixture => (
      fixture.homeTeamId === primaryTeamId || fixture.awayTeamId === primaryTeamId
    )));
    if (observed) return observed[0];
  }
  return groups[0]?.[0] ?? null;
}

export function FixtureGroupList({
  groups,
  world,
  primaryTeamId,
  focusFixtureIds,
  teamTopScorers,
  onFixtureClick,
}: {
  groups: Array<[string, MatchFixture[]]>;
  world: GameWorld;
  primaryTeamId: string | null;
  focusFixtureIds: ReadonlySet<string>;
  teamTopScorers: Record<string, PlayerSeasonStats>;
  onFixtureClick: (fixture: MatchFixture) => void;
}) {
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    const initial = initialFixtureGroup(groups, primaryTeamId);
    return new Set(initial ? [initial] : []);
  });
  const totalFixtures = groups.reduce((sum, [, fixtures]) => sum + fixtures.length, 0);

  if (groups.length === 0) return null;

  const toggleGroup = (groupName: string) => {
    setExpandedGroups(current => {
      const next = new Set(current);
      if (next.has(groupName)) next.delete(groupName);
      else next.add(groupName);
      return next;
    });
  };

  return (
    <section data-testid="fixture-groups" className="border-y border-slate-700/60 bg-slate-950/15">
      <div className="flex min-h-11 items-center gap-2 px-3 py-2">
        <Icon name="bracket" size={15} className="text-slate-400" />
        <h3 className="text-xs font-semibold text-slate-200">本轮全部赛程</h3>
        <span className="text-[11px] text-slate-500">{totalFixtures}场</span>
        <span className="ml-auto text-[11px] text-slate-600">按赛事展开</span>
      </div>
      {groups.map(([groupName, fixtures]) => {
        const expanded = expandedGroups.has(groupName);
        const focusedCount = fixtures.filter(fixture => focusFixtureIds.has(fixture.id)).length;
        const remainingFixtures = fixtures.filter(fixture => !focusFixtureIds.has(fixture.id));
        return (
          <div key={groupName} className="border-t border-slate-700/45">
            <button
              type="button"
              data-testid="fixture-group-toggle"
              data-group-name={groupName}
              aria-expanded={expanded}
              onClick={() => toggleGroup(groupName)}
              className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-800/35"
            >
              <span className={`h-4 w-1 shrink-0 ${FIXTURE_GROUP_TONES[groupName] ?? 'bg-violet-500'}`} />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-200" title={groupName}>{groupName}</span>
              {focusedCount > 0 && (
                <span className="shrink-0 text-[11px] text-amber-300">焦点 {focusedCount}</span>
              )}
              <span className="shrink-0 text-[11px] text-slate-500">{fixtures.length}场</span>
              <Icon name="arrow-down" size={14} className={`shrink-0 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {expanded && (
              <div data-testid="fixture-group-content" className="px-3 pb-3">
                {remainingFixtures.length > 0 ? (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {remainingFixtures.map(fixture => (
                      <FixtureCard
                        key={fixture.id}
                        fixture={fixture}
                        world={world}
                        teamTopScorers={teamTopScorers}
                        onClick={() => onFixtureClick(fixture)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="py-2 text-[11px] text-slate-500">本组比赛均已列入上方焦点战。</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  Tab: 战报
// ══════════════════════════════════════════════════════════════════════

export function ResultsTab({
  world,
  lastResults,
  lastNews,
  onResultClick,
  onLiveView,
  onSeasonReview,
  onObserveNext,
}: {
  world: GameWorld;
  lastResults: MatchResult[];
  lastNews: NewsItem[];
  onResultClick: (r: MatchResult) => void;
  onLiveView: (r: MatchResult) => void;
  onSeasonReview: () => void;
  onObserveNext: () => void;
}) {
  const favoriteTeamIds = useGameStore((s) => s.favoriteTeamIds);
  const starredFixtureIds = useGameStore((s) => s.starredFixtureIds);
  const lastObservationSettlements = useGameStore((s) => s.lastObservationSettlements);
  const lastWorldResponse = useGameStore((s) => s.lastWorldResponse);
  const currentWindow = useGameStore((s) => s.getCurrentWindow)();
  const reachedKeyNode = useMemo(() => {
    if (lastWorldResponse?.mode !== 'key_node' || !currentWindow?.fixtures.length) return null;
    const plan = getCurrentKeyNodeGuard(world, favoriteTeamIds, starredFixtureIds);
    return isInspectableKeyNode(plan) ? plan : null;
  }, [currentWindow, favoriteTeamIds, lastWorldResponse?.mode, starredFixtureIds, world]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const favoriteTeamNames = favoriteTeamIds
    .flatMap(teamId => {
      const team = world.teamBases[teamId];
      return team ? [team.name, team.shortName] : [];
    })
    .filter(Boolean);
  const displayedFixtureIds = useMemo(
    () => new Set([
      ...lastResults.map(result => result.fixtureId),
      ...(lastWorldResponse?.featuredResults.map(item => item.result.fixtureId) ?? []),
    ]),
    [lastResults, lastWorldResponse],
  );
  const curatedNews = curateNewsFeed(
    lastNews.length > 0 ? lastNews : world.newsLog,
    { favoriteTeamNames, excludedFixtureIds: displayedFixtureIds, limit: 8 },
  );
  const headlineMoment = lastWorldResponse
    ? undefined
    : curatedNews.find(news => (
      getNewsTier(news, favoriteTeamNames) === 'headline'
      && worldMomentKindForNews(news) !== null
    ));
  const resultsAction = describeDashboardAction({ phase: 'results' });

  if (!lastWorldResponse && lastResults.length === 0 && curatedNews.length === 0) {
    return (
      <div className="text-center py-12">
        <p className="text-sm text-slate-500">暂无比赛结果，请先推进模拟</p>
      </div>
    );
  }

  const nextAction = currentWindow ? (
    <div
      data-testid="results-next-action"
      data-reached-key-node={reachedKeyNode ? 'true' : undefined}
      className={`flex min-h-11 items-center gap-3 border-y px-3 py-2 ${reachedKeyNode
        ? 'border-amber-700/55 bg-amber-950/20'
        : 'border-slate-700/60 bg-slate-900/30'}`}
    >
      <div className="min-w-0 flex-1">
        <div className={`text-[11px] font-semibold ${reachedKeyNode ? 'text-amber-300' : 'text-slate-400'}`}>
          {reachedKeyNode ? '已抵达关键节点' : '下一窗口'}
        </div>
        <div
          className={`truncate text-xs ${reachedKeyNode ? 'text-slate-300' : 'text-slate-500'}`}
          title={reachedKeyNode
            ? `${reachedKeyNode.reasonLabel} · ${currentWindow.label} · ${reachedKeyNode.detail}`
            : currentWindow.label}
        >
          {reachedKeyNode ? `${reachedKeyNode.reasonLabel} · ${currentWindow.label}` : currentWindow.label}
        </div>
      </div>
      {reachedKeyNode ? (
        <button
          type="button"
          data-testid="view-key-node"
          onClick={onObserveNext}
          className="press-scale flex min-h-11 shrink-0 items-center justify-center gap-2 rounded bg-amber-600 px-3 text-slate-950 transition-colors hover:bg-amber-500"
        >
          <Icon name="eye" size={16} />
          <span className="text-xs font-bold">查看节点</span>
        </button>
      ) : (
        <button
          type="button"
          data-testid="results-return-to-matchday"
          aria-label={resultsAction.ariaLabel}
          onClick={onObserveNext}
          className="ui-action-feedback flex min-h-11 shrink-0 items-center justify-center gap-2 rounded bg-[var(--action)] px-3 text-white transition-colors hover:bg-[var(--action-hover)]"
        >
          <Icon name="eye" size={16} />
          <span className="text-xs font-semibold">{resultsAction.label}</span>
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      {reachedKeyNode && nextAction}

      {lastWorldResponse ? (
        <Suspense fallback={<WorldResponseLoadingState />}>
          <WorldResponseSummary
            response={lastWorldResponse}
            world={world}
            onResultClick={onResultClick}
            onSeasonReview={onSeasonReview}
          />
        </Suspense>
      ) : (
        <Suspense fallback={null}>
          <ObservationSettlementSummary
            settlements={lastObservationSettlements}
            record={world.observationRecord}
            teamBases={world.teamBases}
          />
        </Suspense>
      )}

      {!reachedKeyNode && nextAction}

      {lastWorldResponse && (
        <button
          type="button"
          data-testid="toggle-full-report"
          onClick={() => setDetailsOpen(value => !value)}
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-blue-300 hover:text-blue-200"
        >
          <Icon name={detailsOpen ? 'arrow-up' : 'arrow-down'} size={15} />
          {detailsOpen
            ? '收起完整战报'
            : lastWorldResponse.advancedWindows > 1
              ? '查看最近一轮完整战报'
              : '查看完整战报与新闻'}
        </button>
      )}

      {(!lastWorldResponse || detailsOpen) && (
        <div data-testid="full-report" className="space-y-4">
          {lastResults.length > 0 ? (
            <ResultAnimation
              results={lastResults}
              teamBases={world.teamBases}
              priorityTeamIds={favoriteTeamIds}
              onComplete={() => undefined}
              onResultClick={onResultClick}
              onLiveView={onLiveView}
            />
          ) : (
            <p className="text-xs text-slate-400">
              {world.totalElapsedWindows === 0
                ? '宇宙刚刚建立，本赛季的开幕动态如下。'
                : '本次推进完成了赛季结算，重点动态如下。'}
            </p>
          )}

          {(lastNews.length > 0 || world.newsLog.length > 0) && (
            <div>
              <h3 className="text-sm font-semibold text-slate-300 mb-2 flex items-center gap-2">
                <span className="w-1 h-4 bg-amber-500 rounded-full inline-block" />
                新闻动态
              </h3>
              {headlineMoment && (
                <div className="mb-2.5">
                  <WorldMomentFeature news={headlineMoment} />
                </div>
              )}
              <div className="space-y-1.5">
                {curatedNews.filter(news => news.id !== headlineMoment?.id).map(
                  (news) => (
                    <div
                      key={news.id}
                      data-fixture-id={news.fixtureId}
                      className="bg-slate-800 rounded-lg px-3 py-2 border border-slate-700"
                      style={{
                        borderLeftWidth: '3px',
                        borderLeftColor: getNewsBorderColor(news.type),
                      }}
                    >
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 text-sm text-slate-200">{news.title}</p>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {getNewsTier(news, favoriteTeamNames) === 'headline' ? '头条' : getNewsTier(news, favoriteTeamNames) === 'notable' ? '重点' : '简讯'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{news.description}</p>
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  Tab: 总览
// ══════════════════════════════════════════════════════════════════════

function OverviewTab({ world }: { world: GameWorld }) {
  const favoriteTeamId = useGameStore((state) => state.favoriteTeamId);
  const favoritePlayerIds = useGameStore((state) => state.favoritePlayerIds);
  const leagues = [
    { standings: world.league1Standings, name: '顶级联赛', level: 1 },
    { standings: world.league2Standings, name: '甲级联赛', level: 2 },
    { standings: world.league3Standings, name: '乙级联赛', level: 3 },
  ] as const;

  // Season progress
  const completedW = world.seasonState.calendar.filter(w => w.completed).length;
  const totalW = world.seasonState.calendar.length;
  const pct = totalW > 0 ? Math.round((completedW / totalW) * 100) : 0;

  // Cup progress
  const lcRound = world.leagueCup.completed ? '已结束' : `第${world.leagueCup.currentRound}轮`;
  const scStatus = world.superCup.completed ? '已结束' : world.superCup.groupStageCompleted ? '淘汰赛' : '小组赛';
  const wcStatus = world.worldCup ? (world.worldCup.completed ? '已结束' : world.worldCup.groupStageCompleted ? '淘汰赛' : '小组赛') : null;
  const worldCupEdition = world.worldCupEditions?.find(
    edition => edition.seasonNumber === world.seasonState.seasonNumber,
  );

  // Top scorer — league goals, tier-weighted: the same ranking the season
  // review, the season-end news and the season top-scorer list use, so
  // "射手王" means one thing across the app. (It used to rank on raw
  // all-competition goals, which disagreed with all three.)
  const topScorerRow = getSeasonTopScorerRows(world, world.seasonState.seasonNumber, 1)[0];
  let topScorerText = '暂无';
  if (topScorerRow) {
    const topScorerGoals = leagueGoalsOf(topScorerRow);
    if (topScorerGoals > 0) {
      // playerId is now a uuid; resolve through squads to get the shirt number.
      const tsPlayer = world.squads[topScorerRow.teamId]?.find(p => p.uuid === topScorerRow.playerId);
      const num = tsPlayer?.number ?? '';
      topScorerText = `${getTeamName(topScorerRow.teamId, world.teamBases)} ${num}号 (${topScorerGoals}球)`;
    }
  }

  // Coach changes count
  const coachChanges = world.coachChangesThisSeason.length;

  return (
    <div className="space-y-4">
      {/* Season stats cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <StatMini label="赛季进度" value={`${pct}%`} sub={`${completedW}/${totalW}`} />
        <StatMini label="联赛杯" value={lcRound} sub={world.leagueCup.winnerId ? `冠军: ${getTeamName(world.leagueCup.winnerId, world.teamBases)}` : '进行中'} />
        <StatMini label="超级杯" value={scStatus} sub={world.superCup.winnerId ? `冠军: ${getTeamName(world.superCup.winnerId, world.teamBases)}` : '进行中'} />
        <StatMini label="射手王" value={topScorerText} sub={coachChanges > 0 ? `${coachChanges}次换帅` : '暂无换帅'} />
      </div>

      {/* World cup if applicable */}
      {(wcStatus || worldCupEdition) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-sky-800/30 bg-sky-900/15 px-3 py-2">
          <span className="text-xs text-sky-400 font-medium">环球冠军杯</span>
          <span className="text-xs text-sky-300">{wcStatus ?? '东道主已揭晓'}</span>
          {worldCupEdition && <span className="text-xs text-emerald-300">主办: {getTeamName(worldCupEdition.hostTeamId, world.teamBases)}</span>}
          {world.worldCup?.winnerId && <span className="text-xs text-amber-400">冠军: {getTeamName(world.worldCup.winnerId, world.teamBases)}</span>}
        </div>
      )}

      <SeasonNarrativeOverview
        world={world}
        primaryTeamId={favoriteTeamId}
        favoritePlayerIds={favoritePlayerIds}
      />

      {/* Season buffs */}
      {(world.seasonBuffs ?? []).length > 0 && (
        <div className="bg-slate-800 rounded-lg border border-slate-700/50 p-3">
          <h4 className="mb-2 text-[11px] font-semibold text-slate-500">赛季剧情</h4>
          <div className="flex flex-wrap gap-2">
            {(world.seasonBuffs ?? []).map(buff => {
              const isPositive = buff.effects.some(e => e.delta > 0);
              return (
                <div key={`${buff.teamId}-${buff.type}`} className={`text-xs px-2.5 py-1 rounded-lg border ${isPositive ? 'bg-emerald-900/20 border-emerald-700/30 text-emerald-400' : 'bg-red-900/20 border-red-700/30 text-red-400'}`}>
                  <span className="font-medium">{getTeamName(buff.teamId, world.teamBases)}</span>
                  <span className="ml-1.5 opacity-75">{buff.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Season prediction — show at season start if not yet predicted */}
      {pct < 15 && !world.prediction && (() => {
        const l1Teams = Object.values(world.teamStates).filter(s => s.leagueLevel === 1).map(s => s.id);
        return (
          <PredictionPanel l1Teams={l1Teams} teamBases={world.teamBases} seasonNumber={world.seasonState.seasonNumber} />
        );
      })()}

      {/* Prediction result — settled */}
      {world.predictionHistory?.at(-1) && pct < 10 && (() => {
        const previousPrediction = world.predictionHistory!.at(-1)!;
        return (
        <div className="bg-slate-800 rounded-lg border border-slate-700/50 p-3">
          <h4 className="mb-2 text-[11px] font-semibold text-slate-500">上赛季观察预测</h4>
          <div className="flex gap-3 text-xs">
            <span>冠军预测: {getTeamName(previousPrediction.champion, world.teamBases)} {previousPrediction.championCorrect ? '✅' : '❌'}</span>
            <span>降级预测: {getTeamName(previousPrediction.relegated, world.teamBases)} {previousPrediction.relegatedCorrect ? '✅' : '❌'}</span>
          </div>
        </div>
        );
      })()}

      {/* God's Hand */}
      {!(world.godHandUsed ?? false) && (
        <GodHandPanel teamBases={world.teamBases} />
      )}

      {/* Season preview — show at start of season (first few windows) */}
      {pct < 10 && world.honorHistory.length > 0 && (() => {
        const lastHonor = world.honorHistory[world.honorHistory.length - 1];
        const newPromoted = lastHonor.promoted.map(p => getTeamName(p.teamId, world.teamBases));
        const newRelegated = lastHonor.relegated.map(r => getTeamName(r.teamId, world.teamBases));
        // Top 3 favorites by overall
        const l1Teams = Object.values(world.teamStates).filter(s => s.leagueLevel === 1);
        const favorites = l1Teams.map(s => ({ id: s.id, ovr: world.teamBases[s.id]?.overall ?? 0 })).sort((a, b) => b.ovr - a.ovr).slice(0, 3);

        return (
          <div className="bg-gradient-to-r from-blue-900/20 to-slate-800 rounded-lg border border-blue-800/30 p-3 sm:p-4">
            <h3 className="text-xs font-semibold text-blue-300 mb-2">赛季前瞻 — 第{world.seasonState.seasonNumber}赛季</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500">夺冠热门</span>
                <div className="mt-1 space-y-0.5">
                  {favorites.map((f, i) => (
                    <div key={f.id} className="flex items-center gap-1 text-slate-300">
                      <span className="text-amber-400">{i + 1}.</span>
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: world.teamBases[f.id]?.color ?? '#666' }} />
                      {getTeamName(f.id, world.teamBases)}
                      <span className="text-slate-500 ml-auto">{f.ovr}</span>
                    </div>
                  ))}
                </div>
              </div>
              {newPromoted.length > 0 && (
                <div>
                  <span className="text-slate-500">新升级球队</span>
                  <div className="mt-1 space-y-0.5 text-green-400">
                    {newPromoted.map(n => <div key={n}>{n}</div>)}
                  </div>
                </div>
              )}
              {newRelegated.length > 0 && (
                <div>
                  <span className="text-slate-500">降级球队</span>
                  <div className="mt-1 space-y-0.5 text-red-400">
                    {newRelegated.map(n => <div key={n}>{n}</div>)}
                  </div>
                </div>
              )}
              {world.seasonState.isWorldCupYear && (
                <div>
                  <span className="text-sky-400 font-semibold">本赛季为环球冠军杯年</span>
                  {worldCupEdition && <div className="mt-1 text-slate-400">东道主：{getTeamName(worldCupEdition.hostTeamId, world.teamBases)}</div>}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* League standings */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {leagues.map(({ standings, name, level }) => (
          <div key={level} className="bg-slate-800 rounded-lg border border-slate-700 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-700 flex items-center justify-between">
              <Link to={`/league/${level}`} className="text-sm font-semibold text-slate-200 hover:text-blue-400 transition-colors">{name}</Link>
              <Link to={`/league/${level}`} className="text-[11px] text-slate-500 hover:text-blue-400">全部 &rarr;</Link>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[11px] text-slate-500">
                  <th className="text-left px-2 py-1 w-5">#</th>
                  <th className="text-left px-1 py-1">球队</th>
                  <th className="text-center px-1 py-1 w-7">分</th>
                  <th className="text-center px-1 py-1 w-16">近况</th>
                </tr>
              </thead>
              <tbody>
                {standings.every(entry => entry.played === 0) ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-5 text-center text-slate-500">排名未形成</td>
                  </tr>
                ) : standings.slice(0, 5).map((entry) => {
                  const teamBase = world.teamBases[entry.teamId];
                  const rank = getStandingRank(standings, entry.teamId);
                  return (
                    <tr key={entry.teamId} className="border-t border-slate-700/50 hover:bg-slate-700/30">
                      <td className="px-2 py-1.5 text-slate-500">{rank ?? '—'}</td>
                      <td className="px-1 py-1.5">
                        <div className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: teamBase?.color ?? '#64748b' }} />
                          <Link to={`/team/${entry.teamId}`} className="text-slate-200 hover:text-blue-400 whitespace-nowrap" title={getTeamName(entry.teamId, world.teamBases)}>{getTeamShortName(entry.teamId, world.teamBases)}</Link>
                        </div>
                      </td>
                      <td className="text-center px-1 py-1.5 font-semibold text-slate-200">{entry.points}</td>
                      <td className="text-center px-1 py-1.5">
                        <div className="flex gap-0.5 justify-center">
                          {formatForm(entry.form.slice(-3)).map((f, fi) => (
                            <span key={fi} className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded text-[11px] font-bold text-white ${f.color}`}>{f.label}</span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatMini({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-slate-800 rounded-lg border border-slate-700 p-2.5">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="text-sm font-semibold text-slate-200 mt-0.5 truncate" title={value}>{value}</div>
      <div className="truncate text-[11px] text-slate-500" title={sub}>{sub}</div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  Sub-components
// ══════════════════════════════════════════════════════════════════════

function FixtureCard({
  fixture,
  world,
  teamTopScorers,
  onClick,
}: {
  fixture: MatchFixture;
  world: GameWorld;
  teamTopScorers: Record<string, PlayerSeasonStats>;
  onClick: () => void;
}) {
  const starredFixtureIds = useGameStore((s) => s.starredFixtureIds);
  const toggleStarFixture = useGameStore((s) => s.toggleStarFixture);
  const isStarred = starredFixtureIds.includes(fixture.id);

  const homeTeam = world.teamBases[fixture.homeTeamId];
  const awayTeam = world.teamBases[fixture.awayTeamId];
  const homeState = world.teamStates[fixture.homeTeamId];
  const awayState = world.teamStates[fixture.awayTeamId];

  if (!homeTeam || !awayTeam || !homeState || !awayState) return null;

  const homeCoachId = getTeamCoachId(world.coachStates, fixture.homeTeamId);
  const awayCoachId = getTeamCoachId(world.coachStates, fixture.awayTeamId);
  const homeCoach = homeCoachId ? world.coachBases[homeCoachId] ?? null : null;
  const awayCoach = awayCoachId ? world.coachBases[awayCoachId] ?? null : null;

  const pred = predictMatch(homeTeam, awayTeam, homeState, awayState, homeCoach, awayCoach, {
    fixture,
    homeSquad: world.squads[fixture.homeTeamId],
    awaySquad: world.squads[fixture.awayTeamId],
    globalWindowIdx: world.totalElapsedWindows,
  });

  // Get match tags
  const standings = homeState.leagueLevel === 1 ? world.league1Standings : homeState.leagueLevel === 2 ? world.league2Standings : world.league3Standings;
  const tags = getMatchTags(fixture.competitionType, fixture.roundLabel, fixture.homeTeamId, fixture.awayTeamId, standings, standings.length, world.teamBases);

  const hasGlow = tags.some(t => t.glow);

  return (
    <div
      data-fixture-id={fixture.id}
      className={`fixture-sheet border transition-all group relative ${
        hasGlow ? 'border-amber-600/50 animate-glow-pulse' : 'border-slate-700'
      }`}
      style={hasGlow ? { color: '#f59e0b' } : undefined}
    >
      {/* Spoiler-free watch button — top-right corner */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          playUiFeedback(isStarred ? 'toggle_off' : 'toggle_on');
          toggleStarFixture(fixture.id);
        }}
        aria-label={isStarred ? '取消锁定焦点观战' : '锁定本场并在推进后无剧透观战'}
        aria-pressed={isStarred}
        className={`press-scale absolute right-1 top-1 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border transition-[color,background-color,border-color,opacity,box-shadow] ${isStarred ? 'border-amber-400/55 bg-amber-400/10 text-amber-300 shadow-[0_0_0_3px_rgba(251,191,36,0.07)]' : 'border-transparent bg-slate-950/20 text-slate-500 hover:border-slate-600 hover:bg-slate-900/75 hover:text-slate-200 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'}`}
        title={isStarred ? '已锁定无剧透观战' : '推进后无剧透观战'}
      >
        <Icon name={isStarred ? 'lock' : 'eye'} size={18} />
      </button>

      <button
        type="button"
        onClick={onClick}
        className="fixture-sheet-open block w-full p-2 pr-3 text-left"
        aria-label={`查看 ${homeTeam.name} 对 ${awayTeam.name} 的赛前信息`}
      >

      {/* Tags */}
      {tags.length > 0 && (
        <div className="flex gap-1 mb-1 pr-10">
          {tags.map((t, i) => (
            <span key={i} className={`px-1 py-0.5 text-[11px] rounded font-semibold ${t.color}`}>{t.label}</span>
          ))}
        </div>
      )}

      <div className="flex items-center mb-1.5">
        {/* Home */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1">
            <TeamName teamId={fixture.homeTeamId} teamBases={world.teamBases} badgeSize={20} link={false} compact className="text-xs font-semibold text-slate-100 group-hover:text-blue-400" />
            <span className="text-[11px] text-slate-500">{homeTeam.overall}</span>
          </div>
        </div>
        <span className="shrink-0 px-1.5 text-[11px] font-bold text-slate-500">VS</span>
        {/* Away */}
        <div className="flex-1 min-w-0 text-right">
          <div className="flex items-center gap-1 justify-end">
            <span className="text-[11px] text-slate-500">{awayTeam.overall}</span>
            <TeamName teamId={fixture.awayTeamId} teamBases={world.teamBases} badgeSize={20} link={false} compact className="text-xs font-semibold text-slate-100 group-hover:text-blue-400" />
          </div>
        </div>
      </div>

      {/* Per-side top scorer line — only shown when the team has any goals
          attributed in the current season. Resolved through the precomputed
          `teamTopScorers` map so we don't walk playerStats per card. */}
      {(() => {
        const homeScorer = teamTopScorers[fixture.homeTeamId];
        const awayScorer = teamTopScorers[fixture.awayTeamId];
        if (!homeScorer && !awayScorer) return null;
        const homePlayer = homeScorer
          ? Object.values(world.squads).flatMap((squad) => squad).find(p => p.uuid === homeScorer.playerId)
          : null;
        const awayPlayer = awayScorer
          ? Object.values(world.squads).flatMap((squad) => squad).find(p => p.uuid === awayScorer.playerId)
          : null;
        return (
          <div className="mb-1 flex items-center justify-between gap-1 text-[11px] text-slate-500">
            <span className="truncate flex-1 min-w-0" title={homePlayer && homeScorer ? `射手 ${homePlayer.name} ${homeScorer.goals}球` : undefined}>
              {homePlayer && homeScorer ? `射手 ${homePlayer.name} ${homeScorer.goals}球` : ''}
            </span>
            <span className="truncate flex-1 min-w-0 text-right" title={awayPlayer && awayScorer ? `射手 ${awayPlayer.name} ${awayScorer.goals}球` : undefined}>
              {awayPlayer && awayScorer ? `射手 ${awayPlayer.name} ${awayScorer.goals}球` : ''}
            </span>
          </div>
        );
      })()}

      {/* Mini probability bar */}
      <div className="flex h-1 overflow-hidden rounded-full bg-slate-700">
        <div className="bg-green-500" style={{ width: `${pred.homeWinPct}%` }} />
        <div className="bg-slate-400" style={{ width: `${pred.drawPct}%` }} />
        <div className="bg-red-500" style={{ width: `${pred.awayWinPct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
        <span className="text-green-400">{pred.homeWinPct}%</span>
        <span className="truncate px-1" title={pred.verdict}>{pred.verdict}</span>
        <span className="text-red-400">{pred.awayWinPct}%</span>
      </div>
      </button>
    </div>
  );
}

function getNewsBorderColor(type: string): string {
  const colors: Record<string, string> = {
    match_result: '#059669',
    coach_fired: '#dc2626',
    coach_hired: '#2563eb',
    promotion: '#22c55e',
    relegation: '#ef4444',
    trophy: '#f59e0b',
    upset: '#a855f7',
    streak: '#0ea5e9',
    retirement: '#fcd34d',
    intervention: '#d8b4fe',
    storyline: '#34d399',
  };
  return colors[type] ?? '#64748b';
}

function PredictionPanel({ l1Teams, teamBases, seasonNumber }: { l1Teams: string[]; teamBases: Record<string, TeamBase>; seasonNumber: number }) {
  const setPrediction = useGameStore(s => s.setPrediction);
  const isAdvancing = useGameStore(s => s.isAdvancing);
  const [champion, setChampion] = useState('');
  const [relegated, setRelegated] = useState('');
  const sameTeam = Boolean(champion) && champion === relegated;

  return (
    <div className="bg-gradient-to-r from-amber-900/20 to-slate-800 rounded-lg border border-amber-700/30 p-3">
      <h4 className="text-xs font-semibold text-amber-300 mb-2">赛季观察预测 — 第{seasonNumber}赛季</h4>
      <p className="mb-2 text-[11px] text-slate-500">预测本赛季的顶级联赛冠军和降级队</p>
      <div className="flex flex-col sm:flex-row gap-2">
        <select value={champion} onChange={e => setChampion(e.target.value)}
          className="flex-1 px-2 py-1.5 bg-slate-700 border border-slate-600 rounded text-xs text-slate-200 cursor-pointer">
          <option value="">选择冠军</option>
          {l1Teams.map(id => <option key={id} value={id}>{teamBases[id]?.name ?? id}</option>)}
        </select>
        <select value={relegated} onChange={e => setRelegated(e.target.value)}
          className="flex-1 px-2 py-1.5 bg-slate-700 border border-slate-600 rounded text-xs text-slate-200 cursor-pointer">
          <option value="">选择降级队</option>
          {l1Teams.map(id => <option key={id} value={id}>{teamBases[id]?.name ?? id}</option>)}
        </select>
        <button onClick={() => {
          if (champion && relegated && champion !== relegated) {
            setPrediction(champion, relegated);
            playUiFeedback('confirm');
          }
        }}
          disabled={!champion || !relegated || sameTeam || isAdvancing}
          className="press-scale px-3 py-1.5 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-700 disabled:text-slate-500 text-white text-xs rounded cursor-pointer transition-colors">
          确认预测
        </button>
      </div>
      {sameTeam && (
        <p className="mt-2 text-[11px] text-red-300" role="status">冠军和降级队不能是同一支球队</p>
      )}
    </div>
  );
}

function GodHandPanel({ teamBases }: { teamBases: Record<string, TeamBase> }) {
  const applyGodHand = useGameStore(s => s.useGodHand);
  const isAdvancing = useGameStore(s => s.isAdvancing);
  const [show, setShow] = useState(false);
  const [teamId, setTeamId] = useState('');
  const [type, setType] = useState<'boost' | 'nerf'>('boost');

  if (!show) {
    return (
      <button onClick={() => setShow(true)}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-purple-800/40 bg-slate-800 p-2 text-xs text-slate-400 transition-colors hover:bg-slate-700 hover:text-slate-200 cursor-pointer">
        <Icon name="sparkle" size={14} />
        命运实验 · 本赛季可选 1 次
      </button>
    );
  }

  const teamIds = Object.keys(teamBases);
  return (
    <div className="rounded-lg border border-purple-700/30 bg-slate-800 p-3" data-testid="god-hand-panel">
      <div className="mb-3">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-purple-300">
          <Icon name="sparkle" size={14} />
          命运实验
        </h4>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          这是可选的永久干预，会改变球队基础能力并记录在宇宙历史；自然比赛仍由当前种子继续演化。
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <select value={teamId} onChange={e => setTeamId(e.target.value)}
          className="flex-1 px-2 py-1.5 bg-slate-700 border border-slate-600 rounded text-xs text-slate-200 cursor-pointer">
          <option value="">选择球队</option>
          {teamIds.map(id => <option key={id} value={id}>{teamBases[id]?.name ?? id}</option>)}
        </select>
        <div className="flex gap-1">
          <button onClick={() => { if (type !== 'boost') playUiFeedback('selection'); setType('boost'); }}
            className={`px-3 py-1.5 text-xs rounded cursor-pointer ${type === 'boost' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-400'}`}>
            祝福
          </button>
          <button onClick={() => { if (type !== 'nerf') playUiFeedback('selection'); setType('nerf'); }}
            className={`px-3 py-1.5 text-xs rounded cursor-pointer ${type === 'nerf' ? 'bg-red-600 text-white' : 'bg-slate-700 text-slate-400'}`}>
            厄运
          </button>
        </div>
        <button onClick={() => {
          if (teamId) {
            applyGodHand(teamId, type);
            playUiFeedback('intervention');
            setShow(false);
          }
        }}
          disabled={!teamId || isAdvancing}
          className="press-scale px-3 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-700 disabled:text-slate-500 text-white text-xs rounded cursor-pointer transition-colors">
          确认干预
        </button>
        <button onClick={() => setShow(false)}
          className="px-3 py-1.5 bg-slate-700 text-slate-400 text-xs rounded cursor-pointer hover:bg-slate-600">
          取消
        </button>
      </div>
    </div>
  );
}

function SeasonArchiveHandoff({
  world,
  archivedSeason,
  onObserveNext,
}: {
  world: GameWorld;
  archivedSeason: number;
  onObserveNext: () => void;
}) {
  const closeTransferWindow = useGameStore(s => s.closeTransferWindow);
  const isAdvancing = useGameStore(s => s.isAdvancing);
  const transferWindow = world.transferWindow?.status === 'open' ? world.transferWindow : null;
  const pendingOffers = transferWindow?.incomingOffers.filter(o => o.resolution === 'pending').length ?? 0;
  const pendingTargets = transferWindow?.outgoingTargets.filter(t => t.resolution === 'pending').length ?? 0;
  const totalPending = pendingOffers + pendingTargets;
  const currentWindow = world.seasonState.calendar[world.seasonState.currentWindowIndex];

  return (
    <section data-testid="season-archive-handoff" data-floating-advance-obstacle className="border-y border-emerald-800/45 bg-emerald-950/10 px-3 py-4 sm:px-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Icon name="clipboard" size={19} className="mt-0.5 shrink-0 text-emerald-300" />
          <div className="min-w-0">
            <div className="ui-eyebrow text-[10px] text-emerald-400">ARCHIVE HANDOFF</div>
            <h3 className="mt-0.5 text-sm font-bold text-slate-100">S{archivedSeason} 已封存，S{world.seasonState.seasonNumber} 等待开篇</h3>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              冠军、观察判断与赛季故事已经写入历史；{currentWindow?.label ?? '下一赛季'}尚未结算。
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="observe-next-season"
          onClick={onObserveNext}
          className="press-scale inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded bg-[var(--action)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--action-hover)]"
        >
          <Icon name="eye" size={15} />
          观察 S{world.seasonState.seasonNumber}
        </button>
      </div>

      <nav className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-700/50 pt-3 sm:grid-cols-3" aria-label="赛季归档去向">
        <Link to="/history" className="flex min-h-11 items-center gap-2 rounded border border-slate-700/70 px-3 text-xs font-semibold text-slate-300 hover:border-amber-700/60 hover:text-amber-200">
          <Icon name="trophy" size={15} />
          历史荣誉
        </Link>
        <Link to="/chronicle" className="flex min-h-11 items-center gap-2 rounded border border-slate-700/70 px-3 text-xs font-semibold text-slate-300 hover:border-emerald-700/60 hover:text-emerald-200">
          <Icon name="building" size={15} />
          编年史
        </Link>
        {transferWindow && (
          <Link
            to="/market"
            data-testid="season-handoff-transfer"
            className="col-span-2 flex min-h-11 items-center gap-2 rounded border border-amber-700/55 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-950/35 sm:col-span-1"
          >
            <Icon name="handshake" size={15} />
            S{transferWindow.season} 转会窗口
            {totalPending > 0 && <span className="ml-auto text-[11px] text-amber-400">{totalPending}项</span>}
          </Link>
        )}
      </nav>

      {transferWindow && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-amber-800/35 pt-3 text-[11px] text-slate-500">
          <span className="min-w-0 flex-1">
            新赛季转会事务可单独查看；略过时会在下次推进前按球队策略结算。
          </span>
          <button
            type="button"
            data-testid="auto-resolve-season-transfer"
            disabled={isAdvancing}
            onClick={() => {
              if (!confirmTransferAutoResolve(world, '交由球队处理')) return;
              closeTransferWindow(true);
            }}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-50"
          >
            <Icon name="bolt" size={14} /> 交由球队处理
          </button>
        </div>
      )}
    </section>
  );
}

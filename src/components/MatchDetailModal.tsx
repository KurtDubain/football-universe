import { useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useSwipe } from '../utils/use-swipe';
import { useFocusTrap } from './use-focus-trap';
import type { MatchFixture, MatchResult, MatchEvent } from '../types/match';
import type { GameWorld } from '../engine/season/season-manager';
import type { TeamBase, TeamState } from '../types/team';
import type { CoachBase } from '../types/coach';
import type { Player } from '../types/player';
import { predictMatch, MatchPrediction } from '../engine/match/prediction';
import { getTeamCoachId } from '../engine/coaches/coach-lookup';
import { analyzeDestinyDeviation, extractMatchTurningPoints } from '../engine/match/analysis';
import {
  getTeamShortName,
  getCoachStyleLabel,
  formatForm,
  cnRoundLabel,
} from '../utils/format';
import { shootoutEventLabel } from './match-live/live-commentary';
import { VenueTag } from './VenueTag';
import {
  APPROACH_LABELS,
  TACTICS_REASON_LABELS,
} from '../engine/coaches/tactics';
import {
  FEATURED_PLAYER_REASON_LABELS,
  PLAYER_IMPACT_UNIT_LABELS,
  describeFeaturedMatchup,
} from '../engine/players/star-presence';
import { computeMatchPlayerImpacts } from '../engine/players/match-player-impact';

// ── Props ──────────────────────────────────────────────────────────

export interface MatchDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  fixture?: MatchFixture;
  result?: MatchResult;
  world: GameWorld;
}

// ── Component ──────────────────────────────────────────────────────

// 弹窗走 portal 挂到 body 上，页面根节点可以安全地整体置 inert，
// 让键盘 Tab 和读屏都不会穿透到浮层背后的内容。
const MODAL_BACKGROUND_SELECTORS: readonly string[] = ['#root'];

export default function MatchDetailModal({
  isOpen,
  onClose,
  fixture,
  result,
  world,
}: MatchDetailModalProps) {
  // Hooks must run even while the controlled modal is closed.
  const panelRef = useRef<HTMLDivElement>(null);
  // 下滑手势绑在滚动容器而不是遮罩上：配合 use-swipe 里「内容已滚下去就不判下滑」，
  // 长赛后报告里快速下拉才不会被当成关闭整个弹窗。
  const swipeRef = useSwipe<HTMLDivElement>({ onSwipeDown: onClose, threshold: 60 });
  useFocusTrap(panelRef, {
    active: isOpen,
    onEscape: onClose,
    inertSelectors: MODAL_BACKGROUND_SELECTORS,
  });

  if (!isOpen || !fixture) return null;

  const homeTeam = world.teamBases[fixture.homeTeamId];
  const awayTeam = world.teamBases[fixture.awayTeamId];
  const homeState = world.teamStates[fixture.homeTeamId];
  const awayState = world.teamStates[fixture.awayTeamId];
  const homeCoachId = getTeamCoachId(world.coachStates, fixture.homeTeamId);
  const awayCoachId = getTeamCoachId(world.coachStates, fixture.awayTeamId);
  const homeCoach = homeCoachId ? world.coachBases[homeCoachId] ?? null : null;
  const awayCoach = awayCoachId ? world.coachBases[awayCoachId] ?? null : null;

  if (!homeTeam || !awayTeam) return null;

  return createPortal(
    <div
      className="match-detail-overlay fixed inset-0 bg-black/60 backdrop-blur-sm z-[500] flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={result ? '比赛详情' : '赛前预测'}
        className="match-detail-panel relative flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-slate-800 shadow-2xl sm:mx-4 sm:max-h-[90vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 关闭键放在滚动容器之外的固定头部：原来的 position: sticky 没有设任何 inset，
            按规范等同于普通定位会随内容滚走，而移动端底部对齐后顶部只剩 16px 遮罩可关。 */}
        <div className="flex shrink-0 items-center justify-end px-1 pt-1">
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭比赛详情"
            className="inline-flex h-11 w-11 cursor-pointer items-center justify-center text-xl leading-none text-slate-400 hover:text-slate-200"
          >
            &#x2715;
          </button>
        </div>

        <div ref={swipeRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {result ? (
            <PostMatchView
              fixture={fixture}
              result={result}
              world={world}
              homeTeam={homeTeam}
              awayTeam={awayTeam}
            />
          ) : (
            <PreMatchView
              fixture={fixture}
              homeTeam={homeTeam}
              awayTeam={awayTeam}
              homeState={homeState}
              awayState={awayState}
              homeCoach={homeCoach}
              awayCoach={awayCoach}
              homeSquad={world.squads[fixture.homeTeamId]}
              awaySquad={world.squads[fixture.awayTeamId]}
              globalWindowIdx={world.totalElapsedWindows}
              playerStats={world.playerStats}
              playerStatSegments={world.playerStatSegments}
              playerAwardsHistory={world.playerAwardsHistory}
              seasonNumber={world.seasonState.seasonNumber}
              seasonStartLevels={world.seasonStartLevels}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ══════════════════════════════════════════════════════════════════════
//  PRE-MATCH VIEW
// ══════════════════════════════════════════════════════════════════════

function PreMatchView({
  fixture,
  homeTeam,
  awayTeam,
  homeState,
  awayState,
  homeCoach,
  awayCoach,
  homeSquad,
  awaySquad,
  globalWindowIdx,
  playerStats,
  playerStatSegments,
  seasonStartLevels,
  playerAwardsHistory,
  seasonNumber,
}: {
  fixture: MatchFixture;
  homeTeam: TeamBase;
  awayTeam: TeamBase;
  homeState: TeamState | undefined;
  awayState: TeamState | undefined;
  homeCoach: CoachBase | null;
  awayCoach: CoachBase | null;
  homeSquad?: Player[];
  awaySquad?: Player[];
  globalWindowIdx: number;
  playerStats: GameWorld['playerStats'];
  playerStatSegments: GameWorld['playerStatSegments'];
  seasonStartLevels: GameWorld['seasonStartLevels'];
  playerAwardsHistory: GameWorld['playerAwardsHistory'];
  seasonNumber: number;
}) {
  const prediction: MatchPrediction | null = useMemo(() => {
    if (!homeState || !awayState) return null;
    return predictMatch(homeTeam, awayTeam, homeState, awayState, homeCoach, awayCoach, {
      fixture,
      homeSquad,
      awaySquad,
      globalWindowIdx,
      playerStats,
      playerStatSegments,
      seasonStartLevels,
      playerAwardsHistory,
      seasonNumber,
    });
  }, [
    fixture, homeTeam, awayTeam, homeState, awayState, homeCoach, awayCoach,
    homeSquad, awaySquad, globalWindowIdx, playerStats, playerStatSegments, seasonStartLevels,
    playerAwardsHistory, seasonNumber,
  ]);

  if (!prediction || !homeState || !awayState) return null;

  return (
    <div>
      {/* ──── Header with team colors ──── */}
      <div
        className="flex items-stretch overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${homeTeam.color}22 0%, transparent 40%, transparent 60%, ${awayTeam.color}22 100%)`,
        }}
      >
        <div
          className="w-1.5 shrink-0"
          style={{ backgroundColor: homeTeam.color }}
        />
        <div className="flex-1 flex items-center justify-between px-3 sm:px-5 py-3 sm:py-5">
          {/* Home team */}
          <div className="flex-1 min-w-0">
            <Link
              to={`/team/${fixture.homeTeamId}`}
              className="text-lg font-bold text-slate-100 hover:text-blue-400 transition-colors"
            >
              {homeTeam.shortName}
            </Link>
            <span className="ml-2 text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">
              综合 {homeTeam.overall}
            </span>
            {!fixture.isNeutralVenue && (
              <span className="ml-1.5 text-xs text-green-400">(主)</span>
            )}
            {fixture.tournamentHostTeamId === homeTeam.id && (
              <span data-testid="world-cup-host-badge" className="ml-1.5 rounded bg-emerald-900/60 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">东道主</span>
            )}
          </div>

          {/* VS */}
          <div className="text-center px-4 shrink-0">
            <div className="text-2xl font-black text-slate-500">VS</div>
            <div className="text-xs text-slate-600 mt-0.5">
              {fixture.competitionName} - {cnRoundLabel(fixture.roundLabel)}
            </div>
            {fixture.leg && (
              <div data-testid="match-leg-badge" className="mt-0.5 text-[10px] font-semibold text-sky-300">
                {fixture.leg === 1 ? '首回合' : '次回合'}
              </div>
            )}
            <VenueTag
              isNeutralVenue={fixture.isNeutralVenue}
              className="mt-0.5 text-[10px]"
            />
          </div>

          {/* Away team */}
          <div className="flex-1 min-w-0 text-right">
            {!fixture.isNeutralVenue && (
              <span className="mr-1.5 text-xs text-slate-500">(客)</span>
            )}
            <span className="mr-2 text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">
              综合 {awayTeam.overall}
            </span>
            <Link
              to={`/team/${fixture.awayTeamId}`}
              className="text-lg font-bold text-slate-100 hover:text-blue-400 transition-colors"
            >
              {awayTeam.shortName}
            </Link>
            {fixture.tournamentHostTeamId === awayTeam.id && (
              <span data-testid="world-cup-host-badge" className="ml-1.5 rounded bg-emerald-900/60 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">东道主</span>
            )}
          </div>
        </div>
        <div
          className="w-1.5 shrink-0"
          style={{ backgroundColor: awayTeam.color }}
        />
      </div>

      {/* ──── Coach info row ──── */}
      <div className="flex items-center justify-between px-6 py-2 border-b border-slate-700/50 text-xs text-slate-400">
        <div>
          {homeCoach ? (
            <>
              <span className="text-slate-300">{homeCoach.name}</span>
              <span className="mx-1">-</span>
              <span>{getCoachStyleLabel(homeCoach.style)}</span>
              <span className="ml-1 text-slate-500">({homeCoach.rating})</span>
            </>
          ) : (
            <span className="text-slate-600">教练空缺</span>
          )}
        </div>
        <div>
          {awayCoach ? (
            <>
              <span className="text-slate-500">({awayCoach.rating})</span>
              <span className="mr-1">{getCoachStyleLabel(awayCoach.style)}</span>
              <span className="mx-1">-</span>
              <span className="text-slate-300">{awayCoach.name}</span>
            </>
          ) : (
            <span className="text-slate-600">教练空缺</span>
          )}
        </div>
      </div>

      <div data-testid="pre-match-tactics" className="grid grid-cols-2 border-b border-slate-700/50 bg-slate-900/30">
        {[
          { side: 'home', tactics: prediction.homeTactics, color: homeTeam.color },
          { side: 'away', tactics: prediction.awayTactics, color: awayTeam.color },
        ].map(({ side, tactics, color }) => (
          <div
            key={side}
            className={`min-w-0 px-3 py-3 sm:px-6 ${side === 'away' ? 'border-l border-slate-700/50 text-right' : ''}`}
          >
            <div className={`flex flex-wrap items-center gap-1.5 ${side === 'away' ? 'justify-end' : ''}`}>
              <span className="font-mono text-sm font-bold text-slate-100">{tactics.formation}</span>
              <span className="text-xs font-semibold" style={{ color }}>{APPROACH_LABELS[tactics.approach]}</span>
            </div>
            {/* 触屏没有 hover：战术理由和标签必须常驻换行展示，不能只挂在 title 上。 */}
            <p className="mt-1 break-words text-[10px] leading-4 text-slate-500">
              {TACTICS_REASON_LABELS[tactics.reason]} · {tactics.tags.join(' · ')}
            </p>
          </div>
        ))}
      </div>

      {prediction.featuredPlayers.length > 0 && (
        <div data-testid="pre-match-featured" className="border-b border-amber-400/15 bg-amber-400/[0.035] px-3 py-2.5 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[10px] font-semibold text-amber-300">本场焦点</span>
            <span className="truncate text-[10px] text-slate-500">
              {describeFeaturedMatchup(prediction.featuredPlayers, homeTeam.id, awayTeam.id) ?? '关键球员值得观察'}
            </span>
          </div>
          <div className="mt-2 flex gap-2 overflow-x-auto pb-0.5">
            {prediction.featuredPlayers.map(player => (
              <Link
                key={player.playerId}
                to={`/player/${player.playerId}`}
                className="shrink-0 border-l-2 border-amber-400/60 pl-2 text-xs text-slate-300 hover:text-amber-200"
              >
                <span className="font-semibold">{player.playerName}</span>
                <span className="ml-1 text-[10px] text-slate-500">
                  {player.position} · {FEATURED_PLAYER_REASON_LABELS[player.reason]}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ──── Win probability bar ──── */}
      <div className="px-6 py-4">
        <div className="flex h-5 rounded-full overflow-hidden bg-slate-700 mb-2">
          <div
            className="bg-green-500 flex items-center justify-center text-[10px] font-bold text-white transition-all"
            style={{ width: `${prediction.homeWinPct}%` }}
          >
            {prediction.homeWinPct > 12 && `${prediction.homeWinPct}%`}
          </div>
          <div
            className="bg-slate-500 flex items-center justify-center text-[10px] font-bold text-white transition-all"
            style={{ width: `${prediction.drawPct}%` }}
          >
            {prediction.drawPct > 10 && `${prediction.drawPct}%`}
          </div>
          <div
            className="bg-red-500 flex items-center justify-center text-[10px] font-bold text-white transition-all"
            style={{ width: `${prediction.awayWinPct}%` }}
          >
            {prediction.awayWinPct > 12 && `${prediction.awayWinPct}%`}
          </div>
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-green-400">主胜 {prediction.homeWinPct}%</span>
          <span className="text-slate-400">平局 {prediction.drawPct}%</span>
          <span className="text-red-400">客胜 {prediction.awayWinPct}%</span>
        </div>
        {/* Expected goals are continuous model values, not a literal scoreline. */}
        <div className="text-center mt-3">
          <span className="text-sm text-slate-500" data-testid="expected-goals-label">预期进球</span>
          <div className="text-3xl font-black text-slate-200 tracking-wider mt-0.5">
            {prediction.predictedHomeGoals} - {prediction.predictedAwayGoals}
          </div>
        </div>
      </div>

      {/* ──── State comparison table ──── */}
      <div className="px-6 pb-4">
        <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
          状态对比
        </h4>
        <div className="space-y-1.5">
          <ComparisonRow
            label="士气"
            homeVal={homeState.morale}
            awayVal={awayState.morale}
            max={100}
          />
          <ComparisonRow
            label="体能"
            homeVal={100 - homeState.fatigue}
            awayVal={100 - awayState.fatigue}
            max={100}
          />
          <MomentumRow
            label="势头"
            homeVal={homeState.momentum}
            awayVal={awayState.momentum}
          />
          <ComparisonRow
            label="阵容健康"
            homeVal={homeState.squadHealth}
            awayVal={awayState.squadHealth}
            max={100}
          />
          <ComparisonRow
            label="教练压力"
            homeVal={homeState.coachPressure}
            awayVal={awayState.coachPressure}
            max={100}
            invertColor
          />
          {/* Recent form */}
          <div className="flex items-center py-1">
            <div className="flex-1 flex justify-end gap-0.5 pr-3">
              {formatForm(homeState.recentForm?.slice(-5) ?? []).map((f, i) => (
                <span
                  key={i}
                  className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold text-white ${f.color}`}
                >
                  {f.label}
                </span>
              ))}
              {(!homeState.recentForm || homeState.recentForm.length === 0) && (
                <span className="text-xs text-slate-600">-</span>
              )}
            </div>
            <span className="text-xs text-slate-500 w-16 text-center shrink-0">近况</span>
            <div className="flex-1 flex gap-0.5 pl-3">
              {formatForm(awayState.recentForm?.slice(-5) ?? []).map((f, i) => (
                <span
                  key={i}
                  className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold text-white ${f.color}`}
                >
                  {f.label}
                </span>
              ))}
              {(!awayState.recentForm || awayState.recentForm.length === 0) && (
                <span className="text-xs text-slate-600">-</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ──── Base stats comparison (dual bar) ──── */}
      <div className="px-6 pb-4">
        <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
          实力对比
        </h4>
        <div className="space-y-1.5">
          <DualBar label="进攻" homeVal={homeTeam.attack} awayVal={awayTeam.attack} homeColor={homeTeam.color} awayColor={awayTeam.color} />
          <DualBar label="中场" homeVal={homeTeam.midfield} awayVal={awayTeam.midfield} homeColor={homeTeam.color} awayColor={awayTeam.color} />
          <DualBar label="防守" homeVal={homeTeam.defense} awayVal={awayTeam.defense} homeColor={homeTeam.color} awayColor={awayTeam.color} />
          <DualBar label="稳定" homeVal={homeTeam.stability} awayVal={awayTeam.stability} homeColor={homeTeam.color} awayColor={awayTeam.color} />
          <DualBar label="深度" homeVal={homeTeam.depth} awayVal={awayTeam.depth} homeColor={homeTeam.color} awayColor={awayTeam.color} />
        </div>
      </div>

      {/* ──── Verdict + Hot Tip ──── */}
      <div className="px-6 pb-5">
        <div data-testid="match-factors" className="border-y border-slate-700/60 py-3 mb-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-semibold text-slate-400">本场真实影响因素</h4>
            <span className="text-[11px] text-slate-600">来自比赛模型</span>
          </div>
          {prediction.factors.length > 0 ? (
            <div className="divide-y divide-slate-700/40">
              {prediction.factors.map(factor => {
                const sideColor = factor.beneficiary === 'home'
                  ? homeTeam.color
                  : factor.beneficiary === 'away'
                    ? awayTeam.color
                    : '#94a3b8';
                return (
                  <div key={factor.source} className="flex gap-3 py-2.5">
                    <span className="w-1 self-stretch rounded-sm shrink-0" style={{ backgroundColor: sideColor }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={factor.direction === 'negative' ? 'text-sm font-medium text-red-300' : 'text-sm font-medium text-slate-200'}>
                          {factor.label}
                        </span>
                        <span className="flex gap-1 shrink-0" aria-label={`重要度 ${factor.importance}`}>
                          {[1, 2, 3].map(level => (
                            <span key={level} className={`w-1.5 h-1.5 rounded-full ${level <= factor.importance ? 'bg-amber-400' : 'bg-slate-700'}`} />
                          ))}
                        </span>
                      </div>
                      <p className="text-xs leading-5 text-slate-500 mt-0.5">{factor.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">双方赛前条件接近，没有单项因素形成明显区分。</p>
          )}
        </div>
        <div className="bg-slate-700/60 rounded-lg p-4 space-y-2">
          <div className="text-sm text-slate-200 font-medium">{prediction.verdict}</div>
          {prediction.hotTip && (
            <div className="text-xs text-amber-400 bg-amber-900/30 rounded-lg px-3 py-2">
              {prediction.hotTip}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  POST-MATCH VIEW
// ══════════════════════════════════════════════════════════════════════

function PostMatchView({
  fixture,
  result,
  world,
  homeTeam,
  awayTeam,
}: {
  fixture: MatchFixture;
  result: MatchResult;
  world: GameWorld;
  homeTeam: TeamBase;
  awayTeam: TeamBase;
}) {
  const totalHome = result.homeGoals + (result.etHomeGoals ?? 0);
  const totalAway = result.awayGoals + (result.etAwayGoals ?? 0);
  const homeWon = totalHome > totalAway;
  const awayWon = totalAway > totalHome;
  const isDraw = totalHome === totalAway;
  const neutralVenue = fixture.isNeutralVenue ?? result.isNeutralVenue ?? false;

  // For penalties, determine winner
  const penaltyHomeWon = result.penalties && (result.penaltyHome ?? 0) > (result.penaltyAway ?? 0);
  const penaltyAwayWon = result.penalties && (result.penaltyAway ?? 0) > (result.penaltyHome ?? 0);
  const deviation = analyzeDestinyDeviation(result);
  const turningPoints = extractMatchTurningPoints(result);

  const goalEvents = result.events.filter(
    (event) => event.type === 'goal' || event.type === 'own_goal',
  );
  const shootoutEvents = result.events.filter(
    event => event.type === 'penalty_goal' || event.type === 'penalty_miss',
  );
  const winnerTeamId = homeWon ? fixture.homeTeamId : awayWon ? fixture.awayTeamId : null;
  const playerMap = new Map(Object.values(world.squads).flat().map(player => [player.uuid, player]));
  const impactByPlayer = new Map(computeMatchPlayerImpacts({
    ...result,
    winnerTeamId,
  }, playerMap).map(impact => [impact.playerId, impact]));
  const featuredMatchup = describeFeaturedMatchup(
    result.featuredPlayers ?? [],
    fixture.homeTeamId,
    fixture.awayTeamId,
  );

  return (
    <div>
      {/* ──── Score header ──── */}
      <div
        className="overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${homeTeam.color}22 0%, transparent 40%, transparent 60%, ${awayTeam.color}22 100%)`,
        }}
      >
        <div className="flex items-center justify-between px-6 py-6">
          {/* Home team name */}
          <div className="flex-1 min-w-0">
            <Link
              to={`/team/${fixture.homeTeamId}`}
              className={`text-lg font-bold transition-colors ${
                homeWon || penaltyHomeWon ? 'text-green-400' : 'text-slate-300'
              } hover:text-blue-400`}
            >
              {homeTeam.name}
            </Link>
            {!neutralVenue && (
              <span data-testid="match-venue-home" className="ml-1.5 text-xs text-green-400">(主)</span>
            )}
          </div>

          {/* Score */}
          <div className="text-center px-4 shrink-0">
            <div className="flex items-center gap-3">
              <span
                className={`text-4xl font-black ${
                  homeWon || penaltyHomeWon ? 'text-green-400' : isDraw && !result.penalties ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {result.homeGoals}
              </span>
              <span className="text-2xl text-slate-600">:</span>
              <span
                className={`text-4xl font-black ${
                  awayWon || penaltyAwayWon ? 'text-green-400' : isDraw && !result.penalties ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {result.awayGoals}
              </span>
            </div>
            {/* ET / Penalty indicator */}
            <div className="text-xs text-slate-500 mt-1 space-x-2">
              <span>{result.competitionName} - {cnRoundLabel(result.roundLabel)}</span>
              {fixture.leg && (
                <span data-testid="match-leg-badge" className="font-semibold text-sky-300">
                  {fixture.leg === 1 ? '首回合' : '次回合'}
                </span>
              )}
              <VenueTag isNeutralVenue={neutralVenue} />
              {result.extraTime && (
                <span className="text-amber-400">
                  加时 {result.etHomeGoals ?? 0}-{result.etAwayGoals ?? 0}
                  {result.penalties && ` · 点球 ${result.penaltyHome}-${result.penaltyAway}`}
                </span>
              )}
            </div>
          </div>

          {/* Away team name */}
          <div className="flex-1 min-w-0 text-right">
            {!neutralVenue && (
              <span data-testid="match-venue-away" className="mr-1.5 text-xs text-slate-500">(客)</span>
            )}
            <Link
              to={`/team/${fixture.awayTeamId}`}
              className={`text-lg font-bold transition-colors ${
                awayWon || penaltyAwayWon ? 'text-green-400' : 'text-slate-300'
              } hover:text-blue-400`}
            >
              {awayTeam.name}
            </Link>
          </div>
        </div>
      </div>

      {/* ──── Half-time score ──── */}
      {(() => {
        const firstHalfGoals = goalEvents.filter(e => e.minute <= 45);
        const htHome = firstHalfGoals.filter(e => e.teamId === fixture.homeTeamId).length;
        const htAway = firstHalfGoals.filter(e => e.teamId === fixture.awayTeamId).length;
        return (
          <div className="px-6 py-2 border-b border-slate-700/50 flex items-center justify-center gap-4 text-xs">
            <span className="text-slate-500">上半场</span>
            <span className="font-bold text-slate-300">{htHome} - {htAway}</span>
            <span className="text-slate-700">|</span>
            <span className="text-slate-500">下半场</span>
            <span className="font-bold text-slate-300">{result.homeGoals - htHome} - {result.awayGoals - htAway}</span>
            {result.extraTime && (
              <>
                <span className="text-slate-700">|</span>
                <span className="text-slate-500">加时</span>
                <span className="font-bold text-amber-400">{result.etHomeGoals ?? 0} - {result.etAwayGoals ?? 0}</span>
              </>
            )}
          </div>
        );
      })()}

      {(result.homeTactics || result.awayTactics) && (
        <div data-testid="post-match-tactics" className="border-b border-slate-700/50 bg-slate-900/25 px-4 py-3 sm:px-6">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h4 className="text-xs font-semibold text-slate-400">战术观察</h4>
            <span className="text-[10px] text-slate-600">冻结于赛前</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            {[
              { team: homeTeam, tactics: result.homeTactics, shots: result.stats.shots[0], possession: result.stats.possession[0] },
              { team: awayTeam, tactics: result.awayTactics, shots: result.stats.shots[1], possession: result.stats.possession[1] },
            ].map(({ team, tactics, shots, possession }) => (
              <div key={team.id} className="min-w-0 border-l-2 pl-2" style={{ borderColor: team.color }}>
                <div className="truncate font-semibold text-slate-200" title={team.name}>{team.shortName}</div>
                {tactics ? (
                  <>
                    <div className="mt-0.5 font-mono text-amber-300">{tactics.formation} · {APPROACH_LABELS[tactics.approach]}</div>
                    <p className="mt-1 text-[10px] leading-4 text-slate-500">
                      控球 {possession}% · 射门 {shots} 次 · {tactics.tags.join(' · ')}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-[10px] text-slate-600">历史比赛未记录部署</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ──── Result explanation ──── */}
      <div className="px-6 py-4 border-b border-slate-700/50">
        <div data-testid="destiny-deviation" className="flex items-start justify-between gap-4">
          <div>
            <h4 className="text-xs font-semibold text-slate-500 mb-1">命运偏差</h4>
            <p className="text-xs leading-5 text-slate-400">{deviation.summary}</p>
          </div>
          <span className={`text-xs font-semibold px-2 py-1 rounded shrink-0 ${
            deviation.tier === 'major_upset'
              ? 'bg-red-950/60 text-red-300'
              : deviation.tier === 'upset'
                ? 'bg-amber-950/60 text-amber-300'
                : deviation.tier === 'minor'
                  ? 'bg-blue-950/60 text-blue-300'
                  : 'bg-slate-700 text-slate-300'
          }`}>
            {deviation.label}
          </span>
        </div>
        <div data-testid="turning-points" className="mt-3 pt-3 border-t border-slate-700/40">
          <h4 className="text-xs font-semibold text-slate-500 mb-2">比赛转折</h4>
          {turningPoints.length > 0 ? (
            <div className="space-y-2">
              {turningPoints.map(point => (
                <div key={`${point.type}-${point.minute ?? 0}`} className="flex gap-2 text-xs leading-5">
                  <span className="text-amber-400 font-semibold shrink-0">{point.title}</span>
                  <span className="text-slate-400">
                    {point.detail.replaceAll('主队', homeTeam.shortName).replaceAll('客队', awayTeam.shortName)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs leading-5 text-slate-500">
              {result.detailsArchived
                ? '详细事件已归档，无法可靠重建比赛转折。'
                : '没有明确的单一转折，结果主要来自赛前条件与比赛随机波动。'}
            </p>
          )}
        </div>
      </div>

      {(result.featuredPlayers?.length ?? 0) > 0 && (
        <div data-testid="post-match-featured" className="border-b border-amber-400/15 bg-amber-400/[0.025] px-4 py-4 sm:px-6">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h4 className="text-xs font-semibold text-amber-300">焦点球员表现</h4>
            {featuredMatchup && <span className="truncate text-[10px] text-slate-500">{featuredMatchup}</span>}
          </div>
          <div className="divide-y divide-slate-700/40">
            {result.featuredPlayers?.map(player => {
              const impact = impactByPlayer.get(player.playerId);
              return (
                <Link
                  key={player.playerId}
                  to={`/player/${player.playerId}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-xs hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-200">{player.playerName}</div>
                    <div className="mt-0.5 truncate text-[10px] text-slate-500">
                      {player.position} · {FEATURED_PLAYER_REASON_LABELS[player.reason]} · {PLAYER_IMPACT_UNIT_LABELS[player.impactUnit]} +{player.marginalUnitImpact.toFixed(1)}
                    </div>
                  </div>
                  <span className={`text-[10px] ${impact?.band === 'decisive' ? 'text-amber-300' : impact?.band === 'excellent' ? 'text-emerald-300' : 'text-slate-400'}`}>
                    {impact?.summary ?? '本场受到限制'}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* ──── Goal timeline ──── */}
      {goalEvents.length > 0 && (
        <div className="px-6 py-4 border-b border-slate-700/50">
          <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
            进球时间线
          </h4>
          <div className="space-y-1.5">
            {[...goalEvents]
              .sort((a, b) => a.minute - b.minute)
              .map((event, i) => {
                // `own_goal` carries the club that benefited, not the
                // defender who put it in — the same rule `live-score` and
                // `goal-facts` use. Inverting it put an own goal on the
                // wrong side of the timeline.
                const isHomeGoal = event.teamId === fixture.homeTeamId;
                return (
                  <div key={i} className="flex items-center text-sm">
                    {isHomeGoal ? (
                      <>
                        <div className="flex-1 text-right pr-3">
                          <span className="text-slate-300">{event.description}</span>
                          {event.type === 'own_goal' && (
                            <span className="text-red-400 text-xs ml-1">(乌龙球)</span>
                          )}
                        </div>
                        <span className="w-10 text-center text-xs font-mono text-amber-400 bg-slate-700 rounded px-1.5 py-0.5 shrink-0">
                          {event.minute}'
                        </span>
                        <div className="flex-1 pl-3" />
                      </>
                    ) : (
                      <>
                        <div className="flex-1 pr-3" />
                        <span className="w-10 text-center text-xs font-mono text-amber-400 bg-slate-700 rounded px-1.5 py-0.5 shrink-0">
                          {event.minute}'
                        </span>
                        <div className="flex-1 text-left pl-3">
                          <span className="text-slate-300">{event.description}</span>
                          {event.type === 'own_goal' && (
                            <span className="text-red-400 text-xs ml-1">(乌龙球)</span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {shootoutEvents.length > 0 && (
        <div className="border-b border-slate-700/50 px-6 py-4">
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">点球大战</h4>
          <div className="space-y-1.5">
            {shootoutEvents.map((event, index) => (
              <div key={`${event.minute}:${event.teamId}:${index}`} className="grid grid-cols-[2rem_1rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                <span className="font-mono text-[10px] text-amber-400">{shootoutEventLabel(event)}</span>
                <span className={`h-2.5 w-2.5 rounded-full ${event.type === 'penalty_goal' ? 'bg-emerald-400' : 'bg-rose-500'}`} />
                <span className="min-w-0 text-slate-400">{event.description}</span>
                <span className="text-[10px] text-slate-600">{getTeamShortName(event.teamId, world.teamBases)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ──── Match stats bars ──── */}
      <div className="px-6 py-4 border-b border-slate-700/50">
        <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
          比赛数据
        </h4>
        <div className="space-y-2">
          <StatBar label="控球率" homeVal={result.stats.possession[0]} awayVal={result.stats.possession[1]} suffix="%" />
          <StatBar label="射门" homeVal={result.stats.shots[0]} awayVal={result.stats.shots[1]} />
          <StatBar label="射正" homeVal={result.stats.shotsOnTarget[0]} awayVal={result.stats.shotsOnTarget[1]} />
          <StatBar label="角球" homeVal={result.stats.corners[0]} awayVal={result.stats.corners[1]} />
          <StatBar label="犯规" homeVal={result.stats.fouls[0]} awayVal={result.stats.fouls[1]} />
          <StatBar label="黄牌" homeVal={result.stats.yellowCards[0]} awayVal={result.stats.yellowCards[1]} warnColor />
          <StatBar label="红牌" homeVal={result.stats.redCards[0]} awayVal={result.stats.redCards[1]} warnColor />
        </div>
      </div>

      {/* ──── Full events list ──── */}
      {result.detailsArchived && (
        <div className="px-6 py-3 text-xs text-amber-300 bg-amber-950/20 border-b border-amber-800/30">
          该场比赛的事件回放与出场阵容快照已被清理，比分和技术统计仍完整保留。
        </div>
      )}
      {result.events.length > 0 && (
        <div className="px-6 py-4 pb-5">
          <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
            赛事回顾
          </h4>
          <div className="space-y-1">
            {[...result.events]
              .sort((a, b) => a.minute - b.minute)
              .map((event, i) => (
                <div
                  key={i}
                  className="flex items-center text-xs py-1 border-b border-slate-700/30 last:border-0"
                >
                  <span className="w-8 text-right font-mono text-slate-500 shrink-0">
                    {shootoutEventLabel(event)}
                  </span>
                  <span className="mx-2 shrink-0">{getEventIcon(event.type)}</span>
                  <span
                    className={`${
                      event.teamId === fixture.homeTeamId ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {event.description}
                  </span>
                  <span className="ml-auto text-slate-600 text-[10px] shrink-0">
                    {getTeamShortName(event.teamId, world.teamBases)}
                  </span>
                </div>
              ))}
          </div>

          {/* MOTM */}
          {result.motm && (
            <div className="mt-3 bg-amber-900/20 rounded-lg px-3 py-2 text-xs text-amber-400">
              <span className="font-semibold">全场最佳:</span> {result.motm.playerName}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  Sub-components
// ══════════════════════════════════════════════════════════════════════

/** Comparison row: two bars going outward from center label */
function ComparisonRow({
  label,
  homeVal,
  awayVal,
  max,
  invertColor,
}: {
  label: string;
  homeVal: number;
  awayVal: number;
  max: number;
  invertColor?: boolean;
}) {
  const homeColor = invertColor
    ? homeVal > 60
      ? 'bg-red-500'
      : homeVal > 35
      ? 'bg-amber-500'
      : 'bg-blue-500'
    : 'bg-blue-500';
  const awayColor = invertColor
    ? awayVal > 60
      ? 'bg-red-500'
      : awayVal > 35
      ? 'bg-amber-500'
      : 'bg-orange-500'
    : 'bg-orange-500';

  return (
    <div className="flex items-center py-0.5">
      <span className="text-xs text-slate-400 w-8 text-right shrink-0">
        {Math.round(homeVal)}
      </span>
      <div className="flex-1 flex justify-end px-2">
        <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden">
          <div
            className={`h-full ${homeColor} rounded-full float-right`}
            style={{ width: `${(homeVal / max) * 100}%` }}
          />
        </div>
      </div>
      <span className="text-xs text-slate-500 w-16 text-center shrink-0">{label}</span>
      <div className="flex-1 px-2">
        <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden">
          <div
            className={`h-full ${awayColor} rounded-full`}
            style={{ width: `${(awayVal / max) * 100}%` }}
          />
        </div>
      </div>
      <span className="text-xs text-slate-400 w-8 shrink-0">
        {Math.round(awayVal)}
      </span>
    </div>
  );
}

/** Momentum row with colored +/- */
function MomentumRow({
  label,
  homeVal,
  awayVal,
}: {
  label: string;
  homeVal: number;
  awayVal: number;
}) {
  const fmt = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  const clr = (v: number) =>
    v > 0 ? 'text-green-400' : v < 0 ? 'text-red-400' : 'text-slate-500';

  return (
    <div className="flex items-center py-0.5">
      <span className={`text-xs font-semibold w-8 text-right shrink-0 ${clr(homeVal)}`}>
        {fmt(homeVal)}
      </span>
      <div className="flex-1 px-2" />
      <span className="text-xs text-slate-500 w-16 text-center shrink-0">{label}</span>
      <div className="flex-1 px-2" />
      <span className={`text-xs font-semibold w-8 shrink-0 ${clr(awayVal)}`}>
        {fmt(awayVal)}
      </span>
    </div>
  );
}

/** Dual bar meeting in the middle (base stats) */
function DualBar({
  label,
  homeVal,
  awayVal,
  homeColor,
  awayColor,
}: {
  label: string;
  homeVal: number;
  awayVal: number;
  homeColor: string;
  awayColor: string;
}) {
  const maxVal = 100;
  return (
    <div className="flex items-center py-0.5">
      <span className="text-xs text-slate-400 w-8 text-right shrink-0">{homeVal}</span>
      <div className="flex-1 flex justify-end px-2">
        <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full float-right"
            style={{
              width: `${(homeVal / maxVal) * 100}%`,
              backgroundColor: homeColor,
              opacity: 0.7,
            }}
          />
        </div>
      </div>
      <span className="text-xs text-slate-500 w-10 text-center shrink-0 font-mono">
        {label}
      </span>
      <div className="flex-1 px-2">
        <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: `${(awayVal / maxVal) * 100}%`,
              backgroundColor: awayColor,
              opacity: 0.7,
            }}
          />
        </div>
      </div>
      <span className="text-xs text-slate-400 w-8 shrink-0">{awayVal}</span>
    </div>
  );
}

/** Post-match stat comparison bar */
function StatBar({
  label,
  homeVal,
  awayVal,
  suffix,
  warnColor,
}: {
  label: string;
  homeVal: number;
  awayVal: number;
  suffix?: string;
  warnColor?: boolean;
}) {
  const total = homeVal + awayVal || 1;
  const homePct = (homeVal / total) * 100;
  const awayPct = (awayVal / total) * 100;

  return (
    <div>
      <div className="flex justify-between text-xs mb-0.5">
        <span className={`font-medium ${homeVal > awayVal ? 'text-slate-200' : 'text-slate-400'}`}>
          {homeVal}{suffix ?? ''}
        </span>
        <span className="text-slate-500">{label}</span>
        <span className={`font-medium ${awayVal > homeVal ? 'text-slate-200' : 'text-slate-400'}`}>
          {awayVal}{suffix ?? ''}
        </span>
      </div>
      <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-700 gap-0.5">
        <div
          className={`rounded-l-full ${warnColor ? 'bg-amber-500' : 'bg-blue-500'}`}
          style={{ width: `${homePct}%` }}
        />
        <div
          className={`rounded-r-full ${warnColor ? 'bg-amber-500' : 'bg-orange-500'}`}
          style={{ width: `${awayPct}%` }}
        />
      </div>
    </div>
  );
}

/** Event type icon */
function getEventIcon(type: MatchEvent['type']): string {
  switch (type) {
    case 'goal':
      return '\u26BD';
    case 'penalty_goal':
      return '\u26BD';
    case 'own_goal':
      return '\u26BD';
    case 'penalty_miss':
      return '\u274C';
    case 'miss':
      return '\u274C';
    case 'yellow_card':
      return '\uD83D\uDFE8';
    case 'red_card':
      return '\uD83D\uDFE5';
    case 'save':
      return '\uD83E\uDDE4';
    case 'assist':
      return '\uD83C\uDFA5';
    case 'substitution':
      return '\u21C4';
    case 'corner':
      return '\u2691';
    case 'free_kick':
      return '\u25CE';
    default:
      return '\u2022';
  }
}

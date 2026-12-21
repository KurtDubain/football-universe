import { useEffect, useMemo } from 'react';
import { useParams, useLocation, Link } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { formatMarketValue } from '../engine/economy/market-value';
import { getPlayerTags, STYLE_TAG_META, TAG_META } from '../engine/players/tags';
import { effectiveGoalScoring } from '../engine/players/development';
import { Icon, IconName } from '../components/Icon';
import { computePlayerRivals } from '../engine/players/player-rivalries';
import { computePlayerCareerTotals } from '../engine/players/career-totals';
import { playerCareerScore } from '../engine/players/career-score';
import {
  getCurrentPlayerStatRow,
  getCurrentPlayerClubStatRows,
  getCurrentPlayerStatRows,
  getCurrentOverallRows,
  getPlayerClubStatRow,
  getPlayerRowPerformance,
  type PlayerStatRow,
} from '../engine/players/player-stat-selectors';
import type { Player, PlayerRetirement, PlayerSeasonStats, PlayerTag, StyleTag } from '../types/player';
import type { GameWorld } from '../engine/season/season-manager';
import { EmptyState, Panel } from '../components/ui';
import { POSITION_CHIP, POSITION_CHIP_BASE } from '../components/position-chip';
import { getPositionHeadlineMetrics } from './player-detail-metrics';
import TransferTeamLink from '../components/TransferTeamLink';
import {
  buildRecentPlayerForm,
  FAVORITE_PLAYER_LIMIT,
  selectStarObservations,
} from '../engine/players/star-presence';
import NarrativeThread from '../components/NarrativeThread';
import { buildPlayerNarrativeThread } from '../engine/observation/narrative-threads';
import { playerCareerAwards } from '../engine/players/player-honors';
import { CLUB_HONOR_LIMITS, playerClubStints } from '../engine/honors/club-honors';
import ClubTrophyChip from '../components/ClubTrophyChip';
import InfoHint from '../components/InfoHint';

const TAG_HINT: Record<PlayerTag, string> = {
  loyal:        '忠诚 — 永不被豪门挖角',
  ambitious:    '野心家 — 被挖角概率 +12 个百分点',
  iron:         '铁人 — 受伤几率 ÷3',
  glass:        '玻璃人 — 受伤几率 ×2，市值打 7 折',
  clutch:       '大心脏 — 在杯赛决赛 / 德比战中进球倾向 ×1.3',
  late_bloomer: '大器晚成 — 巅峰年龄 28-32 岁',
  wanderer:     '浪子 — 每赛季 8% 概率想走，有球队接手才真的转会',
  hothead:      '火药桶 — 吃牌倾向大幅偏高，停赛更多',
  gentleman:    '干净利落 — 几乎不吃牌',
  solo:         '独狼 — 进球倾向 ×1.25，助攻倾向 ×0.45',
  leader:       '领袖 — 被挖角概率 ×0.6，市值 ×1.1',
  early_peak:   '少年老成 — 巅峰年龄 21-24 岁',
  mercenary:    '雇佣兵 — 选队只看钱，不看俱乐部声誉与教练体系',
};

const STYLE_HINT: Record<StyleTag, string> = {
  poacher:     '禁区猎手 — 进球倾向 ×1.55，助攻倾向 ×0.4',
  creator:     '机会制造者 — 助攻倾向 ×1.95，进球倾向 ×0.6',
  playmaker:   '组织核心 — 助攻倾向 ×1.9，防守投入 ×0.5',
  engine:      '工兵 — 防守投入 ×1.6，助攻倾向 ×0.55',
  shadow:      '影子前锋 — 进球倾向 ×2.2，防守投入 ×0.6',
  marker:      '盯人中卫 — 拦截 ×1.55，解围 ×0.7',
  sweeper:     '清道夫 — 解围 ×1.55，拦截 ×0.7',
  raider_df:   '带刀后卫 — 进攻贡献 ×4.0，防守投入 ×0.95',
  shotstopper: '门线型 — 被拒进球归自己的比例 60% → 78%',
  flaky:       '神经刀 — 每场在 48% 与 72% 之间摇摆',
};

const posLabel: Record<string, string> = { GK: '门将', DF: '后卫', MF: '中场', FW: '前锋' };

/**
 * Walk every squad to find a player by uuid. Returns the player and their
 * current team id (which may differ from any historical association — the
 * uuid is stable but teamId is not).
 */
function findPlayerByUuid(
  squads: Record<string, Player[]>,
  uuid: string,
): { player: Player; teamId: string } | null {
  for (const [teamId, squad] of Object.entries(squads)) {
    const player = squad.find((p) => p.uuid === uuid);
    if (player) return { player, teamId };
  }
  return null;
}

export default function PlayerDetail() {
  // The route param is named `id` for legacy URL compatibility, but the
  // value is now a Player.uuid. Old `${teamId}-${number}` URLs from
  // bookmarks before v8 will return "未找到" — that's expected.
  const { id: uuid } = useParams<{ id: string }>();
  const world = useGameStore((s) => s.world);
  const location = useLocation();
  const loaded = Boolean(world);
  useEffect(() => {
    if (!loaded || !location.hash) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' }));
    });
    return () => cancelAnimationFrame(frame);
  }, [loaded, location.hash, location.key]);

  if (!world || !uuid) return <div className="text-slate-400">正在加载...</div>;
  return <PlayerDetailContent world={world} uuid={uuid} />;
}

function PlayerDetailContent({ world, uuid }: { world: GameWorld; uuid: string }) {
  const favoritePlayerIds = useGameStore((state) => state.favoritePlayerIds);
  const toggleFavoritePlayer = useGameStore((state) => state.toggleFavoritePlayer);
  const found = findPlayerByUuid(world.squads, uuid);
  const player = found?.player;
  const teamId = found?.teamId;
  const team = teamId ? world.teamBases[teamId] : undefined;
  const stats = world.playerStats[uuid];

  // Position ranking among all players of same position. We must call hooks
  // unconditionally — guard with optional chaining inside instead of an
  // early return above the hooks.
  const posRanking = useMemo(() => {
    if (!player) return { rank: 0, total: 0 };
    const ownRow = getCurrentPlayerStatRow(world, uuid);
    if (!ownRow) return { rank: 0, total: 0 };
    const ownPerformance = getPlayerRowPerformance(world, ownRow);
    if (!ownPerformance.eligible) return { rank: 0, total: 0 };
    const allSamePos = getCurrentPlayerStatRows(world)
      .filter(row => row.identity.position === player.position)
      .filter(row => getPlayerRowPerformance(world, row).eligible);
    const score = (s: typeof allSamePos[number]) => getPlayerRowPerformance(world, s).positionQuality;
    const sorted = [...allSamePos].sort((a, b) => {
      return score(b) - score(a);
    });
    const rank = sorted.findIndex(s => s.playerId === uuid) + 1;
    return { rank, total: sorted.length };
  }, [world, player, uuid]);

  const overallRanking = useMemo(() => {
    if (!player) return { rank: 0, total: 0 };
    const rows = getCurrentOverallRows(world, Number.MAX_SAFE_INTEGER);
    const rank = rows.findIndex(row => row.playerId === uuid) + 1;
    return { rank, total: rows.length };
  }, [world, player, uuid]);

  const starContext = useMemo(() => {
    const activePlayers = Object.values(world.squads).flat();
    const playerMap = new Map(activePlayers.map(item => [item.uuid, item]));
    const results = world.seasonState.calendar
      .filter(window => window.completed)
      .flatMap(window => window.results ?? []);
    const recentForms = buildRecentPlayerForm(results, playerMap);
    const observations = selectStarObservations(activePlayers, {
      playerStats: world.playerStats,
      seasonNumber: world.seasonState.seasonNumber,
      playerAwardsHistory: world.playerAwardsHistory,
      playerStatSegments: world.playerStatSegments,
      seasonStartLevels: world.seasonStartLevels,
    }, recentForms);
    return {
      recentForm: recentForms.get(uuid) ?? null,
      worldFocus: observations.worldFocus.some(entry => entry.player.uuid === uuid),
      risingStar: observations.risingStars.some(entry => entry.player.uuid === uuid),
    };
  }, [world, uuid]);

  // Key match metrics — excludes shootout kicks; lateGoals uses RUNNING score
  // at goal time (not final score) so 89' goal in 3-1 game isn't counted, and
  // shootout 121+ kicks don't masquerade as last-minute drama.
  const keyMetrics = useMemo(() => {
    let finalGoals = 0;
    let lateGoals = 0;
    let hatTricks = 0;
    for (const w of world.seasonState.calendar) {
      if (!w.completed || !w.results) continue;
      for (const r of w.results) {
        // Only count regulation + extra time goals — skip shootout penalty_goal
        const myGoals = r.events.filter(
          e => e.playerId === uuid && e.type === 'goal' && e.minute <= 120,
        );
        if (myGoals.length === 0) continue;
        // Hat trick (3+ goals in single match)
        if (myGoals.length >= 3) hatTricks++;
        // Final goals (in cup finals)
        const isFinal = (r.competitionType === 'super_cup' || r.competitionType === 'world_cup' || r.competitionType === 'league_cup' || r.competitionType === 'continental_cup')
          && (r.roundLabel === 'Final' || r.roundLabel.includes('决赛'));
        if (isFinal) finalGoals += myGoals.length;
        const totalHome = r.homeGoals + (r.etHomeGoals ?? 0);
        const totalAway = r.awayGoals + (r.etAwayGoals ?? 0);
        const winnerTeamId = totalHome > totalAway ? r.homeTeamId : totalAway > totalHome ? r.awayTeamId : null;
        if (winnerTeamId && Math.abs(totalHome - totalAway) === 1) {
          lateGoals += myGoals.filter((goal) => goal.teamId === winnerTeamId && goal.minute >= 85 && goal.minute <= 120).length;
        }
      }
    }
    return { finalGoals, lateGoals, hatTricks };
  }, [world.seasonState.calendar, uuid]);

  // `goalScoring` is the stored peak; the age curve is applied at read time, so
  // the panel has to show the aged value or it would contradict the match engine.
  const goalScoringNow = player ? Math.round(effectiveGoalScoring(player)) : 0;
  const goalScoringPeak = player ? Math.round(player.goalScoring) : 0;

  const clubStats = useMemo(
    () => (teamId ? getPlayerClubStatRow(world, uuid, teamId) : undefined),
    [world, uuid, teamId],
  );

  const currentTeamClubRows = useMemo(
    () => (teamId ? getCurrentPlayerClubStatRows(world, teamId) : []),
    [world, teamId],
  );

  const currentSeasonClubSplits = useMemo(() => {
    const rows = getCurrentPlayerClubStatRows(world)
      .filter((row) => row.playerId === uuid)
      .filter((row) =>
        row.appearances > 0
        || row.goals > 0
        || row.assists > 0
        || row.cleanSheets > 0
        || row.saves > 0
        || row.keyBlocks > 0
        || row.bigChances > 0
        || row.keyPasses > 0
      );

    if (teamId && rows.some((row) => row.teamId !== teamId) && !rows.some((row) => row.teamId === teamId)) {
      rows.push(getPlayerClubStatRow(world, uuid, teamId));
    }

    return rows.sort((a, b) =>
      (b.teamId === teamId ? 1 : 0) - (a.teamId === teamId ? 1 : 0)
      || b.appearances - a.appearances
      || b.goals - a.goals
      || a.identity.teamName.localeCompare(b.identity.teamName),
    );
  }, [world, uuid, teamId]);

  if (!player || !team || !teamId) {
    // A pooled free agent has no club (the market sentinel is not a team), so
    // they land here too. The transfers page links every record to this route,
    // so without this branch every free agent read as "未找到".
    const pooled = world.freeAgentPool?.find((p) => p.uuid === uuid);
    if (pooled) {
      return <FreeAgentView player={pooled} world={world} />;
    }
    // The uuid isn't on any active squad. Before falling back to the
    // generic "未找到" dead-end, check the retirement archive — old links
    // to retired players should land on a graceful "已退役" view that
    // points the user toward the legends page.
    const retired = world.retirementHistory?.find((r) => r.uuid === uuid);
    if (retired) {
      return <RetiredPlayerView retired={retired} world={world} stats={stats} />;
    }
    // 旧书签（v8 前的 `${teamId}-${number}` URL）、跨赛季失效的 uuid 与分享链接都会
    // 落到这里。桌面端没有顶栏返回箭头，页面必须自己给一条出路。
    return (
      <EmptyState
        title="未找到该球员"
        description={`标识 ${uuid} 不在任何现役阵容或退役档案中。`}
        action={(
          <Link
            to="/players"
            className="inline-flex min-h-11 items-center rounded-md bg-[var(--action)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--action-hover)]"
          >
            返回球员中心
          </Link>
        )}
      />
    );
  }

  // Efficiency
  const appearances = stats?.appearances ?? 0;
  const starts = stats?.starts ?? 0;
  const substituteAppearances = stats?.substituteAppearances ?? 0;
  const minutesPlayed = stats?.minutesPlayed ?? 0;
  const goals = stats?.goals ?? 0;
  const assists = stats?.assists ?? 0;
  const goalsPerApp = appearances > 0 ? (goals / appearances).toFixed(2) : '0';
  const assistsPerApp = appearances > 0 ? (assists / appearances).toFixed(2) : '0';

  // Team contribution: denominator and numerator use club-specific segments,
  // so transferred-player totals do not leak into the current club's share.
  const clubGoals = clubStats?.goals ?? 0;
  const teamTotalGoals = currentTeamClubRows.reduce((sum, row) => sum + row.goals, 0);
  const contribution = teamTotalGoals > 0 ? Math.round((clubGoals / teamTotalGoals) * 100) : 0;
  const hasCompletedMatches = world.seasonState.calendar.some((window) => window.completed);
  const headlineMetrics = getPositionHeadlineMetrics(player.position, stats);
  const isFollowed = favoritePlayerIds.includes(uuid);
  const followLimitReached = !isFollowed && favoritePlayerIds.length >= FAVORITE_PLAYER_LIMIT;
  const narrativeThread = buildPlayerNarrativeThread(world, uuid);

  return (
    <div className="max-w-2xl space-y-5">
      {/* Header */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-5">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-lg flex items-center justify-center text-2xl font-black text-white shrink-0" style={{ backgroundColor: team.color }}>
            {player.number}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold text-slate-100">{player.name ?? `${player.number}号球员`}</h2>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <Link to={`/team/${teamId}`} className="flex min-h-6 items-center gap-1 text-xs text-blue-400 hover:text-blue-300">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: team.color }} />
                {team.name}
              </Link>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-400 font-mono">#{player.number}</span>
              <span className={`${POSITION_CHIP_BASE} ${POSITION_CHIP[player.position]}`}>
                {posLabel[player.position] ?? player.position}
              </span>
              {player.styleTag && STYLE_TAG_META[player.styleTag] && (
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded border ${STYLE_TAG_META[player.styleTag].color}`}
                  title={STYLE_HINT[player.styleTag]}
                >
                  {STYLE_TAG_META[player.styleTag].icon} {STYLE_TAG_META[player.styleTag].label}
                </span>
              )}
              {getPlayerTags(player).map(tag => TAG_META[tag] && (
                <span
                  key={tag}
                  className={`text-[10px] px-1.5 py-0.5 rounded border ${TAG_META[tag].color}`}
                  title={TAG_HINT[tag]}
                >
                  {TAG_META[tag].icon} {TAG_META[tag].label}
                </span>
              ))}
              <span className="text-xs text-slate-500">基础能力 {player.rating}</span>
              {player.age !== undefined && (
                <span className="text-xs text-slate-500">{player.age}岁</span>
              )}
              {team.region && (
                <span className="text-xs text-slate-500" title="出身地区(由初始球队决定)">📍{team.region.split('+')[0]}</span>
              )}
              {player.marketValue !== undefined && player.marketValue > 0 && (
                <span className="text-xs text-emerald-400 font-semibold">市值 {formatMarketValue(player.marketValue)}</span>
              )}
              {posRanking.rank > 0 && (
                <span className="text-[10px] text-slate-500">本季同位置表现第{posRanking.rank}/{posRanking.total}</span>
              )}
              {overallRanking.rank > 0 && (
                <span className="text-[10px] font-semibold text-amber-400">综合第{overallRanking.rank}/{overallRanking.total}</span>
              )}
              {starContext.worldFocus && (
                <span className="text-[10px] rounded border border-amber-600/45 bg-amber-500/10 px-1.5 py-0.5 font-semibold text-amber-300">世界焦点</span>
              )}
              {starContext.risingStar && (
                <span className="text-[10px] rounded border border-emerald-600/40 bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-300">U23 新星</span>
              )}
            </div>
          </div>
          <button
            type="button"
            data-ui-feedback={isFollowed ? 'toggle_off' : 'toggle_on'}
            onClick={() => toggleFavoritePlayer(uuid)}
            disabled={followLimitReached}
            aria-label={isFollowed ? `取消关注 ${player.name}` : `关注 ${player.name}`}
            title={followLimitReached ? `最多关注 ${FAVORITE_PLAYER_LIMIT} 名球员` : isFollowed ? '取消关注' : '关注球员'}
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors ${isFollowed ? 'border-amber-500/50 bg-amber-500/12 text-amber-300' : 'border-slate-700 text-slate-500 hover:border-slate-500 hover:text-slate-200'} disabled:cursor-not-allowed disabled:opacity-35`}
          >
            <Icon name="star" size={18} />
          </button>
        </div>
      </div>

      <NarrativeThread thread={narrativeThread} />
      <div id="season-performance" className="scroll-mt-4" />
      {appearances === 0 ? (
        <Panel padded={false}>
          <EmptyState
            title="本赛季尚无出场数据"
            description={hasCompletedMatches ? '球员登场后，这里会生成位置表现和赛季效率。' : '完成首场比赛后，这里会生成位置表现和赛季效率。'}
            icon={<Icon name="chart" size={20} />}
            className="py-7"
          />
        </Panel>
      ) : (
        <>
          {/* Current-season player-wide totals across all competitions. */}
          <section className="space-y-2" aria-labelledby="current-player-stats-heading">
            <div className="flex items-center justify-between gap-3">
              <h3 id="current-player-stats-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">当前赛季核心数据</h3>
              <span className="text-xs text-slate-500">全赛事 · {posLabel[player.position]}</span>
            </div>
            <div data-testid="position-headline-metrics" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {headlineMetrics.map(metric => (
                <StatBox key={metric.label} label={metric.label} value={metric.value} color={metric.color} tooltip={metric.tooltip} />
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {starts}次首发 · {substituteAppearances}次替补 · {minutesPlayed}分钟
            </p>
          </section>

          {/* Position context is the primary interpretation of the raw totals. */}
          <PositionPerformanceCard player={player} stats={stats} world={world} />

          {/* Efficiency & current-club contribution */}
          <section className="space-y-2" aria-labelledby="player-efficiency-heading">
            <div className="flex items-center justify-between gap-3">
              <h3 id="player-efficiency-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">效率与球队贡献</h3>
              <span className="text-xs text-slate-500">赛季总计 / 当前俱乐部</span>
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-700/60 border-y border-slate-700/60 py-3 text-center">
              <div>
                <div className="text-lg font-bold text-slate-100">{goalsPerApp}</div>
                <div className="text-xs text-slate-500">场均进球</div>
              </div>
              <div>
                <div className="text-lg font-bold text-slate-100">{assistsPerApp}</div>
                <div className="text-xs text-slate-500">场均助攻</div>
              </div>
              <div>
                <div className={`text-lg font-bold ${contribution >= 30 ? 'text-amber-400' : 'text-slate-100'}`}>{contribution}%</div>
                <div className="text-xs text-slate-500">本队进球占比</div>
              </div>
            </div>
          </section>
        </>
      )}

      {currentSeasonClubSplits.length > 1 && (
        <CurrentSeasonClubSplitSection rows={currentSeasonClubSplits} />
      )}

      {/* Key Match Metrics */}
      {(keyMetrics.finalGoals > 0 || keyMetrics.lateGoals > 0 || keyMetrics.hatTricks > 0) && (
        <div className="bg-gradient-to-r from-amber-900/15 to-slate-800 rounded-lg border border-amber-700/30 p-3">
          <h3 className="text-xs font-semibold text-amber-400 uppercase tracking-wider mb-2">关键先生</h3>
          <div className="grid grid-cols-3 gap-2">
            <div className="text-center">
              <div className="flex justify-center text-amber-300"><Icon name="target" size={24} accent="#f59e0b" /></div>
              <div className="text-base font-bold text-amber-300">{keyMetrics.finalGoals}</div>
              <div className="text-[10px] text-slate-500">决赛进球</div>
            </div>
            <div className="text-center">
              <div className="flex justify-center text-amber-300"><Icon name="bolt" size={24} accent="#fbbf24" /></div>
              <div className="text-base font-bold text-amber-300">{keyMetrics.lateGoals}</div>
              <div className="text-[10px] text-slate-500">绝杀进球</div>
            </div>
            <div className="text-center">
              <div className="flex justify-center text-amber-300"><Icon name="tophat" size={24} accent="#fbbf24" /></div>
              <div className="text-base font-bold text-amber-300">{keyMetrics.hatTricks}</div>
              <div className="text-[10px] text-slate-500">帽子戏法</div>
            </div>
          </div>
        </div>
      )}

      {/* Attributes */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">球员属性</h3>
        <div className="space-y-2">
          <AttrBar label="综合能力" value={player.rating} max={99} />
          <AttrBar
            label={goalScoringNow < goalScoringPeak - 1 ? `进球倾向（巅峰 ${goalScoringPeak}）` : '进球倾向'}
            value={goalScoringNow}
            max={100}
            color="bg-amber-500"
          />
        </div>
      </div>

      {starContext.recentForm && starContext.recentForm.summaries.length > 0 && (
        <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">近期比赛影响</h3>
            <span className="text-[11px] text-slate-500">最近 {starContext.recentForm.appearances} 场</span>
          </div>
          <div className="space-y-1.5">
            {starContext.recentForm.summaries.map((summary, index) => (
              <div key={`${summary}-${index}`} className="flex min-h-8 items-center gap-2 border-t border-slate-700/35 text-xs first:border-t-0">
                <span className="inline-flex text-amber-300"><Icon name="sparkle" size={12} /></span>
                <span className="min-w-0 flex-1 truncate text-slate-300" title={summary}>{summary}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Red cards */}
      {(stats?.redCards ?? 0) > 0 && (
        <div className="bg-red-900/15 rounded-lg border border-red-800/30 p-3 text-center">
          <span className="text-sm text-red-400 font-semibold">红牌: {stats!.redCards}</span>
        </div>
      )}

      {/* Awards (career) */}
      <AwardsSection world={world} playerUuid={uuid!} />

      {/* Club trophies won while on the roster */}
      <ClubHonorsSection world={world} playerUuid={uuid!} />

      {/* Per-season career history table (v19) */}
      <CareerHistorySection world={world} playerUuid={uuid!} />

      {/* Positional rivals — same league, same position, top N by rating */}
      <RivalsSection world={world} playerUuid={uuid!} />

      {/* Transfer history (career) */}
      <TransferHistorySection world={world} playerUuid={uuid!} />

      {/* Phase G — Injury record */}
      <InjurySection player={player} currentWindowIdx={world.totalElapsedWindows ?? 0} />
    </div>
  );
}

function CurrentSeasonClubSplitSection({ rows }: { rows: PlayerStatRow[] }) {
  return (
    <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider inline-flex items-center gap-1">
          <Icon name="chart" size={13} /> 本赛季球队拆分
        </h3>
        <span className="text-[10px] text-slate-500">效力期间贡献</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500 border-b border-slate-700/40">
              <th className="text-left py-1">球队</th>
              <th className="text-right py-1">出场</th>
              <th className="text-right py-1">首/替</th>
              <th className="text-right py-1">分钟</th>
              <th className="text-right py-1">进球</th>
              <th className="text-right py-1">助攻</th>
              <th className="text-right py-1">防守</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.teamId} className="border-b border-slate-700/20 hover:bg-slate-700/20">
                <td className="py-1 pr-2">
                  <Link to={`/team/${row.teamId}`} className="inline-flex items-center gap-1.5 text-slate-300 hover:text-blue-300 max-w-[160px]">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: row.identity.teamColor ?? '#64748b' }}
                    />
                    <span className="truncate" title={row.identity.teamName}>{row.identity.teamName}</span>
                  </Link>
                </td>
                <td className="py-1 text-right text-slate-300 tabular-nums">{row.appearances}</td>
                <td className="py-1 text-right text-slate-400 tabular-nums">{row.starts ?? 0}/{row.substituteAppearances ?? 0}</td>
                <td className="py-1 text-right text-slate-400 tabular-nums">{row.minutesPlayed ?? 0}</td>
                <td className="py-1 text-right text-amber-300 tabular-nums">{row.goals}</td>
                <td className="py-1 text-right text-blue-300 tabular-nums">{row.assists}</td>
                <td className="py-1 text-right text-slate-400 tabular-nums" title="当前赛季全赛事，按效力球队分段统计">
                  {row.identity.position === 'GK'
                    ? `${row.routineSaves ?? 0}扑救/${row.saves}关键`
                    : row.identity.position === 'DF'
                    ? `${row.interceptions ?? 0}拦截/${row.clearances ?? 0}解围`
                    : row.identity.position === 'MF'
                    ? `${Math.max(0, row.bigChances - row.goals)}额外机会/${Math.max(0, row.keyPasses - row.assists)}额外创造 · ${row.interceptions ?? 0}拦截/${row.clearances ?? 0}解围`
                    : `${Math.max(0, row.bigChances - row.goals)}额外机会/${Math.max(0, row.keyPasses - row.assists)}额外创造`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const AWARD_META: Record<string, { label: string; icon: IconName; accent: string; color: string }> = {
  mvp:           { label: '金球奖',  icon: 'trophy',     accent: '#fbbf24', color: 'bg-amber-900/40 text-amber-300 border-amber-700/40' },
  golden_boot:   { label: '金靴奖',  icon: 'boot',       accent: '#fb923c', color: 'bg-orange-900/40 text-orange-300 border-orange-700/40' },
  best_forward:  { label: '最佳前锋', icon: 'target',     accent: '#f87171', color: 'bg-red-900/40 text-red-300 border-red-700/40' },
  best_midfielder:{ label: '最佳中场', icon: 'bolt',      accent: '#4ade80', color: 'bg-green-900/40 text-green-300 border-green-700/40' },
  best_defender: { label: '最佳后卫', icon: 'shield',     accent: '#3b82f6', color: 'bg-blue-900/40 text-blue-300 border-blue-700/40' },
  best_goalkeeper:{ label: '最佳门将', icon: 'gloves',     accent: '#22d3ee', color: 'bg-cyan-900/40 text-cyan-300 border-cyan-700/40' },
  young_player:  { label: '最佳新星', icon: 'sparkle',    accent: '#34d399', color: 'bg-emerald-900/40 text-emerald-300 border-emerald-700/40' },
};

/** Career awards collected by this player (uuid). */
function AwardsSection({ world, playerUuid }: { world: ReturnType<typeof useGameStore.getState>['world']; playerUuid: string }) {
  if (!world) return null;
  const awards = playerCareerAwards(world, playerUuid);
  if (awards.length === 0) return null;
  // Newest first
  const sorted = [...awards].sort((a, b) => b.season - a.season);
  return (
    <div id="player-awards" className="scroll-mt-4 bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3 inline-flex items-center gap-1">
        <Icon name="medal" size={14} accent="#fbbf24" /> 个人荣誉 ({awards.length})
      </h3>
      <div className="space-y-1.5">
        {sorted.map((a, i) => {
          const meta = AWARD_META[a.type] ?? { label: a.type, icon: 'medal' as IconName, accent: '#fbbf24', color: 'bg-slate-700/60 text-slate-300 border-slate-600/40' };
          return (
            <div key={`${a.season}:${a.type}`} id={i === sorted.findIndex(item => item.season === a.season) ? `awards-S${a.season}` : undefined} className="scroll-mt-4 flex items-center gap-2 text-xs">
              <span className="text-slate-500 w-10 shrink-0">S{a.season}</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.color} font-semibold inline-flex items-center gap-1`}>
                <Icon name={meta.icon} size={11} accent={meta.accent} /> {meta.label}
              </span>
              <span className="text-slate-400 flex-1 truncate" title={a.statLabel}>{a.statLabel}</span>
              <span className="text-[10px] text-slate-500 truncate max-w-[100px]" title={`于 ${a.teamName}`}>于 {a.teamName}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 随队拿到的俱乐部奖杯，按俱乐部分组；与个人奖项分开陈列。 */
function ClubHonorsSection({ world, playerUuid }: { world: ReturnType<typeof useGameStore.getState>['world']; playerUuid: string }) {
  const stints = useMemo(
    () => (world ? playerClubStints(world, playerUuid).filter(stint => stint.trophies.length > 0) : []),
    [world, playerUuid],
  );
  if (stints.length === 0) return null;
  const total = stints.reduce((sum, stint) => sum + stint.trophies.length, 0);
  return (
    <div id="club-honors" className="scroll-mt-4 bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
          <Icon name="trophy" size={14} accent="#fbbf24" /> 随队荣誉 ({total})
        </h3>
        <InfoHint label="随队荣誉的数据说明">
          这里只列随球队拿到的俱乐部奖杯，个人奖项在上方。
          <br />
          判定方式：把球员的逐季效力记录与球队奖杯柜按赛季对上。
          <br />
          逐季数据只保留最近 {CLUB_HONOR_LIMITS.playerHistorySeasons} 季，更早的赛季只剩退役档案里的赛季号。
          <br />
          零出场的赛季不写入逐季数据，那种赛季的奖杯只能靠退役档案补上，仍在踢的球员可能整季缺记。
          <br />
          转会记录只保留最近 {CLUB_HONOR_LIMITS.transferSeasons} 季，更早的「赛季末才加盟」排除不掉，那些奖杯画成虚线。
        </InfoHint>
      </div>
      <div className="space-y-2.5">
        {stints.map(stint => (
          <div key={stint.teamId}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <Link to={`/team/${stint.teamId}`} className="text-xs font-medium text-slate-200 hover:text-blue-300">
                {stint.teamName}
              </Link>
              <span className="text-[11px] text-slate-500">效力 {stint.seasons.length} 季</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {stint.trophies.map(trophy => (
                <ClubTrophyChip
                  key={`${trophy.type}:${trophy.seasonNumber}`}
                  trophy={trophy}
                  unverified={stint.unverifiedSeasons.includes(trophy.seasonNumber)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PositionPerformanceCard({
  player,
  stats,
  world,
}: {
  player: Player;
  stats: PlayerSeasonStats | undefined;
  world: NonNullable<ReturnType<typeof useGameStore.getState>['world']>;
}) {
  const row = getCurrentPlayerStatRow(world, player.uuid);
  const result = row ? getPlayerRowPerformance(world, row) : null;
  if (!result?.eligible) return null;
  const metrics = result.metrics;
  const confidence = result.confidenceLabel === 'high' ? '高可信'
    : result.confidenceLabel === 'medium' ? '中可信'
    : '低可信';
  const leagueLabel = result.leagueStrength >= 99 ? '顶级联赛'
    : result.leagueStrength >= 94 ? '甲级联赛'
    : '乙级联赛';
  const detail = player.position === 'FW'
    ? `进球 ${metrics.goalsPer90.toFixed(2)}/90 · 助攻 ${metrics.assistsPer90.toFixed(2)}/90 · 额外关键机会 ${metrics.extraBigChancesPer90.toFixed(2)}/90`
    : player.position === 'MF'
      ? `进球 ${metrics.goalsPer90.toFixed(2)}/90 · 助攻 ${metrics.assistsPer90.toFixed(2)}/90 · 额外创造 ${metrics.extraKeyPassesPer90.toFixed(2)}/90 · 拦截 ${metrics.interceptionsPer90.toFixed(2)}/90 · 解围 ${metrics.clearancesPer90.toFixed(2)}/90`
      : player.position === 'GK'
        ? `普通扑救 ${stats?.routineSaves ?? 0} · 关键扑救 ${stats?.saves ?? 0} · 扑救率 ${(metrics.savePercentage * 100).toFixed(1)}% · 失球 ${metrics.goalsConcededPer90.toFixed(2)}/90`
        : `拦截 ${metrics.interceptionsPer90.toFixed(2)}/90 · 解围 ${metrics.clearancesPer90.toFixed(2)}/90 · 门线封堵 ${stats?.keyBlocks ?? 0} · 在场失球 ${metrics.goalsConcededPer90.toFixed(2)}/90`;
  const barColor = result.score >= 70 ? 'bg-emerald-500'
    : result.score >= 50 ? 'bg-amber-500'
    : result.score >= 30 ? 'bg-orange-500'
    : 'bg-red-500';
  const gradeColor = result.score >= 70 ? 'text-emerald-300'
    : result.score >= 50 ? 'text-amber-300'
    : result.score >= 30 ? 'text-orange-300'
    : 'text-red-300';
  return (
    <div className="bg-gradient-to-br from-slate-800 to-slate-800/70 rounded-lg border border-slate-700/60 p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider inline-flex items-center gap-1">
          <Icon name="chart" size={13} /> 赛季综合评分
        </h3>
        <span className={`text-2xl font-black ${gradeColor}`}>{result.seasonScore.toFixed(1)} <span className="text-sm">{result.grade}</span></span>
      </div>
      <div className="grid grid-cols-3 gap-2 mb-2 text-center">
        <div className="rounded bg-slate-900/40 px-2 py-1.5"><div className="text-[10px] text-slate-500">位置表现</div><div className="font-bold text-slate-200">{result.positionQuality.toFixed(1)}</div></div>
        <div className="rounded bg-slate-900/40 px-2 py-1.5"><div className="text-[10px] text-slate-500">出勤可靠性</div><div className="font-bold text-slate-200">{result.availabilityScore.toFixed(0)}</div></div>
        <div className="rounded bg-slate-900/40 px-2 py-1.5"><div className="text-[10px] text-slate-500">赛事强度</div><div className="font-bold text-slate-200">{leagueLabel}</div></div>
      </div>
      <div className="text-[11px] text-slate-400 mb-1">出场 {metrics.appearances}/{metrics.teamMatchesAllCompetitions} · 首发 {metrics.starts} · {metrics.minutes} 分钟 · {confidence}</div>
      {metrics.injuryAbsenceMatches > 0 && <div className="text-[10px] text-amber-400 mb-1">其中因伤缺席 {metrics.injuryAbsenceMatches} 场</div>}
      <div className="text-[10px] text-slate-400 mb-2">{posLabel[player.position]} · {detail}</div>
      <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full ${barColor} transition-all`}
          style={{ width: `${Math.min(100, result.score)}%` }}
        />
      </div>
      <div className="flex justify-between text-[10px] text-slate-500 mt-1">
        <span>{result.score.toFixed(1)}/100</span>
        <span>可信度 {Math.round(result.confidence * 100)}%</span>
      </div>
    </div>
  );
}

/** Per-season career history table (v19). */
function CareerHistorySection({ world, playerUuid }: { world: ReturnType<typeof useGameStore.getState>['world']; playerUuid: string }) {
  if (!world) return null;
  const history = (world.playerStatsHistory ?? {})[playerUuid] ?? [];
  const careerScore = playerCareerScore(world, playerUuid);
  if (history.length === 0 && careerScore.value === null) return null;
  const sorted = [...history].sort((a, b) => b.season - a.season);
  const scored = sorted.filter(entry => entry.seasonScore !== undefined);
  const recentThree = scored.slice(0, 3);
  const recentAverage = recentThree.length > 0
    ? recentThree.reduce((sum, entry) => sum + (entry.seasonScore ?? 0), 0) / recentThree.length
    : null;
  return (
    <div id="career-seasons" className="scroll-mt-4 bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider inline-flex items-center gap-1">
          <Icon name="trend-up" size={13} /> {history.length ? `生涯赛季数据 (${history.length})` : '生涯评分摘要'}
        </h3>
        {careerScore.value !== null && (
          <span className="text-[10px] text-slate-500" title="按已记录赛季的实际分钟加权；退役汇总不随明细清理变化。完整性无法确认时仅代表现存记录。">{recentAverage !== null ? `最近记录 ${recentAverage.toFixed(1)} · ` : ''}{careerScore.label} {careerScore.value.toFixed(1)}</span>
        )}
      </div>
      {history.length === 0 && <p className="mb-2 text-xs text-slate-500">逐季明细已归档，保留已保存的评分汇总。</p>}
      {history.length > 0 && <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500 border-b border-slate-700/40">
              <th className="text-left py-1">赛季</th>
              <th className="text-left py-1">球队</th>
              <th className="text-right py-1">联赛</th>
              <th className="text-right py-1">出场(首/替)</th>
              <th className="text-right py-1">分钟</th>
              <th className="text-right py-1">赛季评分</th>
              <th className="text-right py-1">进球</th>
              <th className="text-right py-1">助攻</th>
              <th className="text-right py-1">黄</th>
              <th className="text-right py-1">进/失</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((h) => {
              const teamName = h.teamShortName ?? world.teamBases[h.teamId]?.shortName ?? h.teamName ?? h.teamId;
              const gcRate = h.teamMatches > 0 ? (h.teamGoalsConceded / h.teamMatches).toFixed(2) : '—';
              const rank = h.teamLeagueLevel && h.teamLeaguePosition
                ? `${h.teamLeagueLevel}级#${h.teamLeaguePosition}`
                : '—';
              const teamLine = h.teamGoalsFor !== undefined && h.teamGoalsAgainst !== undefined
                ? `${h.teamGoalsFor}/${h.teamGoalsAgainst} · ${gcRate}`
                : gcRate;
              return (
                <tr key={h.season + '-' + h.teamId} className="border-b border-slate-700/20 hover:bg-slate-700/20">
                  <td className="py-1 text-slate-400">S{h.season}</td>
                  <td className="py-1 text-slate-300 truncate max-w-[80px]" title={teamName}>{teamName}</td>
                  <td className="py-1 text-right text-slate-400 tabular-nums">{rank}</td>
                  <td
                    className="py-1 text-right text-slate-300 tabular-nums"
                    title={h.starts === undefined ? '该赛季未记录首发明细' : undefined}
                  >
                    {h.appearances}({h.starts ?? '—'}/{h.substituteAppearances ?? '—'})
                  </td>
                  <td
                    className="py-1 text-right text-slate-400 tabular-nums"
                    title={h.minutesPlayed === undefined ? '该赛季未记录分钟明细' : undefined}
                  >
                    {h.minutesPlayed ?? '—'}
                  </td>
                  <td className="py-1 text-right text-amber-300 font-semibold tabular-nums" title={h.seasonScore === undefined ? '旧赛季缺少完整评分字段，不补造历史评分' : `位置表现 ${h.positionQuality?.toFixed(1)} · 出勤 ${h.availabilityScore?.toFixed(1)}`}>
                    {h.seasonScore?.toFixed(1) ?? '旧口径'}
                  </td>
                  <td className="py-1 text-right text-amber-300 tabular-nums">{h.goals}</td>
                  <td className="py-1 text-right text-blue-300 tabular-nums">{h.assists}</td>
                  <td className="py-1 text-right text-slate-500 tabular-nums">{h.yellowCards}</td>
                  <td className="py-1 text-right text-slate-400 tabular-nums">{teamLine}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>}
    </div>
  );
}

/** Positional rivals — same league, same position, top peers by rating. */
function RivalsSection({ world, playerUuid }: { world: ReturnType<typeof useGameStore.getState>['world']; playerUuid: string }) {
  if (!world) return null;
  const rivals = computePlayerRivals(world, playerUuid, 3);
  if (rivals.length === 0) return null;
  return (
    <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider inline-flex items-center gap-1">
          <Icon name="target" size={13} /> 位置之争
        </h3>
        <span className="text-[10px] text-slate-500">同位置同级别强敌</span>
      </div>
      <div className="space-y-1.5">
        {rivals.map((r) => (
          <Link
            key={r.playerUuid}
            to={`/player/${r.playerUuid}`}
            className="flex items-center gap-2 text-xs p-1.5 rounded hover:bg-slate-700/40 transition-colors"
          >
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: r.teamColor }} />
            <span className="text-slate-200 font-medium truncate" title={r.playerName}>{r.playerName}</span>
            <span className="text-[10px] text-slate-500 truncate max-w-[100px]" title={`@ ${r.teamName}`}>@ {r.teamName}</span>
            {r.isDerbyRival && (
              <span className="text-[10px] px-1 py-0.5 rounded bg-red-900/40 text-red-300 border border-red-700/40 font-semibold">
                德比
              </span>
            )}
            {r.awardCount > 0 && (
              <span className="text-[10px] px-1 py-0.5 rounded bg-amber-900/40 text-amber-300 border border-amber-700/40 inline-flex items-center gap-0.5">
                <Icon name="medal" size={10} accent="#fbbf24" />×{r.awardCount}
              </span>
            )}
            <span className="text-slate-300 font-bold tabular-nums ml-auto">{r.playerRating}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Career transfer chain for this player (uuid). */
function TransferHistorySection({ world, playerUuid }: { world: ReturnType<typeof useGameStore.getState>['world']; playerUuid: string }) {  if (!world) return null;
  const transfers = (world.transferHistory ?? []).filter(t => t.playerId === playerUuid);
  if (transfers.length === 0) return null;
  // Oldest first (career progression)
  const sorted = [...transfers].sort((a, b) => a.season - b.season || a.windowIndex - b.windowIndex);
  return (
    <div id="player-transfers" className="scroll-mt-4 bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3 inline-flex items-center gap-1">
        <Icon name="refresh" size={13} /> 转会履历 ({transfers.length})
      </h3>
      <div className="space-y-1.5">
        {sorted.map((t, i) => {
          const typeChip =
            t.type === 'transfer'   ? { text: '转会',     cls: 'bg-blue-900/40 text-blue-300 border-blue-700/40' } :
            t.type === 'free_agent' ? { text: '自由身',   cls: 'bg-emerald-900/40 text-emerald-300 border-emerald-700/40' } :
            t.type === 'loan'       ? { text: '租借',     cls: 'bg-purple-900/40 text-purple-300 border-purple-700/40' } :
                                      { text: '自由转会', cls: 'bg-slate-700/60 text-slate-300 border-slate-600/40' };
          return (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 w-10 shrink-0">S{t.season}</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${typeChip.cls}`}>
                {typeChip.text}
              </span>
              <TransferTeamLink
                teamId={t.fromTeamId}
                teamName={t.fromTeamName}
                className="max-w-[100px] truncate text-slate-300 hover:text-blue-300"
              />
              <span className="text-slate-500">→</span>
              <TransferTeamLink
                teamId={t.toTeamId}
                teamName={t.toTeamName}
                className="max-w-[100px] truncate text-slate-300 hover:text-blue-300"
              />
              {t.fee && (
                <span className="text-[10px] text-emerald-400 font-semibold ml-auto">€{t.fee}M</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Injury history section ─────────────────────────────────

const severityLabel: Record<string, string> = {
  minor: '轻伤', moderate: '中等', major: '重伤', long_term: '长期',
};
const severityColor: Record<string, string> = {
  minor: 'text-slate-400 bg-slate-700/40',
  moderate: 'text-amber-400 bg-amber-900/40',
  major: 'text-orange-400 bg-orange-900/40',
  long_term: 'text-red-400 bg-red-900/40',
};

/**
 * Phase G — career injury log. Renders most-recent-first. Hidden when the
 * player has no injuryHistory entries.
 *
 * The header carries a live badge for "currently injured / suspended" so the
 * user can tell at a glance whether the player is available for the next
 * match (the squad-roster red dot tells the same story from the team view).
 */
function InjurySection({
  player,
  currentWindowIdx,
}: {
  player: Player;
  currentWindowIdx: number;
}) {
  const history = player.injuryHistory ?? [];
  const isInjured = (player.injuredUntilWindow ?? 0) > currentWindowIdx;
  const isSuspended = (player.suspendedUntilWindow ?? 0) > currentWindowIdx;
  if (history.length === 0 && !isInjured && !isSuspended) return null;
  const sorted = [...history].sort((a, b) => b.startWindow - a.startWindow);
  return (
    <div id="injury-history" className="scroll-mt-4 bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-4">
      <div className="flex items-center justify-between mb-3 flex-wrap gap-1">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider inline-flex items-center gap-1"><Icon name="bandage" size={13} accent="#fca5a5" /> 伤病记录</h3>
        <div className="flex gap-1.5">
          {isInjured && (
            <span className="text-[10px] px-2 py-0.5 rounded bg-red-900/40 text-red-400 border border-red-700/40">
              当前伤停 (剩{Math.max(0, (player.injuredUntilWindow ?? 0) - currentWindowIdx)}场)
            </span>
          )}
          {isSuspended && (
            <span className="text-[10px] px-2 py-0.5 rounded bg-yellow-900/40 text-yellow-400 border border-yellow-700/40">
              当前停赛 (剩{Math.max(0, (player.suspendedUntilWindow ?? 0) - currentWindowIdx)}场)
            </span>
          )}
        </div>
      </div>
      {sorted.length === 0 ? (
        <p className="text-[11px] text-slate-500">暂无历史伤病记录</p>
      ) : (
        <div className="space-y-1.5">
          {sorted.map((inj, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 w-14 shrink-0">S{inj.startSeason} W{inj.startWindow}</span>
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${severityColor[inj.type] ?? ''}`}>
                {severityLabel[inj.type] ?? inj.type}
              </span>
              <span className="text-slate-300 flex-1 truncate" title={inj.reason}>{inj.reason}</span>
              <span className="text-[10px] text-slate-500 shrink-0">{inj.durationMatches}场</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatBox({ label, value, color, tooltip }: { label: string; value: number; color?: string; tooltip?: string }) {
  return (
    <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700/60 p-3 text-center" title={tooltip}>
      <div className={`text-2xl font-bold ${color ?? 'text-slate-100'}`}>{value}</div>
      <div className="text-[10px] text-slate-500 mt-0.5">{label}</div>
    </div>
  );
}

function AttrBar({ label, value, max, color }: { label: string; value: number; max: number; color?: string }) {
  const pct = (value / max) * 100;
  return (
    <div>
      <div className="flex justify-between text-xs mb-0.5">
        <span className="text-slate-400">{label}</span>
        <span className="text-slate-200 font-semibold">{value}</span>
      </div>
      <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color ?? 'bg-blue-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * Fallback view rendered when a uuid resolves to no active squad slot but
 * does appear in `world.retirementHistory`. Old bookmarks / award links to
 * a player who has since hung up their boots stay non-broken — they land
 * here with an "已退役" badge and a pointer at the hall-of-fame page where
 * the full archive lives.
 *
 * Career stats come from finished-season history plus the preserved current
 * stats row, so retired players are not reduced to their final-season totals.
 */
function FreeAgentView({
  player,
  world,
}: {
  player: Player;
  world: GameWorld;
}) {
  const releasedFromId = player.releasedFromTeamId;
  const releasedFrom = releasedFromId ? world.teamBases[releasedFromId] : undefined;
  return (
    <div className="max-w-2xl space-y-5">
      <div className="bg-gradient-to-br from-slate-800 to-slate-800/60 rounded-lg border border-slate-700/60 p-5">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="text-[10px] px-2 py-0.5 rounded bg-slate-700/60 text-slate-400 font-medium inline-flex items-center gap-1">
            <Icon name="building" size={11} /> 自由球员
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-400">
            {posLabel[player.position] ?? player.position}
          </span>
        </div>
        <h2 className="text-xl font-bold text-slate-100">{player.name ?? `${player.number}号球员`}</h2>
        <div className="mt-1.5 flex items-center gap-2 flex-wrap text-xs text-slate-400">
          {releasedFrom ? (
            <>
              <span>前</span>
              <Link
                to={`/team/${releasedFromId}`}
                className="flex items-center gap-1 text-blue-400 hover:text-blue-300"
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: releasedFrom.color }} />
                {releasedFrom.name}
              </Link>
            </>
          ) : (
            <span>自由市场</span>
          )}
          <span className="text-slate-500">
            {player.age}岁 · 能力 {player.rating}
            {player.marketValue > 0 ? ` · 市值 ${formatMarketValue(player.marketValue)}` : ''}
          </span>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          该球员目前不在任何球队阵容中，等待转会窗口签约；签约后本页面会显示其所在球队与本季数据。
        </p>
      </div>

      <TransferHistorySection world={world} playerUuid={player.uuid} />

      <p className="text-[11px] text-slate-500 text-center">
        自由球员名单与签约记录可在
        <Link to="/transfers" className="text-blue-400 hover:text-blue-300 mx-1">转会窗口</Link>
        查看。
      </p>
    </div>
  );
}

function RetiredPlayerView({
  retired,
  world,
  stats,
}: {
  retired: PlayerRetirement;
  world: ReturnType<typeof useGameStore.getState>['world'];
  stats: PlayerSeasonStats | undefined;
}) {
  const favoritePlayerIds = useGameStore((state) => state.favoritePlayerIds);
  const toggleFavoritePlayer = useGameStore((state) => state.toggleFavoritePlayer);
  const isFollowed = favoritePlayerIds.includes(retired.uuid);
  const followLimitReached = !isFollowed && favoritePlayerIds.length >= FAVORITE_PLAYER_LIMIT;
  const team = world?.teamBases[retired.teamId];
  const careerTotals = world ? computePlayerCareerTotals(world, retired.uuid) : null;
  const careerGoals = Math.max(retired.careerGoals ?? 0, careerTotals?.goals ?? stats?.goals ?? 0);
  const awardCount = world ? playerCareerAwards(world, retired.uuid).length : 0;
  const narrativeThread = world ? buildPlayerNarrativeThread(world, retired.uuid) : null;
  return (
    <div className="max-w-2xl space-y-5">
      <div className="bg-gradient-to-br from-slate-800 to-slate-800/60 rounded-lg border border-slate-700/60 p-5">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="text-[10px] px-2 py-0.5 rounded bg-amber-900/40 text-amber-300 border border-amber-700/40 font-medium inline-flex items-center gap-1">
            <Icon name="building" size={11} /> 已退役
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-400">
            {posLabel[retired.position] ?? retired.position}
          </span>
          <span className="ml-auto flex items-center gap-2">
            <Link
              to="/legends"
              className="text-[10px] text-blue-400 hover:text-blue-300"
            >
              查看名人堂条目 →
            </Link>
            <button
              type="button"
              data-ui-feedback={isFollowed ? 'toggle_off' : 'toggle_on'}
              onClick={() => toggleFavoritePlayer(retired.uuid)}
              disabled={followLimitReached}
              aria-label={isFollowed ? `取消关注 ${retired.name}` : `关注 ${retired.name}`}
              title={followLimitReached ? `最多关注 ${FAVORITE_PLAYER_LIMIT} 名球员` : isFollowed ? '取消关注' : '关注球员'}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-md border ${isFollowed ? 'border-amber-500/50 bg-amber-500/12 text-amber-300' : 'border-slate-700 text-slate-500'} disabled:cursor-not-allowed disabled:opacity-35`}
            >
              <Icon name="star" size={17} />
            </button>
          </span>
        </div>
        <h2 className="text-xl font-bold text-slate-100">{retired.name}</h2>
        <div className="mt-1.5 flex items-center gap-2 flex-wrap text-xs text-slate-400">
          <span>前</span>
          {team ? (
            <Link
              to={`/team/${retired.teamId}`}
              className="flex items-center gap-1 text-blue-400 hover:text-blue-300"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: team.color }} />
              {team.name}
            </Link>
          ) : (
            <span>{retired.teamName}</span>
          )}
          <span className="text-slate-500">退役 S{retired.seasonRetired} · {retired.age}岁 · 巅峰 {retired.peakRating}</span>
        </div>
      </div>

      <NarrativeThread thread={narrativeThread} />

      <div id="retirement-record" className="scroll-mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatBox label="生涯出场" value={careerTotals?.appearances ?? stats?.appearances ?? 0} />
        <StatBox label="生涯首发" value={careerTotals?.starts ?? stats?.starts ?? 0} />
        <StatBox label="生涯替补" value={careerTotals?.substituteAppearances ?? stats?.substituteAppearances ?? 0} />
        <StatBox label="生涯分钟" value={careerTotals?.minutesPlayed ?? stats?.minutesPlayed ?? 0} />
        <StatBox label="生涯进球" value={careerGoals} color="text-amber-400" />
        <StatBox label="生涯助攻" value={careerTotals?.assists ?? stats?.assists ?? 0} color="text-blue-300" />
        <StatBox label="个人奖项记录" value={awardCount} color={awardCount > 0 ? 'text-emerald-300' : undefined} />
      </div>
      {retired.careerSummary && (
        <section className="border-y border-slate-700/60 py-3 text-xs text-slate-400">
          <h3 className="mb-2 font-semibold text-slate-200">已记录效力经历</h3>
          {retired.careerSummary.teams.map(item => (
            <p key={item.teamId} className="py-1">
              <Link to={`/team/${item.teamId}`} className="text-blue-300">{item.teamName}</Link>
              {' · '}{item.seasons.map(season => `S${season}`).join('、')}
            </p>
          ))}
          <p className="mt-2 text-[11px]">保留摘要与获奖依据；未列出的早期记录可能已归档，不代表没有经历。详细回放不在此保留。</p>
        </section>
      )}

      {/* Awards + transfer history for retired players too */}
      <AwardsSection world={world} playerUuid={retired.uuid} />
      <ClubHonorsSection world={world} playerUuid={retired.uuid} />
      <CareerHistorySection world={world} playerUuid={retired.uuid} />
      <TransferHistorySection world={world} playerUuid={retired.uuid} />

      <p className="text-[11px] text-slate-500 text-center">
        本页面保留可查证的退役摘要。其他退役人物可查看
        <Link to="/legends" className="text-blue-400 hover:text-blue-300 mx-1">传奇名人堂</Link>。
      </p>
    </div>
  );
}

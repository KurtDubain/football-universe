import type { CalendarWindow, WindowType } from '../types/season';
import type { StandingEntry } from '../types/league';
import type { TeamTier } from '../types/team';

/** A closed story describes its recorded window, not the reader's current standings. */
export function archivedStoryConclusion(text: string | undefined): string {
  return (text ?? '').replace(/当前排名/g, '故事结束时排名');
}

export interface SeasonWindowDisplay {
  completedWindows: number;
  totalWindows: number;
  currentWindowNumber: number | null;
}

export function getSeasonWindowDisplay(
  calendar: readonly CalendarWindow[],
  currentWindowIndex: number,
): SeasonWindowDisplay {
  const totalWindows = calendar.length;
  const completedWindows = calendar.filter(window => window.completed).length;
  const currentWindow = calendar[currentWindowIndex];
  return {
    completedWindows,
    totalWindows,
    currentWindowNumber: currentWindow
      ? Math.min(Math.max(1, currentWindowIndex + 1), totalWindows)
      : null,
  };
}

export function getStandingRank(
  standings: readonly StandingEntry[],
  teamId: string,
): number | null {
  const index = standings.findIndex(entry => entry.teamId === teamId);
  const row = index >= 0 ? standings[index] : null;
  if (!row || row.played === 0) return null;
  return index + 1;
}

export function getStandingPositionLabel(
  standings: readonly StandingEntry[],
  teamId: string,
): string {
  const rank = getStandingRank(standings, teamId);
  return rank === null ? '排名未形成' : `#${rank}`;
}

export function getTeamName(id: string, teamBases: Record<string, { name: string }>): string {
  return teamBases[id]?.name ?? id;
}

export function getTeamShortName(id: string, teamBases: Record<string, { shortName?: string }>): string {
  return teamBases[id]?.shortName ?? id;
}

export function getCoachName(id: string, coachBases: Record<string, { name: string }>): string {
  return coachBases[id]?.name ?? id;
}

export function formatChineseList(items: readonly string[], conjunction = '和'): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]}${conjunction}${items[1]}`;
  return `${items.slice(0, -1).join('、')}${conjunction}${items.at(-1)}`;
}

export function cnRoundLabel(name: string): string {
  const map: Record<string, string> = {
    R32: '32强',
    R16: '16强',
    QF: '八强',
    SF: '四强',
    Final: '决赛',
    'Round of 16': '16强',
    'Quarter-final': '八强',
    'Semi-final': '四强',
  };
  if (map[name]) return map[name];
  const numberedRound = /^Round\s+(\d+)$/i.exec(name.trim());
  if (numberedRound) return `第${numberedRound[1]}轮`;
  const hyphenToken = name.split('-')[0];
  if (map[hyphenToken]) return map[hyphenToken];
  const token = Object.keys(map).find(key => name.startsWith(`${key} `));
  return token ? `${map[token]}${name.slice(token.length)}` : name;
}

/**
 * Minimal shape both `MatchResult` and the archived `MatchHistoryEntry` already
 * satisfy, so every scoreline in the app reads from one formatter.
 */
export interface ScorelineSource {
  /** Goals after 90 minutes — the only score a league result is decided on. */
  homeGoals: number;
  awayGoals: number;
  /** Extra-time goals, deliberately kept apart from the 90-minute score. */
  etHomeGoals?: number;
  etAwayGoals?: number;
  /** Live results flag extra time; archived rows only carry `et`. */
  extraTime?: boolean;
  et?: boolean;
  penalties?: boolean;
  penaltyHome?: number;
  penaltyAway?: number;
  /** Archived rows store the shootout score pre-formatted, e.g. `4-3`. */
  pen?: string;
}

export interface ScorelineDisplay {
  /** Regular-time score, always separated by `:`. */
  score: string;
  /** Extra-time / shootout annotation; empty when the tie ended in 90 minutes. */
  detail: string;
}

/**
 * Render a scoreline without folding extra time into it.
 *
 * Adding ET goals to the score made one match read 2-1 on one page and 1-1 on
 * another, so the 90-minute score stays the headline and extra time / shootouts
 * are annotated separately — the same split MatchDetailModal already shows.
 */
export function formatScoreline(result: ScorelineSource, separator = ':'): ScorelineDisplay {
  const score = `${result.homeGoals}${separator}${result.awayGoals}`;
  const wentToExtraTime = result.extraTime === true || result.et === true;
  const hasEtGoals = result.etHomeGoals !== undefined || result.etAwayGoals !== undefined;
  const shootout = result.penalties && result.penaltyHome !== undefined && result.penaltyAway !== undefined
    ? `${result.penaltyHome}${separator}${result.penaltyAway}`
    : result.pen
      ? result.pen.replace('-', separator)
      : null;

  const parts: string[] = [];
  if (hasEtGoals) {
    parts.push(`加时 ${result.etHomeGoals ?? 0}${separator}${result.etAwayGoals ?? 0}`);
  } else if (wentToExtraTime) {
    parts.push('加时');
  }
  if (shootout) parts.push(`点球 ${shootout}`);
  return { score, detail: parts.join(' · ') };
}

/**
 * Cup brackets and archived matches only keep the full-time total, because the
 * aggregate and the advancing side are decided on it. This restores the
 * 90-minute score as the headline and moves the extra-time goals into the
 * annotation, so one match reads the same on every page.
 */
export interface RegulatedScorelineSource {
  /** Full-time total, extra time included. */
  homeGoals: number;
  awayGoals: number;
  /** 90-minute score; absent on saves written before it was recorded. */
  regHomeGoals?: number;
  regAwayGoals?: number;
  extraTime?: boolean;
  et?: boolean;
  penalties?: boolean;
  penaltyHome?: number;
  penaltyAway?: number;
  pen?: string;
}

export function formatRegulatedScoreline(
  source: RegulatedScorelineSource,
  separator = ':',
): ScorelineDisplay {
  const hasRegulation = source.regHomeGoals !== undefined && source.regAwayGoals !== undefined;
  const wentToExtraTime = source.extraTime === true || source.et === true;
  const regHome = source.regHomeGoals ?? source.homeGoals;
  const regAway = source.regAwayGoals ?? source.awayGoals;
  return formatScoreline({
    homeGoals: regHome,
    awayGoals: regAway,
    // Only a tie that actually reached extra time carries an extra-time score;
    // otherwise a regulation-only row would be annotated `加时 0:0`.
    ...(hasRegulation && wentToExtraTime
      ? { etHomeGoals: source.homeGoals - regHome, etAwayGoals: source.awayGoals - regAway }
      : {}),
    extraTime: source.extraTime,
    et: source.et,
    penalties: source.penalties,
    penaltyHome: source.penaltyHome,
    penaltyAway: source.penaltyAway,
    pen: source.pen,
  }, separator);
}

export function formatForm(form: ('W' | 'D' | 'L')[]): { label: string; color: string }[] {
  return form.map((r) => {
    switch (r) {
      case 'W': return { label: '胜', color: 'bg-green-500' };
      case 'D': return { label: '平', color: 'bg-slate-500' };
      case 'L': return { label: '负', color: 'bg-red-500' };
    }
  });
}

export function getWindowTypeColor(type: WindowType): string {
  switch (type) {
    case 'league': return 'bg-emerald-600';
    case 'league_cup': return 'bg-amber-600';
    case 'super_cup':
    case 'super_cup_group': return 'bg-purple-600';
    case 'world_cup':
    case 'world_cup_group': return 'bg-sky-600';
    case 'continental_cup': return 'bg-orange-600';
    case 'relegation_playoff': return 'bg-red-600';
    case 'season_end': return 'bg-slate-600';
    case 'pre_season': return 'bg-slate-500';
    default: return 'bg-slate-600';
  }
}

export function getWindowTypeLabel(type: WindowType): string {
  switch (type) {
    case 'league': return '联赛';
    case 'league_cup': return '联赛杯';
    case 'super_cup': return '超级杯';
    case 'super_cup_group': return '超级杯小组赛';
    case 'world_cup': return '环球冠军杯';
    case 'world_cup_group': return '环球冠军杯小组赛';
    case 'continental_cup': return '洲际杯';
    case 'relegation_playoff': return '保级附加赛';
    case 'season_end': return '赛季结算';
    case 'pre_season': return '赛季前';
    default: return type;
  }
}

export function getLeagueName(level: number): string {
  switch (level) {
    case 1: return '顶级联赛';
    case 2: return '甲级联赛';
    case 3: return '乙级联赛';
    default: return `${level}级联赛`;
  }
}

export function getLeagueTierLabel(level: number): string {
  switch (level) {
    case 1: return '顶级';
    case 2: return '甲级';
    case 3: return '乙级';
    default: return `${level}级`;
  }
}

export function formatLeagueTransition(from: number, to: number): string {
  return `${getLeagueTierLabel(from)}→${getLeagueTierLabel(to)}`;
}

export function getTrophyLabel(type: string): string {
  switch (type) {
    case 'league1': return '顶级联赛冠军';
    case 'league2': return '甲级联赛冠军';
    case 'league3': return '乙级联赛冠军';
    case 'league_cup': return '联赛杯冠军';
    case 'super_cup': return '超级杯冠军';
    case 'world_cup': return '环球冠军杯冠军';
    case 'mainland_cup': return '大陆杯冠军';
    case 'southern_cup': return '南洲杯冠军';
    case 'eastern_cup': return '东洲杯冠军';
    default: return type;
  }
}

export function getCoachStyleLabel(style: string): string {
  switch (style) {
    case 'attacking': return '进攻型';
    case 'defensive': return '防守型';
    case 'balanced': return '均衡型';
    case 'possession': return '控球型';
    case 'counter': return '反击型';
    default: return style;
  }
}

export function getTierLabel(tier: TeamTier): string {
  switch (tier) {
    case 'elite': return '豪门';
    case 'strong': return '劲旅';
    case 'mid': return '中游';
    case 'lower': return '平民';
    case 'underdog': return '草根';
  }
}

export function getTierColor(tier: TeamTier): string {
  switch (tier) {
    case 'elite': return 'text-amber-400 bg-amber-900/30';
    case 'strong': return 'text-blue-400 bg-blue-900/30';
    case 'mid': return 'text-slate-300 bg-slate-700/50';
    case 'lower': return 'text-emerald-400 bg-emerald-900/30';
    case 'underdog': return 'text-slate-400 bg-slate-700/30';
  }
}

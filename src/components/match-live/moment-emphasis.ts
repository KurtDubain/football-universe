import type { CompetitionType, MatchEvent, MatchResult } from '../../types/match';
import { factForGoal } from '../../engine/match/goal-facts';

export type LiveMomentKind =
  | 'goal'
  | 'equalizer'
  | 'turnaround'
  | 'late_winner'
  | 'red_card'
  | 'shootout'
  | 'fulltime'
  | 'advance'
  | 'champion';

export interface LiveMomentEmphasis {
  kind: LiveMomentKind;
  label: string;
  detail?: string;
  playerName?: string;
  /**
   * Who set the goal up, while the assist is the event on screen.
   *
   * An assist is committed the moment after its goal, so without this the
   * goal's emphasis would be replaced by nothing and the viewer would lose
   * the scorer and the scoreline exactly when the move is being explained.
   */
  assistName?: string;
}

function scoresForEvents(events: readonly MatchEvent[], homeTeamId: string): [number, number] {
  let home = 0;
  let away = 0;
  for (const event of events) {
    if (event.type !== 'goal' && event.type !== 'own_goal') continue;
    if (event.teamId === homeTeamId) home++;
    else away++;
  }
  return [home, away];
}

function isKnockoutCompetition(type: CompetitionType, roundLabel: string): boolean {
  if (type === 'league' || type === 'world_cup_group' || type === 'super_cup_group') return false;
  return !/group|小组/i.test(roundLabel);
}

function winningTeamId(result: MatchResult): string | null {
  const home = result.homeGoals + (result.etHomeGoals ?? 0);
  const away = result.awayGoals + (result.etAwayGoals ?? 0);
  if (home !== away) return home > away ? result.homeTeamId : result.awayTeamId;
  if (result.penalties && result.penaltyHome !== result.penaltyAway) {
    return (result.penaltyHome ?? 0) > (result.penaltyAway ?? 0)
      ? result.homeTeamId
      : result.awayTeamId;
  }
  return null;
}

/**
 * The goal an assist belongs to: the nearest goal before it, in the same
 * minute and for the same side. Null when the assist has no goal on screen,
 * which is what a legacy event list without the goal looks like.
 */
function goalForAssist(
  events: readonly MatchEvent[],
  assist: MatchEvent,
): MatchEvent | null {
  const index = events.lastIndexOf(assist);
  if (index < 0) return null;
  for (let step = index - 1; step >= 0; step -= 1) {
    const candidate = events[step];
    if (candidate.minute !== assist.minute || candidate.teamId !== assist.teamId) continue;
    if (candidate.type === 'goal' || candidate.type === 'own_goal') return candidate;
  }
  return null;
}

function momentForGoal(
  result: MatchResult,
  eventsUpToGoal: readonly MatchEvent[],
  event: MatchEvent,
): LiveMomentEmphasis | null {
  const eventIndex = eventsUpToGoal.lastIndexOf(event);
  const priorEvents = eventIndex >= 0 ? eventsUpToGoal.slice(0, eventIndex) : eventsUpToGoal.slice(0, -1);
  const [beforeHome, beforeAway] = scoresForEvents(priorEvents, result.homeTeamId);
  const [afterHome, afterAway] = scoresForEvents(eventsUpToGoal, result.homeTeamId);
  const scoringHome = event.teamId === result.homeTeamId;
  const beforeScoring = scoringHome ? beforeHome : beforeAway;
  const beforeOpponent = scoringHome ? beforeAway : beforeHome;
  const afterScoring = scoringHome ? afterHome : afterAway;
  const afterOpponent = scoringHome ? afterAway : afterHome;
  const goal = factForGoal(result, event);

  if (goal?.lateWinner) {
    return { kind: 'late_winner', label: '绝杀', detail: `${event.minute}' 改写比赛`, playerName: event.playerName };
  }
  if (afterScoring === afterOpponent) {
    return { kind: 'equalizer', label: '扳平比分', detail: `${afterHome} - ${afterAway}`, playerName: event.playerName };
  }
  const scoringTeamHadTrailed = priorEvents.some((_, index) => {
    const [home, away] = scoresForEvents(priorEvents.slice(0, index + 1), result.homeTeamId);
    return scoringHome ? home < away : away < home;
  });
  if (beforeScoring === beforeOpponent && afterScoring > afterOpponent && scoringTeamHadTrailed) {
    return { kind: 'turnaround', label: '反超', detail: `${afterHome} - ${afterAway}`, playerName: event.playerName };
  }
  return { kind: 'goal', label: '进球', detail: `${afterHome} - ${afterAway}`, playerName: event.playerName };
}

export function describeLiveEventMoment(
  result: MatchResult,
  shownEvents: readonly MatchEvent[],
  event: MatchEvent | null,
): LiveMomentEmphasis | null {
  if (!event) return null;
  if (event.type === 'red_card') {
    return { kind: 'red_card', label: '红牌', detail: '比赛局势发生改变', playerName: event.playerName };
  }
  if (event.type === 'penalty_goal' || event.type === 'penalty_miss') {
    const outcome = event.type === 'penalty_goal' ? '命中' : '未进';
    return {
      kind: 'shootout',
      label: event.shootout?.suddenDeath ? `突然死亡轮 · ${outcome}` : `点球大战 · ${outcome}`,
      playerName: event.playerName,
    };
  }
  if (event.type === 'assist') {
    const goalEvent = goalForAssist(shownEvents, event);
    if (!goalEvent) return null;
    const goalIndex = shownEvents.lastIndexOf(goalEvent);
    const moment = momentForGoal(result, shownEvents.slice(0, goalIndex + 1), goalEvent);
    return moment ? { ...moment, assistName: event.playerName } : null;
  }
  if (event.type !== 'goal' && event.type !== 'own_goal') return null;

  return momentForGoal(result, shownEvents, event);
}

export function describeFinalMoment(result: MatchResult): LiveMomentEmphasis {
  const final = result.roundLabel === 'Final' || result.roundLabel === '决赛';
  const winner = winningTeamId(result);
  if (final && winner) return { kind: 'champion', label: '冠军诞生', detail: '终场结果已归档' };
  if (winner && isKnockoutCompetition(result.competitionType, result.roundLabel)) {
    return { kind: 'advance', label: '晋级', detail: '淘汰赛结果已归档' };
  }
  return { kind: 'fulltime', label: '比赛归档完成', detail: '赛后战报已生成' };
}

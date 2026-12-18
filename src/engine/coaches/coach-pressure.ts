import { TeamBase } from '../../types/team';
import { CoachBase } from '../../types/coach';
import { MatchResult } from '../../types/match';
import { BALANCE } from '../../config/balance';

export interface PressureUpdate {
  newPressure: number;
  shouldFire: boolean;
  fireReason: string | null;
}

/** What the pressure step needs to know beyond the match itself. */
export interface PressureContext {
  /**
   * Share of this team's own league fixtures already played, 0-1. The board
   * does not sack anyone before `BALANCE.COACH_GRACE_PROGRESS`.
   */
  seasonProgress: number;
  /**
   * The coach in charge. `pressureResistance` scales how fast pressure
   * rises; omitting it leaves pressure untouched.
   */
  coachBase?: Pick<CoachBase, 'pressureResistance'>;
}

export function updateCoachPressure(
  currentPressure: number,
  result: MatchResult,
  teamId: string,
  teamBase: TeamBase,
  recentForm: ('W' | 'D' | 'L')[],
  isCupElimination: boolean,
  context: PressureContext,
): PressureUpdate {
  const isHome = result.homeTeamId === teamId;
  const goalsFor = isHome
    ? result.homeGoals + (result.etHomeGoals ?? 0)
    : result.awayGoals + (result.etAwayGoals ?? 0);
  const goalsAgainst = isHome
    ? result.awayGoals + (result.etAwayGoals ?? 0)
    : result.homeGoals + (result.etHomeGoals ?? 0);
  const goalDiff = goalsFor - goalsAgainst;

  let pressureChange = 0;

  if (goalDiff > 0) {
    // Win: pressure drops more for convincing wins
    pressureChange = -BALANCE.WIN_PRESSURE_DECREASE;
    if (goalDiff >= 3) pressureChange -= 2; // big win extra relief
  } else if (goalDiff < 0) {
    pressureChange = BALANCE.LOSS_PRESSURE_INCREASE;
    if (goalDiff <= -3) pressureChange += 2;
  } else {
    // Draw: barely increases for mid/low teams, slightly more for elite
    pressureChange = BALANCE.DRAW_PRESSURE_INCREASE;
  }

  // Cup elimination: moderate pressure, not catastrophic
  if (isCupElimination) {
    pressureChange += 3;
  }

  // Consecutive losses: a collapse accelerates the climb. This never fires on
  // its own — it only makes the pressure threshold arrive sooner.
  const consecutiveLosses = countConsecutiveLosses(recentForm);
  const streakExtra = BALANCE.LOSS_STREAK_PRESSURE[
    Math.min(consecutiveLosses, BALANCE.LOSS_STREAK_PRESSURE.length - 1)
  ];
  pressureChange += streakExtra ?? 0;

  // Elite teams multiply pressure increases (but less aggressively)
  if (teamBase.expectation >= 4 && pressureChange > 0) {
    pressureChange = Math.round(pressureChange * BALANCE.ELITE_TEAM_PRESSURE_MULT);
  }

  // Pressure resistance belongs to the coach, so it applies after the club's
  // own multiplier and only to pressure that goes up — a coach who absorbs
  // a bad run still gets the full relief of a good one.
  if (pressureChange > 0 && context.coachBase) {
    const resistance = context.coachBase.pressureResistance ?? 50;
    const factor = 1 - ((resistance - 50) / 100) * BALANCE.PRESSURE_RESISTANCE_SCALE;
    pressureChange = Math.round(pressureChange * factor * 10) / 10;
  }

  // Natural pressure decay: pressure slowly decreases even without wins
  let decay = 0;
  if (currentPressure > 60) {
    decay = -1.5;
  } else if (currentPressure > 40) {
    decay = -0.5;
  }

  const newPressure = clampPressure(currentPressure + pressureChange + decay);

  const fireCheck = shouldFireCoach(newPressure, teamBase, recentForm, context.seasonProgress);
  return {
    newPressure,
    shouldFire: fireCheck.fire,
    fireReason: fireCheck.fire ? fireCheck.reason : null,
  };
}

export function shouldFireCoach(
  pressure: number,
  teamBase: TeamBase,
  recentForm: ('W' | 'D' | 'L')[],
  seasonProgress: number,
): { fire: boolean; reason: string } {
  // Grace period: the board does not sack anyone in the opening stretch of a
  // season, however the pressure looks.
  if (seasonProgress < BALANCE.COACH_GRACE_PROGRESS) {
    return { fire: false, reason: '' };
  }

  // 6+ consecutive losses triggers immediate firing (was 5). `recentForm`
  // keeps the last five results, so this branch cannot fire today — it is the
  // guard for the day the form window grows, and the streak ramp above is what
  // actually makes a collapse expensive.
  const consecutiveLosses = countConsecutiveLosses(recentForm);
  if (consecutiveLosses >= 6) {
    return {
      fire: true,
      reason: `${consecutiveLosses}连败后被解雇`,
    };
  }

  // Firing thresholds raised significantly
  const threshold = teamBase.expectation >= 5
    ? 75    // was 65
    : BALANCE.FIRING_THRESHOLD; // 80

  if (pressure >= threshold) {
    // A collapse is the usual way to get here, so say so: the reason string is
    // what the chronicle and the team page show, and "pressure too high" alone
    // hides the run that caused it.
    const streak = countConsecutiveLosses(recentForm);
    const cause = streak >= 3 ? `${streak}连败后` : '';
    return {
      fire: true,
      reason: `${cause}执教压力过大 (${pressure}/${threshold})`,
    };
  }

  return { fire: false, reason: '' };
}

function countConsecutiveLosses(form: ('W' | 'D' | 'L')[]): number {
  let count = 0;
  for (let i = form.length - 1; i >= 0; i--) {
    if (form[i] === 'L') count++;
    else break;
  }
  return count;
}

function clampPressure(value: number): number {
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

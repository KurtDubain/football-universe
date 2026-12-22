import type { ScorelineSource } from './format';

/**
 * The score a tie is actually decided on.
 *
 * `MatchResult.homeGoals` / `awayGoals` hold the 90-minute score and extra
 * time sits apart in the optional `etHomeGoals` / `etAwayGoals`, so a cup tie
 * that finished 1-1 after 90 minutes and 2-1 after extra time reads `1:1`
 * plus `加时 1:0`. A verdict taken on the 90-minute pair alone calls that tie a
 * draw, which is why every win/loss verdict has to sum the two — exactly what
 * `MatchDetailModal` already does.
 *
 * Shootouts are deliberately not folded in: they decide who advances, not the
 * score, so a tie still level after extra time stays level here.
 */
export interface FullTimeScore {
  home: number;
  away: number;
}

export function fullTimeScore(result: ScorelineSource): FullTimeScore {
  return {
    home: result.homeGoals + (result.etHomeGoals ?? 0),
    away: result.awayGoals + (result.etAwayGoals ?? 0),
  };
}

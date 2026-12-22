import { describe, expect, it } from 'vitest';
import { fullTimeScore } from './full-time-score';

describe('fullTimeScore', () => {
  it('returns the 90-minute score when the tie ended in regulation', () => {
    expect(fullTimeScore({ homeGoals: 2, awayGoals: 0 })).toEqual({ home: 2, away: 0 });
  });

  it('adds extra time, so a tie decided after 120 minutes is not a draw', () => {
    expect(fullTimeScore({
      homeGoals: 1, awayGoals: 1, extraTime: true, etHomeGoals: 1, etAwayGoals: 0,
    })).toEqual({ home: 2, away: 1 });
    expect(fullTimeScore({
      homeGoals: 0, awayGoals: 0, extraTime: true, etHomeGoals: 0, etAwayGoals: 2,
    })).toEqual({ home: 0, away: 2 });
  });

  it('treats a missing extra-time score as 0:0', () => {
    expect(fullTimeScore({ homeGoals: 1, awayGoals: 1, extraTime: true }))
      .toEqual({ home: 1, away: 1 });
  });

  it('leaves a shootout tie level, because penalties decide the tie and not the score', () => {
    expect(fullTimeScore({
      homeGoals: 0, awayGoals: 0, extraTime: true, etHomeGoals: 0, etAwayGoals: 0,
      penalties: true, penaltyHome: 4, penaltyAway: 3,
    })).toEqual({ home: 0, away: 0 });
  });
});

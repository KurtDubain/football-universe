import { describe, expect, it } from 'vitest';
import type { StandingEntry } from '../types/league';
import type { CalendarWindow } from '../types/season';
import {
  formatChineseList,
  archivedStoryConclusion,
  formatLeagueTransition,
  formatRegulatedScoreline,
  formatScoreline,
  getLeagueName,
  getSeasonWindowDisplay,
  getStandingPositionLabel,
  getStandingRank,
} from './format';

it('keeps archived window ranks distinct from current standings without rewriting facts', () => {
  expect(archivedStoryConclusion('当前排名第12，故事结束。')).toBe('故事结束时排名第12，故事结束。');
  expect(archivedStoryConclusion('最终排名第1')).toBe('最终排名第1');
  expect(archivedStoryConclusion(undefined)).toBe('');
});

function windowAt(index: number, completed: boolean): CalendarWindow {
  return {
    id: index,
    type: 'league',
    label: `Round ${index + 1}`,
    description: '联赛',
    fixtures: [],
    results: [],
    completed,
  };
}

function standing(teamId: string, played: number): StandingEntry {
  return {
    teamId,
    played,
    won: 0,
    drawn: 0,
    lost: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    points: 0,
    form: [],
  };
}

describe('formatChineseList', () => {
  it('uses Chinese enumeration punctuation for multi-team summaries', () => {
    expect(formatChineseList([])).toBe('');
    expect(formatChineseList(['大同'])).toBe('大同');
    expect(formatChineseList(['大同', '辽宁'])).toBe('大同和辽宁');
    expect(formatChineseList(['常山', '红太阳', '北海道', '太原', '水手']))
      .toBe('常山、红太阳、北海道、太原和水手');
  });
});

describe('season display semantics', () => {
  it('separates completed windows from the current pending window', () => {
    const calendar = [windowAt(0, true), windowAt(1, true), windowAt(2, false)];

    expect(getSeasonWindowDisplay(calendar, 2)).toEqual({
      completedWindows: 2,
      totalWindows: 3,
      currentWindowNumber: 3,
    });
    expect(getSeasonWindowDisplay(calendar.map(window => ({ ...window, completed: true })), 3))
      .toEqual({ completedWindows: 3, totalWindows: 3, currentWindowNumber: null });
  });

  it('does not expose the seeded table order as a rank before any match', () => {
    const standings = [standing('alpha', 0), standing('target', 0)];
    expect(getStandingPositionLabel(standings, 'target')).toBe('排名未形成');
    expect(getStandingRank(standings, 'target')).toBeNull();

    standings[1] = { ...standings[1], played: 1, points: 1 };
    expect(getStandingPositionLabel(standings, 'target')).toBe('#2');
    expect(getStandingRank(standings, 'target')).toBe(2);
  });
});

describe('league level presentation', () => {
  it('uses player-facing names for leagues and movement', () => {
    expect([1, 2, 3].map(getLeagueName)).toEqual(['顶级联赛', '甲级联赛', '乙级联赛']);
    expect(formatLeagueTransition(2, 1)).toBe('甲级→顶级');
    expect(formatLeagueTransition(3, 2)).toBe('乙级→甲级');
  });
});

describe('scoreline presentation', () => {
  it('keeps the 90-minute score as the headline and annotates extra time and shootouts', () => {
    expect(formatScoreline({ homeGoals: 1, awayGoals: 1, extraTime: true, etHomeGoals: 1, etAwayGoals: 0 }))
      .toEqual({ score: '1:1', detail: '加时 1:0' });
    expect(formatScoreline({
      homeGoals: 0, awayGoals: 0, extraTime: true, etHomeGoals: 0, etAwayGoals: 0,
      penalties: true, penaltyHome: 4, penaltyAway: 3,
    })).toEqual({ score: '0:0', detail: '加时 0:0 · 点球 4:3' });
    expect(formatScoreline({ homeGoals: 2, awayGoals: 0 })).toEqual({ score: '2:0', detail: '' });
  });

  it('splits a full-time total back into regulation and extra time', () => {
    expect(formatRegulatedScoreline({
      homeGoals: 2, awayGoals: 1, regHomeGoals: 1, regAwayGoals: 1, extraTime: true,
    })).toEqual({ score: '1:1', detail: '加时 1:0' });

    expect(formatRegulatedScoreline({
      homeGoals: 1, awayGoals: 1, regHomeGoals: 0, regAwayGoals: 0, et: true, pen: '4-3',
    })).toEqual({ score: '0:0', detail: '加时 1:1 · 点球 4:3' });
  });

  it('falls back to the stored total when a save predates the regulation score', () => {
    expect(formatRegulatedScoreline({ homeGoals: 2, awayGoals: 1, et: true }))
      .toEqual({ score: '2:1', detail: '加时' });
    expect(formatRegulatedScoreline({ homeGoals: 2, awayGoals: 1, regHomeGoals: 2, regAwayGoals: 1 }))
      .toEqual({ score: '2:1', detail: '' });
  });

  it('honours a custom separator for the bracket', () => {
    expect(formatRegulatedScoreline({
      homeGoals: 2, awayGoals: 1, regHomeGoals: 1, regAwayGoals: 1, extraTime: true,
    }, '-')).toEqual({ score: '1-1', detail: '加时 1-0' });
  });
});

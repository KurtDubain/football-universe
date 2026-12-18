import { describe, expect, it } from 'vitest';
import { initializeGameWorld, executeCurrentWindow, type GameWorld } from '../season/season-manager';
import { backfillCoachRecords } from './backfill-coach-records';
import type { CareerEntry, CoachRetirement } from '../../types/coach';

function entry(teamId: string, fromSeason: number, toSeason: number | null, fired = false): CareerEntry {
  return { teamId, teamName: `Club ${teamId}`, fromSeason, toSeason, fired, trophies: [] };
}

function honor(seasonNumber: number, coachChanges: GameWorld['honorHistory'][number]['coachChanges'] = []) {
  return {
    seasonNumber, league1Champion: '', league2Champion: '', league3Champion: '',
    leagueCupWinner: '', superCupWinner: '', promoted: [], relegated: [], coachChanges,
  };
}

function retirement(id: string, seasonRetired: number): CoachRetirement {
  return {
    id, name: id, age: 70, seasonRetired, totalSeasons: 3, trophies: [],
    finalTeamId: 't1', finalTeamName: 'Club t1',
  };
}

function world(partial: Partial<Pick<GameWorld, 'coachCareers' | 'honorHistory' | 'coachRetirementHistory'>>): GameWorld {
  return {
    coachCareers: {},
    honorHistory: [],
    coachRetirementHistory: [],
    ...partial,
  } as unknown as GameWorld;
}

describe('backfillCoachRecords — tenure numbering (A2)', () => {
  it('pushes a season-end successor to the next season and leaves mid-season handovers alone', () => {
    const fixed = backfillCoachRecords(world({
      coachCareers: {
        veteran: [entry('t1', 1, 3)],
        successor: [entry('t1', 3, null)],
        sacked: [entry('t2', 1, 4, true)],
        caretaker: [entry('t2', 4, null)],
      },
      honorHistory: [honor(3), honor(4)],
    }));

    expect(fixed.coachCareers.successor[0].fromSeason).toBe(4);
    expect(fixed.coachCareers.veteran[0].toSeason).toBe(3);
    // A mid-season sacking is a same-season handover: the successor really did
    // take over in season 4, so the numbering must stay.
    expect(fixed.coachCareers.caretaker[0].fromSeason).toBe(4);
  });

  it('leaves an open-ended predecessor and an already-correct successor untouched', () => {
    const source = world({
      coachCareers: {
        incumbent: [entry('t1', 1, null)],
        alreadyRight: [entry('t2', 1, 3), entry('t2', 5, null)],
      },
      honorHistory: [honor(3), honor(5)],
    });
    expect(backfillCoachRecords(source)).toBe(source);
  });

  it('chains the push when a successor is itself replaced at the next season end', () => {
    const fixed = backfillCoachRecords(world({
      coachCareers: {
        veteran: [entry('t1', 1, 3)],
        successor: [entry('t1', 3, 4)],
        later: [entry('t1', 4, null)],
      },
      honorHistory: [honor(3), honor(4)],
    }));

    // Pushing `successor` to season 4 makes it the predecessor of `later`,
    // whose own start must move to season 5 as well.
    expect(fixed.coachCareers.successor[0].fromSeason).toBe(4);
    expect(fixed.coachCareers.later[0].fromSeason).toBe(5);
    expect(fixed.honorHistory[0].coachChanges).toEqual([
      { teamId: 't1', oldCoachId: 'veteran', newCoachId: 'successor', reason: '合同到期' },
    ]);
    expect(fixed.honorHistory[1].coachChanges).toEqual([
      { teamId: 't1', oldCoachId: 'successor', newCoachId: 'later', reason: '合同到期' },
    ]);
  });
});

describe('backfillCoachRecords — honor records (A1)', () => {
  it('restores season-end departures with the reason the save still evidences', () => {
    const fixed = backfillCoachRecords(world({
      coachCareers: {
        retiree: [entry('t1', 1, 3)],
        heir: [entry('t1', 3, null)],
        expiring: [entry('t2', 1, 5)],
        replacement: [entry('t2', 5, null)],
      },
      honorHistory: [honor(3), honor(4), honor(5)],
      coachRetirementHistory: [retirement('retiree', 3)],
    }));

    expect(fixed.honorHistory[0].coachChanges).toEqual([
      { teamId: 't1', oldCoachId: 'retiree', newCoachId: 'heir', reason: '退休换帅' },
    ]);
    expect(fixed.honorHistory[1].coachChanges).toEqual([]);
    expect(fixed.honorHistory[2].coachChanges).toEqual([
      { teamId: 't2', oldCoachId: 'expiring', newCoachId: 'replacement', reason: '合同到期' },
    ]);
  });

  it('does not duplicate a change the honor record already holds', () => {
    const recorded = { teamId: 't1', oldCoachId: 'veteran', newCoachId: 'successor', reason: '合同到期' };
    const source = world({
      coachCareers: {
        veteran: [entry('t1', 1, 3)],
        successor: [entry('t1', 3, null)],
      },
      honorHistory: [honor(3, [recorded])],
    });
    const fixed = backfillCoachRecords(source);
    expect(fixed.honorHistory[0].coachChanges).toEqual([recorded]);
  });

  it('skips a club that rehires the same coach and a departure with no successor', () => {
    const fixed = backfillCoachRecords(world({
      coachCareers: {
        boomerang: [entry('t1', 1, 3), entry('t1', 4, null)],
        lone: [entry('t2', 1, 2)],
      },
      honorHistory: [honor(2), honor(3)],
    }));

    expect(fixed.honorHistory[0].coachChanges).toEqual([]);
    expect(fixed.honorHistory[1].coachChanges).toEqual([]);
  });
});

describe('backfillCoachRecords — safety', () => {
  it('is immutable, idempotent and a no-op on an already-correct world', () => {
    const source = world({
      coachCareers: {
        veteran: [entry('t1', 1, 3)],
        successor: [entry('t1', 3, null)],
      },
      honorHistory: [honor(3)],
      coachRetirementHistory: [retirement('veteran', 3)],
    });
    const before = structuredClone(source);
    const fixed = backfillCoachRecords(source);

    expect(source).toEqual(before);
    expect(fixed).not.toBe(source);
    expect(fixed.coachCareers).not.toBe(source.coachCareers);
    expect(fixed.coachCareers.veteran).toEqual(source.coachCareers.veteran);
    expect(backfillCoachRecords(fixed)).toBe(fixed);
    expect(JSON.parse(JSON.stringify(fixed))).toEqual(fixed);
  });

  it('leaves a world written by the current season end untouched', () => {
    let current = initializeGameWorld(20260709);
    while (current.seasonState.seasonNumber < 3) {
      current = executeCurrentWindow(current, { favoriteTeamIds: [], favoritePlayerIds: [] }).world;
    }
    // The live engine already numbers successors from the next season and
    // builds the honor record after every season-end change, so the backfill
    // must find nothing to repair.
    expect(backfillCoachRecords(current)).toBe(current);
  }, 30000);
});

import { describe, expect, it } from 'vitest';
import { ceremonySettle, ceremonyTiming } from './ceremony-motion';
import { CEREMONY_DURATION, CEREMONY_HOLDS, type CeremonyKind } from './ceremony-types';

const KINDS: CeremonyKind[] = [
  'cup_stamp',
  'season_opening',
  'season_closing',
  'world_cup_opening',
  'world_cup_closing',
];

describe('ceremonyTiming', () => {
  it('lets a stamp pass on its own and makes every page wait to be turned', () => {
    for (const kind of KINDS) {
      const timing = ceremonyTiming(kind, false);
      expect(timing.autoDismiss === null).toBe(CEREMONY_HOLDS[kind]);
    }
  });

  it('gives a stamp exactly its budgeted duration, reduced motion included', () => {
    for (const reducedMotion of [false, true]) {
      const timing = ceremonyTiming('cup_stamp', reducedMotion);
      expect(timing.autoDismiss).not.toBeNull();
      expect(ceremonySettle(timing, 1) + (timing.autoDismiss ?? 0))
        .toBe(CEREMONY_DURATION.cup_stamp);
    }
  });

  it('drops the travel but keeps the page readable under reduced motion', () => {
    for (const kind of KINDS) {
      const full = ceremonyTiming(kind, false);
      const reduced = ceremonyTiming(kind, true);
      expect(reduced.lead).toBe(0);
      expect(reduced.stagger).toBe(0);
      expect(reduced.tail).toBeGreaterThan(0);
      expect(reduced.tail).toBeLessThan(full.tail);
    }
  });

  it('never sets a page that outruns its own budget', () => {
    for (const kind of KINDS) {
      const timing = ceremonyTiming(kind, false);
      expect(ceremonySettle(timing, 1)).toBeLessThanOrEqual(CEREMONY_DURATION[kind]);
    }
  });

  it('lengthens a page with its line count and never shortens it', () => {
    const timing = ceremonyTiming('season_closing', false);
    const one = ceremonySettle(timing, 1);
    const four = ceremonySettle(timing, 4);
    expect(four).toBeGreaterThan(one);
    expect(ceremonySettle(timing, 0)).toBe(one);
  });

  it('holds a champion plate, and only where there is a champion to hold', () => {
    expect(ceremonyTiming('season_closing', false).coronation).toBeGreaterThan(0);
    expect(ceremonyTiming('world_cup_closing', false).coronation).toBeGreaterThan(0);
    expect(ceremonyTiming('cup_stamp', false).coronation).toBe(0);
    expect(ceremonyTiming('season_opening', false).coronation).toBe(0);
    expect(ceremonyTiming('world_cup_opening', false).coronation).toBe(0);
  });

  it('makes the hold a held beat rather than a pause', () => {
    for (const kind of ['season_closing', 'world_cup_closing'] as const) {
      const { coronation } = ceremonyTiming(kind, false);
      expect(coronation).toBeGreaterThanOrEqual(1500);
      expect(coronation).toBeLessThan(3000);
    }
    // The bigger occasion is allowed the longer hold.
    expect(ceremonyTiming('world_cup_closing', false).coronation)
      .toBeGreaterThan(ceremonyTiming('season_closing', false).coronation);
  });

  it('counts the hold in the time a page takes to come to rest', () => {
    const timing = ceremonyTiming('season_closing', false);
    expect(ceremonySettle(timing, 1)).toBe(timing.lead + timing.coronation + timing.tail);
  });

  it('drops the hold under reduced motion, where nothing animates to hold', () => {
    for (const kind of KINDS) {
      expect(ceremonyTiming(kind, true).coronation).toBe(0);
    }
  });
});

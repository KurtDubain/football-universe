import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import type { CoachBase } from '../../types/coach';
import type { CompetitionType, MatchFixture } from '../../types/match';
import type { TeamBase, TeamState } from '../../types/team';
import { calculateMatchModel } from './model';

function team(id: string, attack: number, midfield: number, defense: number): TeamBase {
  return {
    id, name: id, shortName: id, color: '#000', tier: 'mid',
    overall: Math.round((attack + midfield + defense) / 3),
    attack, midfield, defense, stability: 70, depth: 70, reputation: 70,
    initialLeagueLevel: 1, expectation: 3, region: '测试',
  };
}

function state(id: string): TeamState {
  return {
    id, leagueLevel: 1, morale: 60, fatigue: 10, momentum: 0,
    squadHealth: 90, coachPressure: 10, recentForm: [],
  };
}

function coach(id: string, style: CoachBase['style']): CoachBase {
  return {
    id, name: id, rating: 70, style,
    attackBuff: 0, defenseBuff: 0, moraleBuff: 5, leagueBuff: 5, cupBuff: 5,
    pressureResistance: 60, riskBias: 0, stabilityBuff: 2, age: 45,
  };
}

function fixture(competitionType: CompetitionType): MatchFixture {
  return {
    id: `fx-${competitionType}`,
    homeTeamId: 'home',
    awayTeamId: 'away',
    competitionType,
    competitionName: competitionType,
    roundLabel: 'R1',
    isNeutralVenue: true,
  };
}

const ATTACK_LEAN = team('home', 80, 70, 68);
const DEFENSE_LEAN = team('away', 66, 70, 79);
const BALANCED = team('balanced', 72, 71, 70);
const EDGE = BALANCE.COACH_STYLE_FIT_EDGE;

function model(
  homeTeam: TeamBase,
  awayTeam: TeamBase,
  homeCoach: CoachBase | null,
  awayCoach: CoachBase | null,
  competitionType: CompetitionType = 'league',
) {
  return calculateMatchModel({
    homeTeam,
    awayTeam,
    homeState: state('home'),
    awayState: state('away'),
    homeCoach,
    awayCoach,
    fixture: fixture(competitionType),
  });
}

describe('C8 — style fit in the match model', () => {
  it('moves attack and defence but never midfield', () => {
    const mismatched = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'defensive'), coach('a', 'attacking'));
    const matched = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'attacking'), coach('a', 'defensive'));

    expect(matched.home.attack - mismatched.home.attack).toBeCloseTo(EDGE * 2, 10);
    expect(matched.home.defense - mismatched.home.defense).toBeCloseTo(EDGE * 2, 10);
    expect(matched.home.midfield).toBeCloseTo(mismatched.home.midfield, 10);

    expect(matched.away.attack - mismatched.away.attack).toBeCloseTo(EDGE * 2, 10);
    expect(matched.away.defense - mismatched.away.defense).toBeCloseTo(EDGE * 2, 10);
    expect(matched.away.midfield).toBeCloseTo(mismatched.away.midfield, 10);
  });

  it('applies in every competition, unlike the knockout execution band', () => {
    for (const type of ['league', 'league_cup', 'super_cup_group', 'relegation_playoff'] as CompetitionType[]) {
      const mismatched = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'defensive'), coach('a', 'attacking'), type);
      const matched = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'attacking'), coach('a', 'defensive'), type);
      expect(matched.home.attack).toBeGreaterThan(mismatched.home.attack);
    }
  });

  it('leaves a balanced coach, a balanced club and a missing coach alone', () => {
    const baseline = model(ATTACK_LEAN, DEFENSE_LEAN, null, null);
    const balancedCoaches = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'balanced'), coach('a', 'balanced'));
    const balancedClubBaseline = model(BALANCED, BALANCED, null, null);
    const balancedClubs = model(BALANCED, BALANCED, coach('h', 'attacking'), coach('a', 'defensive'));

    expect(balancedCoaches.home).toEqual(baseline.home);
    expect(balancedCoaches.away).toEqual(baseline.away);
    // Same clubs, so only the style edge could move them — and a balanced club has none.
    expect(balancedClubs.home).toEqual(balancedClubBaseline.home);
    expect(balancedClubs.away).toEqual(balancedClubBaseline.away);
  });

  it('gives a counter coach half the edge at either end', () => {
    const mismatched = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'defensive'), coach('a', 'attacking'));
    const counter = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'counter'), coach('a', 'counter'));

    expect(counter.home.attack - mismatched.home.attack).toBeCloseTo(EDGE * 1.5, 10);
    expect(counter.away.attack - mismatched.away.attack).toBeCloseTo(EDGE * 1.5, 10);
  });

  it('explains itself as a match factor only when the two fits differ', () => {
    const differing = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'attacking'), coach('a', 'attacking'));
    const factor = differing.factors.find(item => item.source === 'coach_fit');
    expect(factor).toBeDefined();
    expect(factor?.beneficiary).toBe('home');
    expect(factor?.direction).toBe('positive');

    const level = model(ATTACK_LEAN, DEFENSE_LEAN, coach('h', 'attacking'), coach('a', 'defensive'));
    expect(level.factors.some(item => item.source === 'coach_fit')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import type { MatchTacticsSnapshot } from '../../types/coach';
import type { CompetitionType, MatchFixture } from '../../types/match';
import type { TeamBase, TeamState } from '../../types/team';
import { calculateMatchModel } from './model';

function team(id: string, overall: number): TeamBase {
  return {
    id, name: id, shortName: id, color: '#000', tier: 'mid', overall,
    attack: overall, midfield: overall, defense: overall, stability: overall,
    depth: overall, reputation: overall, initialLeagueLevel: 1, expectation: 3,
    region: '测试',
  };
}

function state(id: string): TeamState {
  return {
    id, leagueLevel: 1, morale: 60, fatigue: 10, momentum: 0,
    squadHealth: 90, coachPressure: 10, recentForm: [],
  };
}

function tactics(execution: MatchTacticsSnapshot['execution']): MatchTacticsSnapshot {
  return {
    formation: '4-3-3',
    approach: 'balanced',
    reason: 'coach_identity',
    execution,
    attackDelta: 0,
    midfieldDelta: 0,
    defenseDelta: 0,
    tags: [],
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

/** No coaches on purpose: the band lives on the frozen snapshot, not on the coach. */
function model(
  homeExecution: MatchTacticsSnapshot['execution'] | null,
  awayExecution: MatchTacticsSnapshot['execution'] | null,
  competitionType: CompetitionType,
) {
  return calculateMatchModel({
    homeTeam: team('home', 80),
    awayTeam: team('away', 80),
    homeState: state('home'),
    awayState: state('away'),
    homeCoach: null,
    awayCoach: null,
    fixture: fixture(competitionType),
    ...(homeExecution ? { homeTactics: tactics(homeExecution) } : {}),
    ...(awayExecution ? { awayTactics: tactics(awayExecution) } : {}),
  });
}

const EDGE = BALANCE.COACH_KNOCKOUT_EXECUTION_EDGE;

describe('C7 — knockout-only execution band', () => {
  it('does nothing in the league', () => {
    const flat = model('coherent', 'coherent', 'league');
    const spread = model('elite', 'developing', 'league');

    expect(spread.home).toEqual(flat.home);
    expect(spread.away).toEqual(flat.away);
    expect(spread.homeExpectedGoals).toBe(flat.homeExpectedGoals);
    expect(spread.awayExpectedGoals).toBe(flat.awayExpectedGoals);
  });

  it('moves all three lines up for elite and down for developing in a cup', () => {
    const flat = model('coherent', 'coherent', 'league_cup');
    const eliteHome = model('elite', 'coherent', 'league_cup');
    const developingAway = model('coherent', 'developing', 'league_cup');

    expect(eliteHome.home.attack).toBeCloseTo(flat.home.attack + EDGE.elite, 10);
    expect(eliteHome.home.midfield).toBeCloseTo(flat.home.midfield + EDGE.elite, 10);
    expect(eliteHome.home.defense).toBeCloseTo(flat.home.defense + EDGE.elite, 10);
    expect(eliteHome.away).toEqual(flat.away);

    expect(developingAway.away.attack).toBeCloseTo(flat.away.attack + EDGE.developing, 10);
    expect(developingAway.away.midfield).toBeCloseTo(flat.away.midfield + EDGE.developing, 10);
    expect(developingAway.away.defense).toBeCloseTo(flat.away.defense + EDGE.developing, 10);
    expect(developingAway.home).toEqual(flat.home);
  });

  it('is symmetric: the band only ever moves the side that carries it', () => {
    const homeElite = model('elite', 'developing', 'world_cup');
    const awayElite = model('developing', 'elite', 'world_cup');

    expect(homeElite.homeExpectedGoals).toBeCloseTo(awayElite.awayExpectedGoals, 10);
    expect(homeElite.awayExpectedGoals).toBeCloseTo(awayElite.homeExpectedGoals, 10);
  });

  it('leaves a missing tactics snapshot untouched', () => {
    const noTactics = model(null, null, 'league_cup');
    const coherent = model('coherent', 'coherent', 'league_cup');

    expect(noTactics.home).toEqual(coherent.home);
    expect(noTactics.away).toEqual(coherent.away);
  });

  it('applies to the four cup types and not to cup group stages or the playoff', () => {
    const covered: CompetitionType[] = ['league_cup', 'super_cup', 'world_cup', 'continental_cup'];
    const outside: CompetitionType[] = ['league', 'super_cup_group', 'world_cup_group', 'relegation_playoff'];

    for (const type of covered) {
      const flat = model('coherent', 'coherent', type);
      const elite = model('elite', 'coherent', type);
      expect(elite.home.attack - flat.home.attack).toBeCloseTo(EDGE.elite, 10);
    }
    for (const type of outside) {
      const flat = model('coherent', 'coherent', type);
      const elite = model('elite', 'coherent', type);
      expect(elite.home).toEqual(flat.home);
    }
  });

  it('explains itself as a match factor in cups only', () => {
    const cup = model('elite', 'developing', 'league_cup');
    const league = model('elite', 'developing', 'league');

    const factor = cup.factors.find(item => item.source === 'coach_execution');
    expect(factor).toBeDefined();
    expect(factor?.beneficiary).toBe('home');
    expect(factor?.direction).toBe('positive');
    expect(factor?.detail).toContain('杯赛');
    expect(league.factors.some(item => item.source === 'coach_execution')).toBe(false);
  });

  it('stays silent when both sides sit in the same band', () => {
    const cup = model('elite', 'elite', 'league_cup');
    expect(cup.factors.some(item => item.source === 'coach_execution')).toBe(false);
  });
});

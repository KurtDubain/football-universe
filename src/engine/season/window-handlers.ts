import { SeasonState, CalendarWindow } from '../../types/season';
import { TeamState } from '../../types/team';
import { MatchResult, MatchFixture } from '../../types/match';
import { StandingEntry } from '../../types/league';
import { CupState, SuperCupState, WorldCupState, ContinentalCupState, CupFixture } from '../../types/cup';
import { simulateMatch } from '../match/simulator';
import { SeededRNG } from '../match/rng';
import { applyMatchStateChanges } from '../state-updater';
import { getTeamCoachId } from '../coaches/coach-lookup';
import { updateStandings } from '../standings/standings';
import { determinePromotionRelegation, applyPlayoffResults } from '../standings/promotion-relegation';
import { advanceLeagueCup, getLeagueCupCurrentFixtures } from '../cups/league-cup';
import { getSuperCupGroupFixtures, updateSuperCupGroupStandings, completeSuperCupGroupStage, advanceSuperCupKnockout } from '../cups/super-cup';
import { updateWorldCupGroupStandings, completeWorldCupGroupStage, advanceWorldCupKnockout } from '../cups/world-cup';
import {
  advanceContinentalCup,
  collectContinentalCupMatchFixtures,
  getContinentalCupCurrentFixtures,
  prefillContinentalCupWindow,
} from '../cups/continental-cup';
import { buildSimulationContext, countCompletedSuperCupGroupWindows, createNewsId } from './helpers';
import { applyVenuePolicy } from '../competitions/venue-policy';
import { GameWorld, NewsItem } from './season-manager';
import { worldCupConfig } from '../../config/competitions';
import { getLeagueName } from '../../utils/format';

// ── Public interface ────────────────────────────────────────────────

export interface WindowResult {
  results: MatchResult[];
  teamsPlayed: Set<string>;
  teamStates: Record<string, TeamState>;
  news: NewsItem[];
  league1Standings?: StandingEntry[];
  league2Standings?: StandingEntry[];
  league3Standings?: StandingEntry[];
  leagueCup?: CupState;
  superCup?: SuperCupState;
  worldCup?: WorldCupState | null;
  continentalCups?: GameWorld['continentalCups'];
  windowFixtures?: MatchFixture[];
}

// ── Shared simulation loop ──────────────────────────────────────────

/**
 * Simulate a batch of fixtures: build context, run simulation, apply state changes.
 * Does NOT apply coach pressure changes — those are handled separately.
 */
export function simulateFixtures(
  fixtures: MatchFixture[],
  world: GameWorld,
  teamStates: Record<string, TeamState>,
  rng: SeededRNG,
  isKnockout: boolean,
): { results: MatchResult[]; teamsPlayed: Set<string>; teamStates: Record<string, TeamState> } {
  const results: MatchResult[] = [];
  const teamsPlayed = new Set<string>();

  for (const rawFixture of fixtures) {
    const fixture = applyVenuePolicy(rawFixture);
    const ctx = buildSimulationContext(fixture, { ...world, teamStates }, rng);
    ctx.isKnockout = isKnockout;
    const simResult = simulateMatch(ctx, fixture);
    results.push(simResult.matchResult);
    teamsPlayed.add(fixture.homeTeamId);
    teamsPlayed.add(fixture.awayTeamId);

    // The coach's morale stat scales how fast the team drifts back to the
    // morale equilibrium after this match (see applyMatchStateChanges).
    const homeCoachId = getTeamCoachId(world.coachStates, fixture.homeTeamId);
    const awayCoachId = getTeamCoachId(world.coachStates, fixture.awayTeamId);

    teamStates[fixture.homeTeamId] = applyMatchStateChanges(
      teamStates[fixture.homeTeamId],
      world.teamBases[fixture.homeTeamId],
      simResult.matchResult,
      true,
      homeCoachId ? world.coachBases[homeCoachId]?.moraleBuff ?? 0 : 0,
    );
    teamStates[fixture.awayTeamId] = applyMatchStateChanges(
      teamStates[fixture.awayTeamId],
      world.teamBases[fixture.awayTeamId],
      simResult.matchResult,
      false,
      awayCoachId ? world.coachBases[awayCoachId]?.moraleBuff ?? 0 : 0,
    );
  }

  return { results, teamsPlayed, teamStates };
}

// ── Window-type handlers ────────────────────────────────────────────

export function handleLeague(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  _seasonState: SeasonState,
  rng: SeededRNG,
  league1Standings: StandingEntry[],
  league2Standings: StandingEntry[],
  league3Standings: StandingEntry[],
): WindowResult {
  const fixtures = window.fixtures;
  const sim = simulateFixtures(fixtures, world, teamStates, rng, false);

  // Update standings by league level
  const l1Results = sim.results.filter((r) => r.competitionName === '顶级联赛');
  const l2Results = sim.results.filter((r) => r.competitionName === '甲级联赛');
  const l3Results = sim.results.filter((r) => r.competitionName === '乙级联赛');

  let updatedL1 = league1Standings;
  let updatedL2 = league2Standings;
  let updatedL3 = league3Standings;

  if (l1Results.length > 0) updatedL1 = updateStandings(league1Standings, l1Results);
  if (l2Results.length > 0) updatedL2 = updateStandings(league2Standings, l2Results);
  if (l3Results.length > 0) updatedL3 = updateStandings(league3Standings, l3Results);

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    league1Standings: updatedL1,
    league2Standings: updatedL2,
    league3Standings: updatedL3,
  };
}

export function handleLeagueCup(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  leagueCup: CupState,
): WindowResult {
  const cupFixtures = getLeagueCupCurrentFixtures(leagueCup);
  const matchFixtures: MatchFixture[] = cupFixtures.map((cf) => applyVenuePolicy({
    id: cf.id,
    homeTeamId: cf.homeTeamId,
    awayTeamId: cf.awayTeamId,
    competitionType: 'league_cup' as const,
    competitionName: '联赛杯',
    roundLabel: cf.roundName,
  }));

  const sim = simulateFixtures(matchFixtures, world, teamStates, rng, true);

  // Advance the cup
  const updatedCup = advanceLeagueCup(leagueCup, sim.results);

  // Update the window's fixtures for display
  window.fixtures = matchFixtures;

  // Populate NEXT league cup window with the new round's fixtures
  if (!updatedCup.completed) {
    const nextLCWindow = seasonState.calendar.find(
      (w) => w.type === 'league_cup' && !w.completed && w.id !== window.id,
    );
    if (nextLCWindow && nextLCWindow.fixtures.length === 0) {
      const nextCupFixtures = getLeagueCupCurrentFixtures(updatedCup);
      nextLCWindow.fixtures = nextCupFixtures.map((cf) => applyVenuePolicy({
        id: cf.id,
        homeTeamId: cf.homeTeamId,
        awayTeamId: cf.awayTeamId,
        competitionType: 'league_cup' as const,
        competitionName: '联赛杯',
        roundLabel: cf.roundName,
      }));
    }
  }

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    leagueCup: updatedCup,
    windowFixtures: matchFixtures,
  };
}

export function handleSuperCupGroup(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  superCup: SuperCupState,
): WindowResult {
  // Determine which group round this is (1-6)
  const completedGroupWindows = countCompletedSuperCupGroupWindows(seasonState.calendar);
  const groupRound = completedGroupWindows + 1;

  const cupFixtures = getSuperCupGroupFixtures(superCup, groupRound);
  const matchFixtures: MatchFixture[] = cupFixtures.map((cf) => applyVenuePolicy({
    id: cf.id,
    homeTeamId: cf.homeTeamId,
    awayTeamId: cf.awayTeamId,
    competitionType: 'super_cup_group' as const,
    competitionName: '超级杯',
    roundLabel: cf.roundName,
  }));

  const sim = simulateFixtures(matchFixtures, world, teamStates, rng, false);

  // Update group standings
  let updatedSuperCup = updateSuperCupGroupStandings(superCup, sim.results);

  // If this is group round 6, complete group stage and populate knockout fixtures
  if (groupRound === 6) {
    updatedSuperCup = completeSuperCupGroupStage(updatedSuperCup, rng);

    // Populate QF L1 and QF L2 knockout windows with fixtures
    const qfL1Round = updatedSuperCup.knockoutRounds.find((r) => r.roundName === 'QF-L1');
    const qfL2Round = updatedSuperCup.knockoutRounds.find((r) => r.roundName === 'QF-L2');

    if (qfL1Round) {
      const qfL1Window = seasonState.calendar.find(
        (w) => w.type === 'super_cup' && !w.completed && w.label.includes('QF') && w.label.includes('首回合'),
      );
      if (qfL1Window) {
        qfL1Window.fixtures = qfL1Round.fixtures.map((cf) => applyVenuePolicy({
          id: cf.id,
          homeTeamId: cf.homeTeamId,
          awayTeamId: cf.awayTeamId,
          competitionType: 'super_cup' as const,
          competitionName: '超级杯',
          roundLabel: cf.roundName,
        }));
      }
    }
    if (qfL2Round) {
      const qfL2Window = seasonState.calendar.find(
        (w) => w.type === 'super_cup' && !w.completed && w.label.includes('QF') && w.label.includes('次回合'),
      );
      if (qfL2Window) {
        qfL2Window.fixtures = qfL2Round.fixtures.map((cf) => applyVenuePolicy({
          id: cf.id,
          homeTeamId: cf.homeTeamId,
          awayTeamId: cf.awayTeamId,
          competitionType: 'super_cup' as const,
          competitionName: '超级杯',
          roundLabel: cf.roundName,
        }));
      }
    }
  }

  window.fixtures = matchFixtures;

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    superCup: updatedSuperCup,
    windowFixtures: matchFixtures,
  };
}

export function handleSuperCup(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  superCup: SuperCupState,
): WindowResult {
  // Find the current incomplete knockout round
  const currentKOIdx = superCup.knockoutRounds.findIndex((r) => !r.completed);
  if (currentKOIdx === -1) {
    return { results: [], teamsPlayed: new Set(), teamStates, news: [] };
  }
  const currentKORound = superCup.knockoutRounds[currentKOIdx];

  const isFinal = currentKORound.roundName === 'Final';
  const isSecondLeg = currentKORound.roundName === 'QF-L2' || currentKORound.roundName === 'SF-L2';
  const firstLegRound = isSecondLeg ? superCup.knockoutRounds[currentKOIdx - 1] : undefined;
  const matchFixtures: MatchFixture[] = currentKORound.fixtures.map((cf, index) => applyVenuePolicy({
    id: cf.id,
    homeTeamId: cf.homeTeamId,
    awayTeamId: cf.awayTeamId,
    competitionType: 'super_cup' as const,
    competitionName: '超级杯',
    roundLabel: cf.roundName,
    ...(firstLegRound?.fixtures[index]?.result ? {
      firstLegResult: {
        home: firstLegRound.fixtures[index].result!.home,
        away: firstLegRound.fixtures[index].result!.away,
      },
      awayGoalsRule: superCup.awayGoalRule,
    } : {}),
  }));

  const sim = simulateFixtures(matchFixtures, world, teamStates, rng, isFinal || isSecondLeg);

  // Advance the knockout
  const updatedSuperCup = advanceSuperCupKnockout(superCup, sim.results, rng);

  // After advancing, populate the next window's fixtures if new rounds were created
  const nextKOIdx = updatedSuperCup.knockoutRounds.findIndex((r) => !r.completed);
  if (nextKOIdx !== -1) {
    const nextKORound = updatedSuperCup.knockoutRounds[nextKOIdx];
    // Find the next super_cup window that hasn't been completed yet
    const nextSCWindow = seasonState.calendar.find(
      (w) => w.type === 'super_cup' && !w.completed && w.id > window.id,
    );
    if (nextSCWindow && nextSCWindow.fixtures.length === 0) {
      nextSCWindow.fixtures = nextKORound.fixtures.map((cf) => applyVenuePolicy({
        id: cf.id,
        homeTeamId: cf.homeTeamId,
        awayTeamId: cf.awayTeamId,
        competitionType: 'super_cup' as const,
        competitionName: '超级杯',
        roundLabel: cf.roundName,
      }));
    }
  }

  window.fixtures = matchFixtures;

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    superCup: updatedSuperCup,
    windowFixtures: matchFixtures,
  };
}

export function handleRelegationPlayoff(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  league1Standings: StandingEntry[],
  league2Standings: StandingEntry[],
  league3Standings: StandingEntry[],
): WindowResult {
  const seasonNumber = seasonState.seasonNumber;
  const windowIndex = seasonState.currentWindowIndex;
  const news: NewsItem[] = [];

  const proRelResult = determinePromotionRelegation(
    league1Standings,
    league2Standings,
    league3Standings,
    seasonNumber,
  );

  const playoffFixtures = proRelResult.playoffFixtures.map(applyVenuePolicy);

  // Populate the window's fixtures for Dashboard display
  window.fixtures = playoffFixtures;

  const sim = simulateFixtures(playoffFixtures, world, teamStates, rng, true);

  // Apply playoff outcomes
  const finalProRel = applyPlayoffResults(proRelResult, sim.results);
  const directPromoted = new Set(proRelResult.promoted.map((p) => p.teamId));
  const directRelegated = new Set(proRelResult.relegated.map((r) => r.teamId));

  // League-level changes are deliberately NOT written here. Until the season is
  // settled, `teamStates[*].leagueLevel` has to keep describing the league each
  // team actually played — the standings, the honour pass, coach renewal and
  // every page still read this season. `handleSeasonEnd` applies the same
  // movement (direct + playoff, recomputed from the standings and this
  // window's results) as the first step of the settlement.
  for (const p of finalProRel.promoted) {
    const name = world.teamBases[p.teamId].name;
    const direct = directPromoted.has(p.teamId);
    news.push({
      id: createNewsId(seasonNumber, windowIndex, `promo-${p.teamId}`),
      seasonNumber,
      windowIndex,
      type: 'promotion',
      title: direct ? `${name} 直接升级!` : `${name} 附加赛升级成功!`,
      description: direct
        ? `${name} 凭联赛排名直接升入${getLeagueName(p.to)}。`
        : `${name} 在升降级附加赛中获胜，从${getLeagueName(p.from)}升入${getLeagueName(p.to)}。`,
    });
  }
  for (const r of finalProRel.relegated) {
    const name = world.teamBases[r.teamId].name;
    const direct = directRelegated.has(r.teamId);
    news.push({
      id: createNewsId(seasonNumber, windowIndex, `releg-${r.teamId}`),
      seasonNumber,
      windowIndex,
      type: 'relegation',
      title: direct ? `${name} 直接降级` : `${name} 附加赛降级`,
      description: direct
        ? `${name} 凭联赛排名降入${getLeagueName(r.to)}。`
        : `${name} 在升降级附加赛中失利，从${getLeagueName(r.from)}降入${getLeagueName(r.to)}。`,
    });
  }

  window.fixtures = playoffFixtures;

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news,
    windowFixtures: playoffFixtures,
  };
}

export function handleWorldCupGroup(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  worldCup: WorldCupState,
): WindowResult {
  // Determine which group round this is
  const completedWCGroupWindows = seasonState.calendar.filter(
    (w) => w.type === 'world_cup_group' && w.completed,
  ).length;
  const groupRound = completedWCGroupWindows + 1;

  // World cup groups have the same shape as super cup groups, but we extract
  // fixtures directly from worldCup.groups below — no need to massage state.
  const wcGroupFixtures: CupFixture[] = [];
  for (const group of worldCup.groups) {
    for (const fixture of group.fixtures) {
      if (fixture.round === groupRound) {
        wcGroupFixtures.push(fixture);
      }
    }
  }

  const matchFixtures: MatchFixture[] = wcGroupFixtures.map((cf) => applyVenuePolicy({
    id: cf.id,
    homeTeamId: cf.homeTeamId,
    awayTeamId: cf.awayTeamId,
    competitionType: 'world_cup_group' as const,
    competitionName: '环球冠军杯',
    roundLabel: cf.roundName,
    ...(cf.tournamentHostTeamId ? { tournamentHostTeamId: cf.tournamentHostTeamId } : {}),
  }));

  const sim = simulateFixtures(matchFixtures, world, teamStates, rng, false);

  let updatedWorldCup = updateWorldCupGroupStandings(worldCup, sim.results);

  // Three neutral single-round-robin matchdays complete the group stage.
  if (groupRound === worldCupConfig.groupRounds) {
    updatedWorldCup = completeWorldCupGroupStage(updatedWorldCup, rng);

    // Populate next world_cup knockout window with R16 fixtures
    const r16Round = updatedWorldCup.knockoutRounds.find((r) => r.roundName === 'R16');
    if (r16Round) {
      const nextWCWindow = seasonState.calendar.find(
        (w) => w.type === 'world_cup' && !w.completed,
      );
      if (nextWCWindow) {
        nextWCWindow.fixtures = r16Round.fixtures.map((cf) => applyVenuePolicy({
          id: cf.id,
          homeTeamId: cf.homeTeamId,
          awayTeamId: cf.awayTeamId,
          competitionType: 'world_cup' as const,
          competitionName: '环球冠军杯',
          roundLabel: cf.roundName,
          ...(cf.tournamentHostTeamId ? { tournamentHostTeamId: cf.tournamentHostTeamId } : {}),
        }));
      }
    }
  }

  window.fixtures = matchFixtures;

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    worldCup: updatedWorldCup,
    windowFixtures: matchFixtures,
  };
}

export function handleWorldCup(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  worldCup: WorldCupState,
): WindowResult {
  const currentKOIdx = worldCup.knockoutRounds.findIndex((r) => !r.completed);
  if (currentKOIdx === -1) {
    return { results: [], teamsPlayed: new Set(), teamStates, news: [] };
  }
  const currentKORound = worldCup.knockoutRounds[currentKOIdx];

  const matchFixtures: MatchFixture[] = currentKORound.fixtures.map((cf) => applyVenuePolicy({
    id: cf.id,
    homeTeamId: cf.homeTeamId,
    awayTeamId: cf.awayTeamId,
    competitionType: 'world_cup' as const,
    competitionName: '环球冠军杯',
    roundLabel: cf.roundName,
    ...(cf.tournamentHostTeamId ? { tournamentHostTeamId: cf.tournamentHostTeamId } : {}),
  }));

  const sim = simulateFixtures(matchFixtures, world, teamStates, rng, true);

  const updatedWorldCup = advanceWorldCupKnockout(worldCup, sim.results, rng);

  // Populate next knockout window if available
  const nextKOIdx = updatedWorldCup.knockoutRounds.findIndex((r) => !r.completed);
  if (nextKOIdx !== -1) {
    const nextKORound = updatedWorldCup.knockoutRounds[nextKOIdx];
    const nextWCWindow = seasonState.calendar.find(
      (w) => w.type === 'world_cup' && !w.completed && w.id > window.id,
    );
    if (nextWCWindow && nextWCWindow.fixtures.length === 0) {
      nextWCWindow.fixtures = nextKORound.fixtures.map((cf) => applyVenuePolicy({
        id: cf.id,
        homeTeamId: cf.homeTeamId,
        awayTeamId: cf.awayTeamId,
        competitionType: 'world_cup' as const,
        competitionName: '环球冠军杯',
        roundLabel: cf.roundName,
        ...(cf.tournamentHostTeamId ? { tournamentHostTeamId: cf.tournamentHostTeamId } : {}),
      }));
    }
  }

  window.fixtures = matchFixtures;

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    worldCup: updatedWorldCup,
    windowFixtures: matchFixtures,
  };
}

// ── Dispatcher ──────────────────────────────────────────────────────

/**
 * Continental cup window — advances all three continental cups (大陆/南洲/东洲)
 * in parallel. Cups are disjoint by team so a single window can play matches
 * across all three without conflict.
 *
 * All active cups play in parallel. Every region has three group windows;
 * Southern/Eastern then play SF and Final while Mainland plays QF, SF, Final.
 */
export function handleContinentalCup(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  continentalCups: GameWorld['continentalCups'],
): WindowResult {
  // Collect this round's fixtures across all three cups (those that still have an active round)
  const allCupFixtures: { cup: ContinentalCupState; fixtures: CupFixture[] }[] = [];
  for (const key of ['mainland_cup', 'southern_cup', 'eastern_cup'] as const) {
    const cup = continentalCups[key];
    if (!cup || cup.completed) continue;
    const fixtures = getContinentalCupCurrentFixtures(cup);
    if (fixtures.length > 0) {
      allCupFixtures.push({ cup, fixtures });
    }
  }

  if (allCupFixtures.length === 0) {
    // Nothing to play (e.g. all cups completed) — mark window done with no
    // matches. This also covers the (illegal) case of even-season pollution.
    window.fixtures = [];
    return { results: [], teamsPlayed: new Set(), teamStates, news: [] };
  }

  // Build one neutral-venue fixture list across the disjoint regional cups.
  const matchFixtures = collectContinentalCupMatchFixtures(continentalCups);

  const isKnockout = allCupFixtures.every(({ cup }) => cup.groupStageCompleted);
  const sim = simulateFixtures(matchFixtures, world, teamStates, rng, isKnockout);

  // Group results by cup and advance each cup independently
  const updatedCups: GameWorld['continentalCups'] = { ...continentalCups };
  for (const { cup, fixtures } of allCupFixtures) {
    const ids = new Set(fixtures.map((f) => f.id));
    const cupResults = sim.results.filter((r) => ids.has(r.fixtureId));
    const advanced = advanceContinentalCup(cup, cupResults);
    if (cup.type === 'mainland_cup') updatedCups.mainland_cup = advanced;
    else if (cup.type === 'southern_cup') updatedCups.southern_cup = advanced;
    else if (cup.type === 'eastern_cup') updatedCups.eastern_cup = advanced;
  }

  window.fixtures = matchFixtures;

  // Pre-fill the next continental window so the upcoming matchday is visible
  // before it is advanced; an empty window reads as "本阶段无比赛安排" and
  // offers no focus match to watch.
  prefillContinentalCupWindow(seasonState.calendar, updatedCups, window.id);

  return {
    results: sim.results,
    teamsPlayed: sim.teamsPlayed,
    teamStates: sim.teamStates,
    news: [],
    continentalCups: updatedCups,
    windowFixtures: matchFixtures,
  };
}

/**
 * Dispatch the current window to the appropriate handler based on window.type.
 */
export function dispatchWindow(
  world: GameWorld,
  window: CalendarWindow,
  teamStates: Record<string, TeamState>,
  seasonState: SeasonState,
  rng: SeededRNG,
  league1Standings: StandingEntry[],
  league2Standings: StandingEntry[],
  league3Standings: StandingEntry[],
  leagueCup: CupState,
  superCup: SuperCupState,
  worldCup: WorldCupState | null,
  continentalCups: GameWorld['continentalCups'],
): WindowResult {
  switch (window.type) {
    case 'league':
      return handleLeague(world, window, teamStates, seasonState, rng, league1Standings, league2Standings, league3Standings);
    case 'league_cup':
      return handleLeagueCup(world, window, teamStates, seasonState, rng, leagueCup);
    case 'super_cup_group':
      return handleSuperCupGroup(world, window, teamStates, seasonState, rng, superCup);
    case 'super_cup':
      return handleSuperCup(world, window, teamStates, seasonState, rng, superCup);
    case 'continental_cup':
      return handleContinentalCup(world, window, teamStates, seasonState, rng, continentalCups);
    case 'relegation_playoff':
      return handleRelegationPlayoff(world, window, teamStates, seasonState, rng, league1Standings, league2Standings, league3Standings);
    case 'world_cup_group':
      if (!worldCup) return { results: [], teamsPlayed: new Set(), teamStates, news: [] };
      return handleWorldCupGroup(world, window, teamStates, seasonState, rng, worldCup);
    case 'world_cup':
      if (!worldCup) return { results: [], teamsPlayed: new Set(), teamStates, news: [] };
      return handleWorldCup(world, window, teamStates, seasonState, rng, worldCup);
    default:
      return { results: [], teamsPlayed: new Set(), teamStates, news: [] };
  }
}

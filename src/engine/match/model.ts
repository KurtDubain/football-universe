import { BALANCE } from '../../config/balance';
import { getDerbyBoost, isDerby } from '../../config/derbies';
import type { CoachBase, CoachFormation, MatchTacticsSnapshot } from '../../types/coach';
import type { CompetitionType, MatchFactor, MatchFixture } from '../../types/match';
import type { Player } from '../../types/player';
import type { TeamBase, TeamState } from '../../types/team';
import { selectMatchday } from '../players/injuries';
import { coachTeamFit } from '../coaches/team-identity';
import { computePlayerBoostReport, computePlayerBoosts, type PlayerBoosts } from '../players/player-boosts';
import { selectStartingEleven } from './participation';
import { poissonProbability } from './poisson';

export interface AdjustedStrengths {
  attack: number;
  midfield: number;
  defense: number;
}

export interface MatchModelInput {
  homeTeam: TeamBase;
  awayTeam: TeamBase;
  homeState: TeamState;
  awayState: TeamState;
  homeCoach: CoachBase | null;
  awayCoach: CoachBase | null;
  fixture: Pick<MatchFixture, 'homeTeamId' | 'awayTeamId' | 'competitionType' | 'isNeutralVenue' | 'tournamentHostTeamId'>;
  homeBoosts?: PlayerBoosts;
  awayBoosts?: PlayerBoosts;
  homeAbsenceLoss?: PlayerBoosts;
  awayAbsenceLoss?: PlayerBoosts;
  homeTactics?: MatchTacticsSnapshot;
  awayTactics?: MatchTacticsSnapshot;
}

export interface MatchModel {
  home: AdjustedStrengths;
  away: AdjustedStrengths;
  midfieldDominance: number;
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  factors: MatchFactor[];
}

export interface MatchForecastSnapshot {
  homeWinPct: number;
  drawPct: number;
  awayWinPct: number;
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  factors: MatchFactor[];
}

export interface MatchdayModelReport {
  boosts: PlayerBoosts;
  absenceLoss: PlayerBoosts;
}

export function computeMatchdayPlayerBoosts(
  squad: Player[] | undefined,
  globalWindowIdx: number,
  formation: CoachFormation = '4-3-3',
): PlayerBoosts {
  const selection = selectMatchday(squad, globalWindowIdx, formation);
  const starters = selection
    ? selectStartingEleven(selection.players, selection.unavailablePlayerIds, formation)
    : undefined;
  return computePlayerBoosts(starters, globalWindowIdx, formation);
}

export function computeMatchdayModelReport(
  squad: Player[] | undefined,
  globalWindowIdx: number,
  formation: CoachFormation = '4-3-3',
): MatchdayModelReport {
  return {
    boosts: computeMatchdayPlayerBoosts(squad, globalWindowIdx, formation),
    absenceLoss: computePlayerBoostReport(squad, globalWindowIdx, formation).absenceLoss,
  };
}

export function outcomeProbabilities(
  homeExpectedGoals: number,
  awayExpectedGoals: number,
): Pick<MatchForecastSnapshot, 'homeWinPct' | 'drawPct' | 'awayWinPct'> {
  let home = 0;
  let draw = 0;
  let away = 0;
  for (let homeGoals = 0; homeGoals <= 12; homeGoals++) {
    const homeProbability = poissonProbability(homeGoals, homeExpectedGoals);
    for (let awayGoals = 0; awayGoals <= 12; awayGoals++) {
      const probability = homeProbability * poissonProbability(awayGoals, awayExpectedGoals);
      if (homeGoals > awayGoals) home += probability;
      else if (homeGoals < awayGoals) away += probability;
      else draw += probability;
    }
  }

  const total = home + draw + away;
  const homeWinPct = Math.round((home / total) * 100);
  const awayWinPct = Math.round((away / total) * 100);
  return { homeWinPct, drawPct: 100 - homeWinPct - awayWinPct, awayWinPct };
}

export function forecastFromModel(model: MatchModel): MatchForecastSnapshot {
  return {
    ...outcomeProbabilities(model.homeExpectedGoals, model.awayExpectedGoals),
    homeExpectedGoals: model.homeExpectedGoals,
    awayExpectedGoals: model.awayExpectedGoals,
    factors: model.factors,
  };
}

interface RankedMatchFactor extends MatchFactor {
  category: 'strength' | 'availability' | 'condition' | 'context' | 'coach' | 'tactics';
  rank: number;
}

function averageBoost(boosts: PlayerBoosts | undefined): number {
  if (!boosts) return 0;
  return (boosts.attack + boosts.midfield + boosts.defense) / 3;
}

function factorImportance(rank: number): 1 | 2 | 3 {
  if (rank >= 8) return 3;
  if (rank >= 4) return 2;
  return 1;
}

function buildMatchFactors(input: MatchModelInput): MatchFactor[] {
  const {
    homeTeam, awayTeam, homeState, awayState, homeCoach, awayCoach, fixture,
    homeBoosts, awayBoosts, homeAbsenceLoss, awayAbsenceLoss, homeTactics, awayTactics,
  } = input;
  const candidates: RankedMatchFactor[] = [];
  const addComparison = (
    source: MatchFactor['source'],
    category: RankedMatchFactor['category'],
    homeValue: number,
    awayValue: number,
    threshold: number,
    rankScale: number,
    label: (side: 'home' | 'away') => string,
    detail: (side: 'home' | 'away', gap: number) => string,
  ) => {
    const gap = Math.abs(homeValue - awayValue);
    if (gap < threshold) return;
    const side = homeValue > awayValue ? 'home' : 'away';
    const rank = gap * rankScale;
    candidates.push({
      source,
      category,
      beneficiary: side,
      direction: 'positive',
      importance: factorImportance(rank),
      label: label(side),
      detail: detail(side, gap),
      evidenceValue: Math.round(gap),
      rank,
    });
  };

  addComparison(
    'team_strength', 'strength', homeTeam.overall, awayTeam.overall, 4, 0.65,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}整体实力占优`,
    (side, gap) => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}的基础能力高出约${Math.round(gap)}档。`,
  );
  addComparison(
    'available_squad', 'strength', averageBoost(homeBoosts), averageBoost(awayBoosts), 0.8, 2.4,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}可用阵容更强`,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}本场可用首发带来的增益更明显。`,
  );

  const homeLoss = averageBoost(homeAbsenceLoss);
  const awayLoss = averageBoost(awayAbsenceLoss);
  const largerLoss = Math.max(homeLoss, awayLoss);
  if (largerLoss >= 0.6 && Math.abs(homeLoss - awayLoss) >= 0.3) {
    const side = homeLoss > awayLoss ? 'home' : 'away';
    const team = side === 'home' ? homeTeam : awayTeam;
    const rank = largerLoss * 3;
    candidates.push({
      source: 'absences', category: 'availability', beneficiary: side, direction: 'negative',
      importance: factorImportance(rank), label: `${team.shortName}伤停折损`,
      detail: `${team.shortName}缺少可用球员，阵容质量受到可感知影响。`,
      evidenceValue: Math.round(largerLoss * 10), rank,
    });
  }

  addComparison(
    'morale', 'condition', homeState.morale, awayState.morale, 8, 0.45,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}士气更盛`,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}以更积极的球队状态进入比赛。`,
  );
  addComparison(
    'momentum', 'condition', homeState.momentum, awayState.momentum, 2, 1.7,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}势头更好`,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}近期比赛走势更强。`,
  );
  addComparison(
    'fatigue', 'condition', 100 - homeState.fatigue, 100 - awayState.fatigue, 10, 0.4,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}体能占优`,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}赛前疲劳负担更低。`,
  );

  if (!fixture.isNeutralVenue) {
    candidates.push({
      source: 'home_advantage', category: 'context', beneficiary: 'home', direction: 'positive',
      importance: 1, label: `${homeTeam.shortName}主场作战`, detail: '主场环境为主队提供稳定但有限的增益。',
      evidenceValue: Math.round(BALANCE.HOME_ADVANTAGE * 100), rank: 2.5,
    });
  }

  const isWorldCup = fixture.competitionType === 'world_cup'
    || fixture.competitionType === 'world_cup_group';
  const hostSide = isWorldCup && fixture.tournamentHostTeamId === fixture.homeTeamId
    ? 'home'
    : isWorldCup && fixture.tournamentHostTeamId === fixture.awayTeamId
      ? 'away'
      : null;
  if (hostSide) {
    const team = hostSide === 'home' ? homeTeam : awayTeam;
    candidates.push({
      source: 'world_cup_host', category: 'context', beneficiary: hostSide, direction: 'positive',
      importance: 2, label: `${team.shortName}东道主氛围`,
      detail: `${team.shortName}获得世界杯东道主的现场支持；赛事仍按中立场处理，不叠加常规主场优势。`,
      evidenceValue: Math.round(BALANCE.WORLD_CUP_HOST_ADVANTAGE * 100), rank: 4.2,
    });
  }

  const coachValue = (coach: CoachBase | null) => coach
    ? (coach.attackBuff + coach.defenseBuff) * BALANCE.COACH_BUFF_WEIGHT / 2
    : 0;
  addComparison(
    'coach', 'coach', coachValue(homeCoach), coachValue(awayCoach), 0.8, 2,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练加成占优`,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练的攻防增益更适合本场。`,
  );
  const competitionBuff = (coach: CoachBase | null) => coach
    ? (isCup(fixture.competitionType) ? coach.cupBuff : coach.leagueBuff)
    : 0;
  addComparison(
    'competition_fit', 'coach', competitionBuff(homeCoach), competitionBuff(awayCoach), 2, 1.2,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}赛事适性更佳`,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练在此类赛事中的适性更突出。`,
  );
  if (isCup(fixture.competitionType)) {
    addComparison(
      'coach_execution', 'coach',
      executionEdgeFor(homeTactics, true), executionEdgeFor(awayTactics, true), 0.5, 2.4,
      side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练临场指挥更老练`,
      (side, gap) => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练在杯赛里的战术执行更到位，三条线合计多出约 ${gap.toFixed(1)} 分。`,
    );
  }
  addComparison(
    'coach_fit', 'coach',
    styleFitEdgeFor(homeTeam, homeCoach), styleFitEdgeFor(awayTeam, awayCoach), 0.5, 1.6,
    side => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练风格更贴合球队`,
    (side, gap) => `${side === 'home' ? homeTeam.shortName : awayTeam.shortName}教练的战术风格与球队三条线的偏科更契合，攻防各多出约 ${gap.toFixed(1)} 分。`,
  );

  const tacticalEdgeSide = homeTactics?.tags.includes('对位占优')
    ? 'home'
    : awayTactics?.tags.includes('对位占优')
      ? 'away'
      : null;
  if (tacticalEdgeSide) {
    const team = tacticalEdgeSide === 'home' ? homeTeam : awayTeam;
    candidates.push({
      source: 'tactical_matchup', category: 'tactics', beneficiary: tacticalEdgeSide, direction: 'positive',
      importance: 1, label: `${team.shortName}战术对位稍占上风`,
      detail: `${team.shortName}的阵型宽度、压迫与转换方式更适合这组对位。`,
      evidenceValue: 1, rank: 3.8,
    });
  } else {
    const responseSide = homeTactics?.reason === 'underdog_response'
      ? 'home'
      : awayTactics?.reason === 'underdog_response'
        ? 'away'
        : null;
    if (responseSide) {
      const team = responseSide === 'home' ? homeTeam : awayTeam;
      const tactics = responseSide === 'home' ? homeTactics : awayTactics;
      candidates.push({
        source: 'tactics', category: 'tactics', beneficiary: responseSide, direction: 'positive',
        importance: 1, label: `${team.shortName}主动调整`,
        detail: `${team.shortName}选择${tactics?.approach === 'low_block' ? '低位防守' : '快速反击'}应对实力差距。`,
        evidenceValue: Math.round(Math.abs(homeTeam.overall - awayTeam.overall)), rank: 3.4,
      });
    }
  }

  const derbyBases = { [homeTeam.id]: homeTeam, [awayTeam.id]: awayTeam } as Record<string, TeamBase>;
  if (isDerby(homeTeam.id, awayTeam.id, derbyBases)) {
    const derbyBoost = getDerbyBoost(homeTeam.id, awayTeam.id, derbyBases);
    candidates.push({
      source: 'derby', category: 'context', beneficiary: 'both', direction: 'positive',
      importance: factorImportance(derbyBoost), label: '德比强度',
      detail: '宿敌相遇让双方进攻投入和比赛波动同步上升。',
      evidenceValue: Math.round(derbyBoost), rank: derbyBoost,
    });
  }

  const rankedCandidates = candidates.sort((a, b) => b.rank - a.rank || a.source.localeCompare(b.source));
  // A tournament host modifier is small by design, but unlike generic form or
  // strength comparisons it is otherwise invisible to the player. Pin it into
  // the bounded explanation set so the fixture never applies an unexplained 4%.
  const pinnedHostFactor = rankedCandidates.find(factor => factor.source === 'world_cup_host');
  const selected: RankedMatchFactor[] = pinnedHostFactor ? [pinnedHostFactor] : [];
  for (const factor of rankedCandidates) {
    if (selected.some(item => item.source === factor.source)) continue;
    if (selected.some(item => item.category === factor.category)) continue;
    selected.push(factor);
    if (selected.length === 3) break;
  }
  return selected.map(factor => ({
    source: factor.source,
    beneficiary: factor.beneficiary,
    direction: factor.direction,
    importance: factor.importance,
    label: factor.label,
    detail: factor.detail,
    evidenceValue: factor.evidenceValue,
  }));
}

/**
 * C7 — the execution band on a tactics snapshot only bites in cup fixtures.
 * League matches get 0, so a high-rated coach cannot compound an edge across
 * a whole domestic campaign; inside a cup it moves all three lines, up for
 * `elite` and down for `developing`. `isCup` covers league cup, super cup,
 * world cup and continental cup — the same set `cupBuff` applies to, which is
 * why the two stack. Super-cup and world-cup group stages carry their own
 * competition types and are therefore outside it; continental group fixtures
 * share the knockout type and are inside it.
 */
function executionEdgeFor(
  tactics: MatchTacticsSnapshot | undefined,
  knockout: boolean,
): number {
  if (!knockout || !tactics) return 0;
  return BALANCE.COACH_KNOCKOUT_EXECUTION_EDGE[tactics.execution];
}

/**
 * C8 — style fit moves attack and defence (the two lines a coach's buffs
 * touch) by a whole-step fit scaled to `COACH_STYLE_FIT_EDGE`. Unlike the
 * knockout execution band this applies in every competition.
 */
function styleFitEdgeFor(team: TeamBase, coach: CoachBase | null): number {
  return (coachTeamFit(team, coach) * BALANCE.COACH_STYLE_FIT_EDGE) / 2;
}

function adjustedStrengths(
  team: TeamBase,
  state: TeamState,
  coach: CoachBase | null,
  isHome: boolean,
  playerBoosts?: PlayerBoosts,
  tactics?: MatchTacticsSnapshot,
  executionEdge = 0,
  styleFitEdge = 0,
): AdjustedStrengths {
  const homeBonus = isHome ? BALANCE.HOME_ADVANTAGE * 100 : 0;
  const homeSmallBonus = isHome ? 3 : 0;
  const coachAttackBuff = coach ? coach.attackBuff * BALANCE.COACH_BUFF_WEIGHT : 0;
  const coachDefenseBuff = coach ? coach.defenseBuff * BALANCE.COACH_BUFF_WEIGHT : 0;

  return {
    attack: Math.max(
      20,
      team.attack
        + coachAttackBuff
        + (playerBoosts?.attack ?? 0)
        + (tactics?.attackDelta ?? 0)
        + executionEdge
        + styleFitEdge
        + homeBonus
        + state.momentum * 1.5
        - state.fatigue * 0.15
        + (state.morale - 60) * 0.12,
    ),
    midfield: Math.max(
      20,
      team.midfield
        + (playerBoosts?.midfield ?? 0)
        + (tactics?.midfieldDelta ?? 0)
        + executionEdge
        + homeSmallBonus
        + state.momentum
        - state.fatigue * 0.08,
    ),
    defense: Math.max(
      20,
      team.defense
        + coachDefenseBuff
        + (playerBoosts?.defense ?? 0)
        + (tactics?.defenseDelta ?? 0)
        + executionEdge
        + styleFitEdge
        + homeSmallBonus
        - state.fatigue * 0.1
        + team.stability * 0.1,
    ),
  };
}

function isCup(type: CompetitionType): boolean {
  return type === 'league_cup'
    || type === 'super_cup'
    || type === 'world_cup'
    || type === 'continental_cup';
}

export function expectedGoals(
  attackStrength: number,
  defenseStrength: number,
  midfieldDominance: number,
  coach: CoachBase | null,
  competitionType: CompetitionType,
  noiseMultiplier = 1,
): number {
  const attackWeight = 0.6 + midfieldDominance * 0.4;
  const defenseWeight = 0.8 + (1 - midfieldDominance) * 0.2;
  const midfieldEdge = attackWeight / defenseWeight;
  // Strength enters as a difference, not a ratio, so a fixed rating gap is
  // worth the same at every level. The old attack/defense ratio bought less
  // and less advantage as clubs got stronger, which is why the top flight
  // correlated with squad strength at 0.15 while the third tier hit 0.60.
  const strengthEdge = BALANCE.STRENGTH_EDGE_MAX
    * Math.tanh((attackStrength - defenseStrength) / BALANCE.STRENGTH_EDGE_SCALE);
  let goals = BALANCE.BASE_GOAL_RATE * midfieldEdge * (1 + strengthEdge);

  // Keep modifier order aligned with the simulator's established seeded path.
  goals *= noiseMultiplier;
  if (coach) {
    goals *= 1 + (isCup(competitionType) ? coach.cupBuff : coach.leagueBuff) * 0.01;
  }
  return Math.max(0.2, Math.min(5, goals));
}

export function calculateMatchModel(input: MatchModelInput): MatchModel {
  const {
    homeTeam, awayTeam, homeState, awayState, homeCoach, awayCoach,
    fixture, homeBoosts, awayBoosts, homeTactics, awayTactics,
  } = input;
  const neutral = !!fixture.isNeutralVenue;
  const knockout = isCup(fixture.competitionType);
  const home = adjustedStrengths(
    homeTeam, homeState, homeCoach, !neutral, homeBoosts, homeTactics,
    executionEdgeFor(homeTactics, knockout),
    styleFitEdgeFor(homeTeam, homeCoach),
  );
  const away = adjustedStrengths(
    awayTeam, awayState, awayCoach, false, awayBoosts, awayTactics,
    executionEdgeFor(awayTactics, knockout),
    styleFitEdgeFor(awayTeam, awayCoach),
  );
  const isWorldCup = fixture.competitionType === 'world_cup'
    || fixture.competitionType === 'world_cup_group';
  const hostStrengths = isWorldCup && fixture.tournamentHostTeamId === fixture.homeTeamId
    ? home
    : isWorldCup && fixture.tournamentHostTeamId === fixture.awayTeamId
      ? away
      : null;
  if (hostStrengths) {
    const multiplier = 1 + BALANCE.WORLD_CUP_HOST_ADVANTAGE;
    hostStrengths.attack *= multiplier;
    hostStrengths.midfield *= multiplier;
    hostStrengths.defense *= multiplier;
  }

  const derbyBases = { [homeTeam.id]: homeTeam, [awayTeam.id]: awayTeam } as Record<string, TeamBase>;
  if (isDerby(homeTeam.id, awayTeam.id, derbyBases)) {
    const derbyBoost = getDerbyBoost(homeTeam.id, awayTeam.id, derbyBases);
    home.attack += derbyBoost;
    away.attack += derbyBoost;
  }

  const midfieldDominance = home.midfield / (home.midfield + away.midfield);
  return {
    home,
    away,
    midfieldDominance,
    homeExpectedGoals: expectedGoals(
      home.attack, away.defense, midfieldDominance, homeCoach, fixture.competitionType,
    ),
    awayExpectedGoals: expectedGoals(
      away.attack, home.defense, 1 - midfieldDominance, awayCoach, fixture.competitionType,
    ),
    factors: buildMatchFactors(input),
  };
}

export function competitionRandomness(type: CompetitionType): number {
  return isCup(type) ? BALANCE.CUP_RANDOMNESS : BALANCE.LEAGUE_RANDOMNESS;
}

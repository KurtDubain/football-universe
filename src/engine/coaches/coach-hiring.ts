import { CoachBase, CoachState, CareerEntry } from '../../types/coach';
import { TeamBase } from '../../types/team';
import { BALANCE } from '../../config/balance';
import { SeededRNG } from '../match/rng';
import { coachTeamFit } from './team-identity';

/**
 * Find the best available coach for a team.
 * Considers:
 * - Coach rating vs team expectation match
 * - Available coaches only (isUnemployed = true)
 * - If no good coaches available, generate a "caretaker" placeholder
 * Returns the selected coach ID and creates career entry.
 */
export function hireNewCoach(
  team: TeamBase,
  availableCoaches: { base: CoachBase; state: CoachState }[],
  seasonNumber: number,
  rng: SeededRNG,
): { coachId: string; careerEntry: CareerEntry; caretakerBase?: CoachBase } {
  // Available = unemployed AND not retired. Retired coaches stay in
  // `coachStates` for historical-ref resolution but must never be re-hired.
  const unemployed = availableCoaches.filter((c) => c.state.isUnemployed && c.state.retired !== true);

  if (unemployed.length === 0) {
    // Generate a caretaker coach
    const caretakerId = `caretaker_${team.id}_s${seasonNumber}`;
    return {
      coachId: caretakerId,
      caretakerBase: createCaretakerBase(caretakerId, team),
      careerEntry: {
        teamId: team.id,
        teamName: team.name,
        fromSeason: seasonNumber,
        toSeason: null,
        fired: false,
        trophies: [],
      },
    };
  }

  // Score each available coach by fit for this team
  const scored = unemployed.map((c) => {
    const ratingFit = scoreRatingFit(c.base.rating, team.expectation);
    // C8 — clubs also reach for a coach whose style suits the line they are
    // built around. Same draw count as before, so switching the weight off
    // reproduces the old hiring sequence exactly.
    const styleFit = coachTeamFit(team, c.base) * BALANCE.COACH_STYLE_FIT_HIRING_WEIGHT;
    // Add a small random factor so ties are broken unpredictably
    const randomFactor = rng.nextFloat(-5, 5);
    return {
      coach: c,
      score: ratingFit + styleFit + randomFactor,
    };
  });

  // Sort by score descending, pick best
  scored.sort((a, b) => b.score - a.score);
  const selected = scored[0].coach;

  return {
    coachId: selected.base.id,
    careerEntry: {
      teamId: team.id,
      teamName: team.name,
      fromSeason: seasonNumber,
      toSeason: null,
      fired: false,
      trophies: [],
    },
  };
}

/**
 * Neutral placeholder profile for a caretaker appointment.
 *
 * The caretaker path used to mint a coach id with no `CoachBase` behind it, so
 * that coach was invisible in the coach centre, nameless on the team page and
 * absent from every pool that filters on `base != null`. Deterministic on
 * purpose — no draws — and every buff is 0 with a balanced style, which is what
 * a missing base already meant to the match model.
 */
export function createCaretakerBase(caretakerId: string, team: TeamBase): CoachBase {
  return {
    id: caretakerId,
    name: `${team.name}代理主帅`,
    rating: 50,
    style: 'balanced',
    attackBuff: 0,
    defenseBuff: 0,
    moraleBuff: 0,
    leagueBuff: 0,
    cupBuff: 0,
    pressureResistance: 50,
    riskBias: 0,
    stabilityBuff: 0,
    age: 45,
  };
}

/**
 * Process a coach firing: update old coach state, find new coach.
 */
export function processCoachFiring(
  teamId: string,
  firedCoachId: string,
  team: TeamBase,
  allCoaches: { base: CoachBase; state: CoachState }[],
  seasonNumber: number,
  rng: SeededRNG,
): {
  newCoachId: string;
  firedCoachUpdate: Partial<CoachState>;
  newCoachUpdate: Partial<CoachState>;
  newCareerEntry: CareerEntry;
  firedCareerUpdate: { toSeason: number; fired: boolean };
  caretakerBase?: CoachBase;
} {
  // Exclude the fired coach from available pool
  const availableCoaches = allCoaches.filter(
    (c) => c.base.id !== firedCoachId,
  );

  const { coachId: newCoachId, careerEntry: newCareerEntry, caretakerBase } = hireNewCoach(
    team,
    availableCoaches,
    seasonNumber,
    rng,
  );

  return {
    newCoachId,
    firedCoachUpdate: {
      currentTeamId: null,
      isUnemployed: true,
      unemployedSince: seasonNumber,
    },
    newCoachUpdate: {
      currentTeamId: teamId,
      isUnemployed: false,
      unemployedSince: null,
      contractEnd: seasonNumber + rng.nextInt(2, 4),
    },
    newCareerEntry,
    caretakerBase,
    firedCareerUpdate: {
      toSeason: seasonNumber,
      fired: true,
    },
  };
}

/**
 * Score how well a coach's rating fits a team's expectation level.
 * Higher score = better fit. Penalises overqualified and underqualified matches.
 *
 * Expectation 1 (low) -> ideal rating ~40-55
 * Expectation 2       -> ideal rating ~50-65
 * Expectation 3       -> ideal rating ~60-75
 * Expectation 4       -> ideal rating ~70-85
 * Expectation 5 (top) -> ideal rating ~80-95
 */
function scoreRatingFit(coachRating: number, teamExpectation: number): number {
  const idealCenter = 35 + teamExpectation * 12; // 47, 59, 71, 83, 95
  const diff = Math.abs(coachRating - idealCenter);

  // Base score from closeness to ideal (max 50, decays with distance)
  const fitScore = Math.max(0, 50 - diff * 1.5);

  // Bonus for raw quality (better coaches are always somewhat desirable)
  const qualityBonus = coachRating * 0.2;

  return fitScore + qualityBonus;
}

export const BALANCE = {
  // match simulation
  HOME_ADVANTAGE: 0.08,
  BASE_GOAL_RATE: 1.40,       // was 1.3 against the ratio form, which inflated
                              // goals for weak clubs; see STRENGTH_EDGE_* below
  CUP_RANDOMNESS: 0.25,       // cups are more volatile
  LEAGUE_RANDOMNESS: 0.10,
  MORALE_WEIGHT: 0.12,
  FATIGUE_WEIGHT: 0.15,
  MOMENTUM_WEIGHT: 0.05,
  COACH_BUFF_WEIGHT: 1.0,
  PLAYER_BOOST_WEIGHT: 1.0,   // multiplier on the player-derived squad boost (set to 0 to disable entirely)
  // ± cap per side (attack/midfield/defense). Was 15, which would now flatten
  // exactly the elite-vs-elite differences the star term exists to create.
  // 50 clears the strongest real squad in the game (the dynasty club asks for
  // 47.9 on attack at world creation), so only a fantasy all-90 XI saturates.
  PLAYER_BOOST_CAP: 50,
  // How much a rating gap is worth. The strength term used to be a plain
  // attack/defense ratio, which shrank a fixed gap as teams got stronger: a
  // five-point gap bought 0.130 expected goals at OVR 89 but 0.184 at OVR 63.
  // That made the top flight measurably more random than the third tier
  // (rank correlation 0.15 vs 0.60). tanh is odd, so the average goal rate is
  // unchanged, and it saturates so a mismatch cannot run away.
  // Slope near zero is MAX/SCALE = 0.018 per rating point, level-independent.
  // The ratio form's slope was 1/OVR: 0.0115 at OVR 87 but 0.0139 at OVR 72.
  // SCALE 30 saturated too early for the third tier, whose routine mismatches
  // run to 25 points, and cost it a third of its strength signal.
  STRENGTH_EDGE_SCALE: 45,     // rating points per unit of tanh argument
  STRENGTH_EDGE_MAX: 0.81,     // a gap can move expectancy by at most ±81%

  // post-match effects
  WIN_MORALE_BOOST: 6,
  LOSS_MORALE_DROP: 4,
  DRAW_MORALE: 2,
  MATCH_FATIGUE: 4,
  FATIGUE_RECOVERY: 6,
  BIG_WIN_MOMENTUM: 2,
  BIG_LOSS_MOMENTUM: -2,
  CUP_WIN_MORALE_BONUS: 3,    // extra morale for cup wins
  FINAL_WIN_MORALE_BONUS: 8,  // big boost for winning a final

  // coach pressure
  LOSS_PRESSURE_INCREASE: 5,
  WIN_PRESSURE_DECREASE: 4,
  DRAW_PRESSURE_INCREASE: 1,
  FIRING_THRESHOLD: 80,
  ELITE_TEAM_PRESSURE_MULT: 1.2,
  /**
   * The board does not sack anyone before this share of the team's own league
   * fixtures has been played. It used to be hard-coded at 0.2 inside
   * shouldFireCoach while the only caller passed `seasonProgress = 1`, so the
   * grace period never applied to anyone.
   */
  COACH_GRACE_PROGRESS: 0.2,
  /**
   * How hard `pressureResistance` (0-100, centred on 50) bends pressure that
   * goes up: factor = 1 - (resistance - 50) / 100 * this. 0.6 is the ±30%
   * band the design allows; resistance never touches pressure relief.
   */
  PRESSURE_RESISTANCE_SCALE: 0.6,
  /**
   * Extra pressure per consecutive-loss streak, indexed by streak length.
   * The old rule was `(n - 4) * 2` from five losses on, which is +2 at the
   * only reachable length; this ramps 3 → +1, 4 → +3, 5 → +6 instead, so a
   * collapse pushes the coach over the pressure threshold rather than firing
   * him on a hard rule. `recentForm` keeps the last five results, so index 5
   * is the longest streak the save can hold today.
   */
  LOSS_STREAK_PRESSURE: [0, 0, 0, 1, 3, 6],

  // coach buffs
  /**
   * Every newly generated coach rolls a league / cup fit from these inclusive
   * ranges, on top of the style bonus below. Before v4.92.0 only possession
   * (league) and counter (cup) coaches got anything at all — 1~2 — so a long
   * save decayed into a world where 75% of the coaches in post had no league
   * fit and 88% had no cup fit, while the seeded roster sits at a median of 5
   * for both. Existing coaches keep the values they were generated with; only
   * coaches created from now on use these ranges.
   */
  COACH_LEAGUE_BUFF_RANGE: [2, 8],
  COACH_CUP_BUFF_RANGE: [2, 7],
  /** Extra fit for the style that specialises in that competition. */
  COACH_STYLE_COMPETITION_BONUS: [1, 2],
  /**
   * Extra morale drift per point of a coach's `moraleBuff`, on top of the
   * fixed one-per-match step back toward the 65 equilibrium. `moraleBuff` never
   * moves morale by itself: it only sets how fast a team returns to
   * equilibrium, in both directions — a slump recovers sooner and a hot streak
   * cools off sooner. 0.25 puts the seeded median coach (moraleBuff 6) at 2.5
   * per match and a freshly generated one (2~6) at 1.5~2.5.
   */
  MORALE_BUFF_SCALE: 0.25,

  // world cup cycle
  WORLD_CUP_INTERVAL: 4,
  /** Separate neutral-tournament atmosphere boost for the selected host club. */
  WORLD_CUP_HOST_ADVANTAGE: 0.04,
} as const;

/**
 * Thresholds for the per-season coach-change narrative.
 *
 * Calibrated on the distribution the chronicle actually archives: the
 * season-end replacements (retirement, voluntary departure, contract expiry)
 * are part of the season record, and since v4.91.0 so is the steeper losing
 * streak, which pushes more coaches over the pressure threshold. Five seeds ×
 * 40 seasons — 195 archived seasons — give min 5 / p25 8 / median 10 / p75 12 /
 * p90 13 / max 19.
 *
 * The bands are the ones v4.90.0 was tuned to: roughly a fifth of seasons read
 * as turbulent and roughly a quarter as calm, and the middle says nothing
 * about coaching changes at all. On the v4.90.0 distribution (median 9) that
 * was >= 12 / <= 7 at 20% / 22%; the v4.91.0 pressure changes moved the whole
 * distribution up by one, so the same bands are >= 13 at 17.9% and <= 8 at
 * 28.7%.
 *
 * The original thresholds (>= 4 "turbulent", <= 2 "calm") were read off a
 * distribution that only held in-season sackings (median 4); once the
 * season-end changes were recorded they fired in almost every season.
 *
 * Re-check both numbers after any change to firing, retirement or contract
 * renewal — those move the distribution, not just the copy.
 */
export const COACH_CHANGE_TURBULENT_MIN = 13;
export const COACH_CHANGE_CALM_MAX = 8;

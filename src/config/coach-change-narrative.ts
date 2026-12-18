/**
 * Thresholds for the per-season coach-change narrative.
 *
 * Calibrated on the distribution the chronicle actually archives since the
 * season-end replacements (retirement, voluntary departure, contract expiry)
 * became part of the season record: 5 seeds × 40 seasons — 195 archived
 * seasons — gave min 2 / p25 8 / median 9 / p75 11 / p90 13 / max 15, with
 * 20% of seasons at 12 or more and 22% at 7 or fewer.
 *
 * The previous thresholds (>= 4 "turbulent", <= 2 "calm") were read off a
 * distribution that only held in-season sackings (median 4); once the
 * season-end changes were recorded they fired in almost every season.
 *
 * Re-check both numbers after any change to firing, retirement or contract
 * renewal — those move the distribution, not just the copy.
 */
export const COACH_CHANGE_TURBULENT_MIN = 12;
export const COACH_CHANGE_CALM_MAX = 7;

import type { CoachState } from '../../types/coach';

/**
 * Stable 0-2 spread for a coach id, used to stagger backfilled contract ends.
 */
function contractSpread(coachId: string): number {
  let hash = 0;
  for (let index = 0; index < coachId.length; index += 1) {
    hash = (hash * 31 + coachId.charCodeAt(index)) >>> 0;
  }
  return hash % 3;
}

/**
 * Give employed coaches with no `contractEnd` one, 1-3 seasons out.
 *
 * Saves written before seeded coaches carried a contract end keep their
 * "never expires" state forever: the expiry pass skips a coach without a
 * contract end, so they can only leave by being fired or retiring. Backfilling
 * at season end fixes those saves without touching the save schema. Pure and
 * deterministic — no draws, so an untouched world replays identically.
 *
 * Only the season-end pass calls this, which is why it lives outside
 * `coach-hiring`: that module is part of the first-screen bundle and this is
 * a legacy-save repair no session needs before the first season ends.
 */
export function backfillMissingContractEnds(
  coachStates: Record<string, CoachState>,
  seasonNumber: number,
): Record<string, CoachState> {
  let patched: Record<string, CoachState> | null = null;
  for (const [coachId, state] of Object.entries(coachStates)) {
    if (!state || state.currentTeamId == null || state.contractEnd !== undefined) continue;
    patched ??= { ...coachStates };
    patched[coachId] = {
      ...state,
      contractEnd: seasonNumber + 1 + contractSpread(coachId),
    };
  }
  return patched ?? coachStates;
}

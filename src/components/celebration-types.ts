export type CelebrationType = 'streamers' | 'confetti' | 'fireworks' | 'trophy';

/** 彩带粒子的最晚起步与最长下落时间，决定含彩带庆祝层的最短存活时长。 */
export const CONFETTI_MAX_DELAY_MS = 2000;
export const CONFETTI_MIN_DURATION_MS = 2000;
export const CONFETTI_MAX_DURATION_MS = 5000;
export const CONFETTI_MAX_LIFETIME_MS = CONFETTI_MAX_DELAY_MS + CONFETTI_MAX_DURATION_MS;

export function celebrationDuration(type: CelebrationType): number {
  // confetti / fireworks / trophy 都含彩带粒子，必须活到最后一枚落地：2s delay + 5s fall。
  if (type === 'trophy') return Math.max(5000, CONFETTI_MAX_LIFETIME_MS);
  if (type === 'fireworks') return Math.max(3600, CONFETTI_MAX_LIFETIME_MS);
  if (type === 'confetti') return CONFETTI_MAX_LIFETIME_MS;
  return 2200;
}

import type { GameWorld } from '../season/season-manager';
import type { CareerEntry } from '../../types/coach';

/**
 * 旧档补齐（记录层）：修两处「赛季末换帅」留下的记录问题。
 *
 * 1. 任期重叠。赛季末离任（退休换帅 / 功成身退 / 合同到期）时，前任的
 *    `toSeason` 与后任的 `fromSeason` 是同一个赛季号，但后任实际从下一季才
 *    带队。这里把后任的 `fromSeason` 推到 `前任 toSeason + 1`；季中解雇
 *    （`fired=true`）本来就是同季交接，不动。
 * 2. 编年史漏记。`honorHistory` 的 `coachChanges` 是在赛季末三类换帅入账之前
 *    生成的，所以旧档里只剩季中解雇。这里按 `coachCareers` 把赛季末离任补回
 *    对应赛季的 honor。
 *
 * 只用留存证据反推，不重新模拟、不消耗随机数、不新增任何字段：
 * - `coachCareers` 不在裁剪清单里，每段任期的 fromSeason / toSeason / fired 都在；
 * - `coachRetirementHistory`（最近 200 条）用来区分「退休换帅」与「合同到期」，
 *   更早的退役记录已被裁掉，只能按「合同到期」记；
 * - 「功成身退」在存档里没有独立证据（它不进 coachRetirementHistory），旧档补齐
 *   时同样记成「合同到期」；新赛季由 season-end 直接写入准确原因。
 *
 * 与 `repairLeagueHonors` 一样在读档时跑一次，幂等：第二次调用返回同一个 world。
 */
export function backfillCoachRecords(world: GameWorld): GameWorld {
  const careers = world.coachCareers ?? {};
  const timelines = buildTimelines(careers);
  const fixes = new Map<string, Map<number, CareerEntry>>();

  // ① fromSeason 语义：前任赛季末离任时，后任从下一季才带队。
  for (const slots of timelines.values()) {
    for (let i = 1; i < slots.length; i++) {
      const prev = slots[i - 1];
      const cur = slots[i];
      const prevTo = prev.entry.toSeason;
      if (prevTo === null || prev.entry.fired) continue;
      if (cur.entry.fromSeason !== prevTo) continue;
      const fixed: CareerEntry = { ...cur.entry, fromSeason: prevTo + 1 };
      cur.entry = fixed;
      const byIndex = fixes.get(cur.coachId) ?? new Map<number, CareerEntry>();
      byIndex.set(cur.index, fixed);
      fixes.set(cur.coachId, byIndex);
    }
    // 修正后重新排序：后任被推后一季，可能与后面某段任期交换先后。
    sortSlots(slots);
  }

  // ② honor 补齐：赛季末离任按 toSeason 归入对应赛季的 honor。
  const retiredKeys = new Set(
    (world.coachRetirementHistory ?? []).map(record => `${record.id}:${record.seasonRetired}`),
  );
  let honorsChanged = false;
  const nextHonors = (world.honorHistory ?? []).map((honor) => {
    const season = honor.seasonNumber;
    const seen = new Set(honor.coachChanges.map(change =>
      `${change.teamId}|${change.oldCoachId}|${change.newCoachId}`));
    const added: typeof honor.coachChanges = [];

    for (const [teamId, slots] of timelines) {
      for (let i = 0; i < slots.length - 1; i++) {
        const prev = slots[i];
        const cur = slots[i + 1];
        if (prev.entry.toSeason !== season || prev.entry.fired) continue;
        if (cur.coachId === prev.coachId) continue;
        // 后任可能是修正前的同季，也可能是修正后的下一季。
        if (cur.entry.fromSeason !== season && cur.entry.fromSeason !== season + 1) continue;
        const key = `${teamId}|${prev.coachId}|${cur.coachId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        added.push({
          teamId,
          oldCoachId: prev.coachId,
          newCoachId: cur.coachId,
          reason: retiredKeys.has(`${prev.coachId}:${season}`) ? '退休换帅' : '合同到期',
        });
      }
    }

    if (added.length === 0) return honor;
    honorsChanged = true;
    return { ...honor, coachChanges: [...honor.coachChanges, ...added] };
  });

  if (fixes.size === 0 && !honorsChanged) return world;

  const coachCareers: Record<string, CareerEntry[]> = { ...careers };
  for (const [coachId, byIndex] of fixes) {
    const list = [...(careers[coachId] ?? [])];
    for (const [index, entry] of byIndex) list[index] = entry;
    coachCareers[coachId] = list;
  }

  return {
    ...world,
    coachCareers,
    honorHistory: honorsChanged ? nextHonors : world.honorHistory,
  };
}

interface Slot {
  coachId: string;
  index: number;
  entry: CareerEntry;
}

function sortSlots(slots: Slot[]): void {
  slots.sort((a, b) =>
    a.entry.fromSeason - b.entry.fromSeason
    || (a.entry.toSeason ?? Number.MAX_SAFE_INTEGER) - (b.entry.toSeason ?? Number.MAX_SAFE_INTEGER)
    || a.coachId.localeCompare(b.coachId)
    || a.index - b.index);
}

/** 每支球队的任期时间线，按起始赛季升序。 */
function buildTimelines(careers: Record<string, CareerEntry[]>): Map<string, Slot[]> {
  const timelines = new Map<string, Slot[]>();
  for (const [coachId, entries] of Object.entries(careers)) {
    entries.forEach((entry, index) => {
      const slots = timelines.get(entry.teamId) ?? [];
      slots.push({ coachId, index, entry });
      timelines.set(entry.teamId, slots);
    });
  }
  for (const slots of timelines.values()) sortSlots(slots);
  return timelines;
}

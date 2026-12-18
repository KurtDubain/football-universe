import type { Trophy } from '../types/team';
import { getTrophyLabel } from '../utils/format';

/**
 * 俱乐部奖杯的小标签：奖杯名 + 夺冠赛季。
 *
 * `unverified` 表示这个赛季只有退役档案里的赛季号、无法用逐季数据核实，
 * 画成虚线边框，避免和逐季核实过的奖杯混为一谈。
 */
export default function ClubTrophyChip({
  trophy,
  unverified = false,
}: {
  trophy: Trophy;
  unverified?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] leading-tight ${unverified
        ? 'border-dashed border-slate-600 bg-slate-800/60 text-slate-300'
        : 'border-amber-700/40 bg-amber-900/30 text-amber-300'}`}
      title={unverified ? '该赛季只有退役档案的赛季号，无法逐季核实' : undefined}
    >
      {getTrophyLabel(trophy.type)} · S{trophy.seasonNumber}
    </span>
  );
}

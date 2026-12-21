import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { getCoachStyleLabel } from '../utils/format';
import TrophyBreakdown from '../components/TrophyBreakdown';
import { PageHeader, SegmentedControl } from '../components/ui';
import { derivePreferredFormation } from '../engine/coaches/tactics';

type SortKey = 'rating' | 'name' | 'trophies' | 'pressure';
type FilterTab = 'all' | 'employed' | 'unemployed' | 'retired';

export default function Coaches() {
  const world = useGameStore((s) => s.world);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sortBy, setSortBy] = useState<SortKey>('rating');

  if (!world) return <div className="text-slate-400">正在加载...</div>;

  // Build coach list with enriched data
  const coaches = Object.values(world.coachBases).map((base) => {
    const state = world.coachStates[base.id];
    const trophies = world.coachTrophies[base.id] ?? [];
    const career = world.coachCareers[base.id] ?? [];
    const team = state?.currentTeamId ? world.teamBases[state.currentTeamId] : null;
    const teamState = state?.currentTeamId ? world.teamStates[state.currentTeamId] : null;
    // Career entries are per stint, so two spells at the same club are two
    // entries — the row used to call that "执教 2 队".
    const clubsCoached = new Set(career.map((entry) => entry.teamId)).size;
    return { base, state, trophies, career, clubsCoached, team, teamState };
  });

  // Filter — a retired coach is flagged `isUnemployed` by the retirement
  // pipeline so they can never be re-hired; the list used to read that flag
  // alone and file them under 空闲/待业.
  const filtered = coaches.filter((c) => {
    if (filter === 'employed') return !c.state?.isUnemployed;
    if (filter === 'unemployed') return !!c.state?.isUnemployed && !c.state?.retired;
    if (filter === 'retired') return !!c.state?.retired;
    return true;
  });

  // Sort
  filtered.sort((a, b) => {
    switch (sortBy) {
      case 'rating': return b.base.rating - a.base.rating;
      case 'name': return a.base.name.localeCompare(b.base.name);
      case 'trophies': return b.trophies.length - a.trophies.length;
      case 'pressure': return (b.teamState?.coachPressure ?? -1) - (a.teamState?.coachPressure ?? -1);
      default: return 0;
    }
  });

  const employed = coaches.filter(c => !c.state?.isUnemployed);
  const unemployed = coaches.filter(c => c.state?.isUnemployed && !c.state?.retired);
  const retired = coaches.filter(c => c.state?.retired);

  // Style label colors
  const styleColor: Record<string, string> = {
    attacking: 'text-red-400 bg-red-900/30',
    defensive: 'text-blue-400 bg-blue-900/30',
    balanced: 'text-slate-300 bg-slate-700/50',
    possession: 'text-emerald-400 bg-emerald-900/30',
    counter: 'text-amber-400 bg-amber-900/30',
  };

  return (
    <div className="max-w-5xl space-y-5">
      {/* Header */}
      <PageHeader
        title="教练中心"
        description={`${employed.length} 名在职 · ${unemployed.length} 名空闲 · ${retired.length} 名已退役`}
        actions={
          <select
            aria-label="教练排序方式"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="text-xs bg-slate-800 border border-slate-700 text-slate-300 rounded-lg px-2 py-1.5 cursor-pointer"
          >
            <option value="rating">按评分</option>
            <option value="trophies">按奖杯</option>
            <option value="pressure">按压力</option>
            <option value="name">按姓名</option>
          </select>
        }
      />

      {/* Filter tabs */}
      <SegmentedControl
        value={filter}
        onChange={setFilter}
        ariaLabel="教练状态筛选"
        options={[
          { value: 'all', label: `全部 (${coaches.length})` },
          { value: 'employed', label: `在职 (${employed.length})` },
          { value: 'unemployed', label: `空闲 (${unemployed.length})` },
          { value: 'retired', label: `已退役 (${retired.length})` },
        ]}
      />

      {/* Coach list */}
      <div className="space-y-2">
        {filtered.map(({ base, state, trophies, clubsCoached, team, teamState }) => {
          const pressure = teamState?.coachPressure ?? 0;
          const pressureLabel = Math.round(pressure * 10) / 10;
          const pressureColor = pressure > 60 ? 'text-red-400' : pressure > 35 ? 'text-amber-400' : 'text-green-400';
          const ratingTier = base.rating >= 85 ? 'bg-amber-500' : base.rating >= 70 ? 'bg-blue-500' : base.rating >= 55 ? 'bg-slate-500' : 'bg-slate-600';

          return (
            <Link
              key={base.id}
              to={`/coach/${base.id}`}
              className="block overflow-hidden bg-slate-800 rounded-xl border border-slate-700/60 hover:border-slate-600 transition-all hover-lift"
            >
              <div className="p-3 sm:p-4 flex items-center gap-3 sm:gap-4">
                {/* Rating badge */}
                <div className={`w-10 h-10 sm:w-11 sm:h-11 ${ratingTier} rounded-xl flex items-center justify-center shrink-0`}>
                  <span className="text-white font-bold text-xs sm:text-sm">{base.rating}</span>
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-slate-100" title={base.name}>{base.name}</span>
                    <span className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded ${styleColor[base.style] ?? 'bg-slate-700 text-slate-400'}`}>
                      {getCoachStyleLabel(base.style)}
                    </span>
                    {state?.retired ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-900/50 text-amber-300">已退役</span>
                    ) : state?.isUnemployed ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-900/40 text-red-400">空闲</span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-xs text-slate-500">
                    {team ? (
                      <span className="flex min-w-0 items-center gap-1 truncate" title={team.name}>
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: team.color }} />
                        {team.name}
                      </span>
                    ) : state?.retired ? (
                      <span>已退役</span>
                    ) : (
                      <span>待业中{state?.unemployedSince != null ? ` (自S${state.unemployedSince})` : ''}</span>
                    )}
                    {clubsCoached > 1 && (
                      <span>执教 {clubsCoached} 队</span>
                    )}
                    <span className="shrink-0 font-mono text-amber-300/80">
                      {derivePreferredFormation(base)}
                    </span>
                  </div>
                  {/* Trophy breakdown — only if any */}
                  {trophies.length > 0 && (
                    <div className="mt-1.5">
                      <TrophyBreakdown trophies={trophies} />
                    </div>
                  )}
                </div>

                {/* Buffs mini-display */}
                <div className="hidden md:flex items-center gap-3 shrink-0 text-xs">
                  <div className="text-center">
                    <div className="text-slate-500">攻</div>
                    <div className={base.attackBuff > 0 ? 'text-green-400' : base.attackBuff < 0 ? 'text-red-400' : 'text-slate-400'}>
                      {base.attackBuff > 0 ? '+' : ''}{base.attackBuff}
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-slate-500">防</div>
                    <div className={base.defenseBuff > 0 ? 'text-green-400' : base.defenseBuff < 0 ? 'text-red-400' : 'text-slate-400'}>
                      {base.defenseBuff > 0 ? '+' : ''}{base.defenseBuff}
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-slate-500">联赛</div>
                    <div className="text-slate-300">+{base.leagueBuff}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-slate-500">杯赛</div>
                    <div className="text-slate-300">+{base.cupBuff}</div>
                  </div>
                </div>

                {/* Pressure / status */}
                <div className="shrink-0 text-right w-16">
                  {team && teamState ? (
                    <div>
                      <div className={`text-sm font-bold ${pressureColor}`}>{pressureLabel}</div>
                      <div className="text-[10px] text-slate-500">压力</div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600">--</div>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-8 text-slate-500">无匹配教练</div>
      )}
    </div>
  );
}

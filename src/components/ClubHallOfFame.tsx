import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { Icon } from './Icon';
import InfoHint from './InfoHint';
import ClubTrophyChip from './ClubTrophyChip';
import { POSITION_CHIP, POSITION_CHIP_BASE } from './position-chip';
import {
  CLUB_HONOR_LIMITS,
  clubCoachTenures,
  clubLegendPlayers,
  type ClubCoachTenure,
  type ClubLegendPlayer,
} from '../engine/honors/club-honors';
import type { PlayerPosition } from '../types/player';

/** 默认只列前这么多位功勋球员，其余折叠，避免长列表把页面撑成表格。 */
const PLAYER_PREVIEW_COUNT = 12;

const posLabel: Record<PlayerPosition, string> = { GK: '门将', DF: '后卫', MF: '中场', FW: '前锋' };

function seasonSpan(seasons: number[]): string {
  if (seasons.length === 0) return '—';
  const first = seasons[0];
  const last = seasons[seasons.length - 1];
  return first === last ? `S${first}` : `S${first}–S${last}`;
}

/**
 * 球队名人堂：在本队拿过奖的教练，以及随本队拿过奖的球员。
 *
 * 全部由现有存档字段即时推导，不新增任何持久化数据；入选标准写在标题旁，
 * 存档裁剪造成的边界收进问号说明里。
 */
export default function ClubHallOfFame({ teamId }: { teamId: string }) {
  const world = useGameStore((state) => state.world);
  const [showAllPlayers, setShowAllPlayers] = useState(false);

  const { coaches, players } = useMemo(() => {
    if (!world) return { coaches: [] as ClubCoachTenure[], players: [] as ClubLegendPlayer[] };
    return {
      coaches: clubCoachTenures(world, teamId).filter(tenure => tenure.trophies.length > 0),
      players: clubLegendPlayers(world, teamId).filter(player => player.trophies.length > 0),
    };
  }, [world, teamId]);

  if (!world) return null;

  const visiblePlayers = showAllPlayers ? players : players.slice(0, PLAYER_PREVIEW_COUNT);

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-4" aria-labelledby="club-hall-coaches">
        <div className="mb-3 flex items-center gap-2">
          <h3 id="club-hall-coaches" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200">
            <Icon name="tie" size={15} className="text-amber-400" /> 名帅 ({coaches.length})
          </h3>
          <InfoHint label="名帅榜的数据说明">
            入选标准：执教本队期间拿过奖杯，按奖杯数排序。
            <br />
            教练履历与奖杯全历史保存，没有裁剪。
            <br />
            教练在本队的胜负数据只在「历史」页的赛季记录里，每队保留最近 {CLUB_HONOR_LIMITS.teamRecordSeasons} 季。
          </InfoHint>
        </div>
        {coaches.length === 0 ? (
          <p className="text-sm text-slate-500">本队还没有教练拿过奖杯。</p>
        ) : (
          <ul className="divide-y divide-slate-700/40">
            {coaches.map((tenure) => (
              <li key={`${tenure.coachId}:${tenure.fromSeason}`} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link to={`/coach/${tenure.coachId}`} className="text-sm font-medium text-slate-100 hover:text-blue-300">
                    {tenure.coachName}
                  </Link>
                  {tenure.rating !== null && <span className="text-xs text-slate-500">评分 {tenure.rating}</span>}
                  <span className="text-xs text-slate-400">
                    S{tenure.fromSeason}–{tenure.toSeason === null ? '至今' : `S${tenure.toSeason}`} · {tenure.seasons} 季
                  </span>
                  {tenure.isCurrent && <span className="rounded bg-emerald-900/40 px-1.5 py-0.5 text-[10px] text-emerald-300">在任</span>}
                  {tenure.fired && <span className="rounded bg-red-900/40 px-1.5 py-0.5 text-[10px] text-red-400">解雇</span>}
                  {tenure.retired && <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-slate-400">已退役</span>}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {tenure.trophies.map(trophy => (
                    <ClubTrophyChip key={`${trophy.type}:${trophy.seasonNumber}`} trophy={trophy} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-slate-700 bg-slate-800 p-4" aria-labelledby="club-hall-players">
        <div className="mb-3 flex items-center gap-2">
          <h3 id="club-hall-players" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200">
            <Icon name="medal" size={15} className="text-amber-400" /> 功勋球员 ({players.length})
          </h3>
          <InfoHint label="功勋球员榜的数据说明">
            入选标准：随本队拿过奖杯的球员，按奖杯数排序。
            <br />
            逐季数据只保留最近 {CLUB_HONOR_LIMITS.playerHistorySeasons} 季，更早的赛季只剩退役档案里的赛季号，出场与进球因此只是可查到的部分。
            <br />
            零出场的赛季不写入逐季数据，那种赛季的奖杯只能靠退役档案补上，仍在踢的球员可能整季缺记。
            <br />
            退役名单保留最近 {CLUB_HONOR_LIMITS.recentRetirements} 位，以及拿过个人奖或被你关注的球员，更早的名宿可能已不在记录中。
            <br />
            转会记录只保留最近 {CLUB_HONOR_LIMITS.transferSeasons} 季，更早的「赛季末才加盟」排除不掉，那些奖杯画成虚线。
          </InfoHint>
        </div>
        {players.length === 0 ? (
          <p className="text-sm text-slate-500">记录中暂无可查的随队夺冠球员。</p>
        ) : (
          <>
            <ul className="divide-y divide-slate-700/40">
              {visiblePlayers.map((player) => (
                <li key={player.uuid} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link to={`/player/${player.uuid}`} className="text-sm font-medium text-slate-100 hover:text-blue-300">
                      {player.name}
                    </Link>
                    <span className={`${POSITION_CHIP_BASE} ${POSITION_CHIP[player.position]}`}>
                      {posLabel[player.position]}
                    </span>
                    {player.retired && <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-slate-400">已退役</span>}
                    <span className="text-xs text-slate-500">巅峰 {player.peakRating}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-400">
                    <span>效力 {player.seasons.length} 季（{seasonSpan(player.seasons)}）</span>
                    <span>出场 {player.appearances}</span>
                    <span>进球 {player.goals}</span>
                    {!player.statsComplete && (
                      <span className="text-slate-500">· 更早赛季数据已归档</span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {player.trophies.map(trophy => (
                      <ClubTrophyChip
                        key={`${trophy.type}:${trophy.seasonNumber}`}
                        trophy={trophy}
                        unverified={player.unverifiedSeasons.includes(trophy.seasonNumber)}
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {players.length > PLAYER_PREVIEW_COUNT && (
              <button
                type="button"
                onClick={() => setShowAllPlayers(current => !current)}
                className="mt-3 w-full rounded-md border border-slate-700 py-2 text-xs text-slate-300 transition-colors hover:border-slate-600 hover:text-slate-100"
              >
                {showAllPlayers ? '收起' : `展开全部 ${players.length} 人`}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}

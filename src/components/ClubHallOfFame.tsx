import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { Icon } from './Icon';
import InfoHint from './InfoHint';
import { POSITION_CHIP, POSITION_CHIP_BASE } from './position-chip';
import {
  CLUB_HONOR_LIMITS,
  CLUB_MERIT_RULES,
  CLUB_MERIT_TITLE_LABELS,
  clubMeritCoaches,
  clubMeritPlayers,
  type ClubMeritCoach,
  type ClubMeritPlayer,
} from '../engine/honors/club-honors';
import type { PlayerPosition } from '../types/player';

const posLabel: Record<PlayerPosition, string> = { GK: '门将', DF: '后卫', MF: '中场', FW: '前锋' };

const TITLE_CHIP = 'rounded bg-amber-900/40 px-1.5 py-0.5 text-[10px] text-amber-300';

function TrophyCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 text-amber-400">
      <Icon name="trophy" size={13} />×{count}
    </span>
  );
}

/**
 * 球队名人堂：每队固定席位，按本队贡献分选出的功勋球员与功勋教练。
 *
 * 全部由现有存档字段即时推导，不新增任何持久化数据；入选标准写在标题旁，
 * 存档裁剪造成的边界收进问号说明里。
 */
export default function ClubHallOfFame({ teamId }: { teamId: string }) {
  const world = useGameStore((state) => state.world);

  const { coaches, players } = useMemo(() => {
    if (!world) return { coaches: [] as ClubMeritCoach[], players: [] as ClubMeritPlayer[] };
    return {
      coaches: clubMeritCoaches(world, teamId),
      players: clubMeritPlayers(world, teamId),
    };
  }, [world, teamId]);

  if (!world) return null;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-4" aria-labelledby="club-hall-coaches">
        <div className="mb-3 flex items-center gap-2">
          <h3 id="club-hall-coaches" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200">
            <Icon name="tie" size={15} className="text-amber-400" /> 功勋教练 ({coaches.length}/{CLUB_MERIT_RULES.coachSeats})
          </h3>
          <InfoHint label="功勋教练榜的数据说明">
            入选标准：每队 {CLUB_MERIT_RULES.coachSeats} 位，按功勋分排序。功勋分以执教本队的季数为主，
            任内奖杯、带队升级与非夺冠季的前三只做加成——所以把中游球队带成常年前三的教练同样排得进来。
            <br />
            门槛：执教本队至少 {CLUB_MERIT_RULES.minCoachSeasons} 季，或任内拿过奖杯。
            <br />
            同一教练在本队的多段执教合并成一行。
            <br />
            教练履历与奖杯全历史保存，没有裁剪；胜负与名次只在「历史」页的赛季记录里，每队保留最近 {CLUB_HONOR_LIMITS.teamRecordSeasons} 季，
            更早的任期查不到名次与升级。
          </InfoHint>
        </div>
        {coaches.length === 0 ? (
          <p className="text-sm text-slate-500">
            还没有功勋教练：执教本队满 {CLUB_MERIT_RULES.minCoachSeasons} 季或任内拿过奖杯才会入选。
          </p>
        ) : (
          <ul className="divide-y divide-slate-700/40">
            {coaches.map((coach) => (
              <li key={coach.coachId} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link to={`/coach/${coach.coachId}`} className="text-sm font-medium text-slate-100 hover:text-blue-300">
                    {coach.coachName}
                  </Link>
                  {coach.titles.map(title => (
                    <span key={title} className={TITLE_CHIP}>{CLUB_MERIT_TITLE_LABELS[title]}</span>
                  ))}
                  {coach.isCurrent && <span className="rounded bg-emerald-900/40 px-1.5 py-0.5 text-[10px] text-emerald-300">在任</span>}
                  {coach.fired && <span className="rounded bg-red-900/40 px-1.5 py-0.5 text-[10px] text-red-400">解雇</span>}
                  {coach.retired && <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-slate-400">已退役</span>}
                  <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400 tabular-nums">
                    <span>执教 {coach.seasons} 季</span>
                    {coach.bestPosition !== null && <span>最佳第 {coach.bestPosition} 名</span>}
                    {coach.promotions > 0 && <span>升级 {coach.promotions} 次</span>}
                    <TrophyCount count={coach.trophyCount} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-slate-700 bg-slate-800 p-4" aria-labelledby="club-hall-players">
        <div className="mb-3 flex items-center gap-2">
          <h3 id="club-hall-players" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200">
            <Icon name="medal" size={15} className="text-amber-400" /> 功勋球员 ({players.length}/{CLUB_MERIT_RULES.playerSeats})
          </h3>
          <InfoHint label="功勋球员榜的数据说明">
            入选标准：每队 {CLUB_MERIT_RULES.playerSeats} 位，按本队贡献分排序。贡献分是每季赛季评分 × 出场的累计，
            随队奖杯与本队期间的个人奖项只加小分——所以无冠球队的核心同样进得来，王朝球队也不会被冠军成员塞满。
            <br />
            门槛：在本队至少 {CLUB_MERIT_RULES.minPlayerSeasons} 季，且出场至少 {CLUB_MERIT_RULES.minPlayerAppearances} 场。
            <br />
            贡献分只累计已结束的赛季，本季进行中的数据不计入评分。
            <br />
            称号每种全队只给一人，每人最多 {CLUB_MERIT_RULES.maxTitlesEach} 个；榜首按球队底色叫「无冕核心」（球队无冠）、
            「王朝核心」（榜首自己至少 {CLUB_MERIT_RULES.dynastyTrophies} 冠）或「队史第一人」，「一队一城」给本队满 {CLUB_MERIT_RULES.oneClubSeasons} 季里贡献最高的那位；
            出场王与射手王按全部效力过本队的球员算，头衔只在他已入选时挂出来。
            <br />
            逐季数据只保留最近 {CLUB_HONOR_LIMITS.playerHistorySeasons} 季，更早的赛季只剩退役档案里的赛季号，
            那种球员的出场、进球与贡献分都只是可查到的部分。
            <br />
            退役名单保留最近 {CLUB_HONOR_LIMITS.recentRetirements} 位，以及拿过个人奖或被你关注的球员，更早的名宿可能已不在记录中。
            <br />
            转会记录只保留最近 {CLUB_HONOR_LIMITS.transferSeasons} 季，更早的「赛季末才加盟」排除不掉。
          </InfoHint>
        </div>
        {players.length === 0 ? (
          <p className="text-sm text-slate-500">
            还没有功勋球员：在本队效力满 {CLUB_MERIT_RULES.minPlayerSeasons} 季且出场满 {CLUB_MERIT_RULES.minPlayerAppearances} 场才会入选。
          </p>
        ) : (
          <ul className="divide-y divide-slate-700/40">
            {players.map((player) => (
              <li key={player.uuid} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link to={`/player/${player.uuid}`} className="text-sm font-medium text-slate-100 hover:text-blue-300">
                    {player.name}
                  </Link>
                  <span className={`${POSITION_CHIP_BASE} ${POSITION_CHIP[player.position]}`}>
                    {posLabel[player.position]}
                  </span>
                  {player.titles.map(title => (
                    <span key={title} className={TITLE_CHIP}>{CLUB_MERIT_TITLE_LABELS[title]}</span>
                  ))}
                  {player.retired && <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-slate-400">已退役</span>}
                  <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400 tabular-nums">
                    <span>效力 {player.seasons.length} 季</span>
                    <span>出场 {player.appearances}</span>
                    <span>本队评分 {player.clubRating === null ? '—' : player.clubRating.toFixed(1)}</span>
                    <TrophyCount count={player.trophyCount} />
                    {!player.statsComplete && <span className="text-slate-500">更早赛季已归档</span>}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

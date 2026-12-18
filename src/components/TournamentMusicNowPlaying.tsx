import { useLocation } from 'react-router-dom';
import { CEREMONY_MUSIC_SCENES, type AmbientMusicScene } from '../feedback/ambient-music';
import { unlockGameAudio } from '../feedback/game-feedback';
import { TOURNAMENT_MUSIC_META, type TournamentMusicTone } from '../feedback/tournament-music-meta';
import {
  clearTournamentMusic,
  pauseTournamentMusic,
  playTournamentMusic,
  useTournamentMusicSession,
} from '../feedback/tournament-music-session';
import { Icon } from './Icon';

const TONE_CLASSES: Readonly<Record<TournamentMusicTone, string>> = {
  slate: 'border-slate-400/35 bg-slate-900/70 text-slate-100',
  amber: 'border-amber-500/35 bg-amber-950/55 text-amber-100',
  violet: 'border-violet-500/35 bg-violet-950/55 text-violet-100',
  orange: 'border-orange-500/35 bg-orange-950/55 text-orange-100',
  cyan: 'border-cyan-500/35 bg-cyan-950/55 text-cyan-100',
  rose: 'border-rose-500/35 bg-rose-950/55 text-rose-100',
  emerald: 'border-emerald-500/35 bg-emerald-950/55 text-emerald-100',
};

// Ceremony scenes have no route of their own: they exist only while a page of
// the annual is on screen, so they are deliberately absent here.
const OWNER_ROUTES: Readonly<Partial<Record<AmbientMusicScene, string>>> = {
  league_cup: '/cup/league_cup',
  super_cup: '/cup/super_cup',
  mainland_cup: '/cup/mainland_cup',
  southern_cup: '/cup/southern_cup',
  eastern_cup: '/cup/eastern_cup',
  world_cup: '/cup/world_cup',
  world_cup_final: '/cup/world_cup',
  world_cup_champion: '/cup/world_cup',
} as const;

function isOwnerRoute(scene: AmbientMusicScene, pathname: string): boolean {
  // 赛季床只属于床路由，而在其它路由上 LeagueMusicDirector 会在 effect 里把会话清掉。
  // 条若照旧按「非属主路由就显示」画出来，首帧会先出现再被撤掉，整页内容跟着下压
  // 45px 再弹回。床在这里一律不出条，规则与导演保持一致。
  if (scene === 'league_season') return true;
  const route = OWNER_ROUTES[scene];
  return route !== undefined && pathname === route;
}

function isCeremonyOverride(scene: AmbientMusicScene | null): boolean {
  return scene !== null && CEREMONY_MUSIC_SCENES.includes(scene);
}

function playbackLabel(
  session: ReturnType<typeof useTournamentMusicSession>,
): string {
  const { status, backgroundHeld, overrideActive, idlePaused, effectiveScene } = session;
  if (overrideActive) return isCeremonyOverride(effectiveScene) ? '典礼音乐' : '直播音乐接管';
  if (backgroundHeld) return '比赛期间暂歇';
  if (idlePaused) return '闲置暂歇';
  if (status === 'playing') return '正在播放';
  if (status === 'starting') return '正在切换';
  if (status === 'blocked') return '等待播放';
  if (status === 'ended') return '播放完毕';
  return '已暂停';
}

export default function TournamentMusicNowPlaying() {
  const location = useLocation();
  const session = useTournamentMusicSession();
  if (!session.scene) return null;
  if (isOwnerRoute(session.scene, location.pathname)) return null;

  const baseMeta = TOURNAMENT_MUSIC_META[session.scene];
  const effectiveMeta = session.effectiveScene ? TOURNAMENT_MUSIC_META[session.effectiveScene] : baseMeta;
  const statusLabel = playbackLabel(session);
  const ceremonyOverride = isCeremonyOverride(session.effectiveScene);
  const retryable = session.status === 'blocked' || session.status === 'ended' || session.idlePaused;
  const shouldPause = session.desired && !retryable;
  const toggle = () => {
    unlockGameAudio();
    if (shouldPause) {
      pauseTournamentMusic();
    } else {
      playTournamentMusic(session.scene!, session.originSeason ?? undefined);
    }
  };

  return (
    <div
      data-testid="tournament-music-now-playing"
      data-music-scene={session.scene}
      data-playback-state={session.status}
      className={`min-h-11 shrink-0 border-b ${TONE_CLASSES[baseMeta.tone]}`}
    >
      <div className="flex min-h-11 w-full items-center gap-2 px-3 sm:px-5">
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full bg-current ${session.status === 'playing' ? 'animate-pulse motion-reduce:animate-none' : 'opacity-45'}`}
        />
        <Icon name="volume" size={15} className="shrink-0 opacity-80" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">
          {statusLabel} · {session.overrideActive ? effectiveMeta.label : baseMeta.label}
        </span>
        <button
          type="button"
          data-testid="tournament-music-global-toggle"
          onClick={toggle}
          disabled={session.overrideActive}
          aria-label={shouldPause ? `暂停${baseMeta.label}` : `播放${baseMeta.label}`}
          aria-pressed={session.status === 'playing' && !session.backgroundHeld}
          title={session.overrideActive
            ? (ceremonyOverride ? '典礼音乐随页面结束' : '直播中请使用比赛声音控制')
            : shouldPause ? `暂停${baseMeta.label}` : `播放${baseMeta.label}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center text-current transition-colors hover:bg-white/10 disabled:cursor-default disabled:opacity-50"
        >
          <Icon name={shouldPause ? 'pause' : 'play'} size={16} />
        </button>
        <button
          type="button"
          data-testid="tournament-music-global-close"
          onClick={clearTournamentMusic}
          aria-label="关闭赛事音乐"
          title="关闭赛事音乐"
          className="flex h-11 w-11 shrink-0 items-center justify-center text-current opacity-75 transition-colors hover:bg-white/10 hover:opacity-100"
        >
          <Icon name="x" size={16} />
        </button>
      </div>
    </div>
  );
}

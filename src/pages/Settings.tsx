import { ALLOW_CUSTOM_CONTENT, EDITION_LABEL, PRESET_ID } from '../edition/policy';
import { lazy, Suspense, useState, useMemo, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useGameStore } from '../store/game-store';
import { exportCurrentSave, importCurrentSave } from '../store/save-backup';
import { SAVE_STORAGE_KEY } from '../store/save-schema';
import { getTeamName } from '../utils/format';
import { APP_VERSION } from '../version';
import { setLanguage } from '../i18n';
import { BALANCE } from '../config/balance';
import type { GameWorld } from '../engine/season/season-manager';
import { conservativeUTF16Bytes, isSaveNearCapacity } from '../store/save-budget';
import { CHANGELOG } from '../config/changelog';
import {
  setFeedbackPreferences,
  useFeedbackPreferences,
} from '../feedback/preferences';
import {
  playGameFeedback,
  playUiFeedback,
  suspendGameAudio,
  unlockGameAudio,
} from '../feedback/game-feedback';
import { Icon } from '../components/Icon';
import CloudSavePanel from '../components/CloudSavePanel';
import SaveCompositionPanel from '../components/SaveCompositionPanel';
import { PageHeader, PageShell } from '../components/ui';
import { SETTINGS_GUIDE_ITEMS } from './settings-guide';
import {
  checkForAppUpdate,
  getAppUpdateState,
  subscribeAppUpdate,
  type AppUpdateState,
} from '../pwa/app-update';

const DevDataHealthPanel = import.meta.env.DEV
  ? lazy(() => import('../components/DataHealthPanel'))
  : null;

function shortBuildId(buildId: string | null): string | null {
  if (!buildId) return null;
  const revision = buildId.split(':').at(-1) ?? buildId;
  return revision.length > 12 ? revision.slice(0, 7) : revision;
}

function updateStatusCopy(state: AppUpdateState): string {
  const remoteVersion = state.remoteVersion ? `v${state.remoteVersion}` : '新版本';
  switch (state.phase) {
    case 'checking': return '正在向 Vercel 检查最新部署...';
    case 'current': return `已是最新版 · 构建 ${shortBuildId(state.remoteBuildId) ?? shortBuildId(state.localBuildId)}`;
    case 'available': return `发现 ${remoteVersion}，正在准备更新...`;
    case 'ready': return '新版本已就绪，将在当前操作结束后安全刷新';
    case 'offline': return '当前处于离线状态，联网后可重新检查';
    case 'error': return '暂时无法检查，请稍后重试';
    case 'unsupported': return '当前浏览器不支持应用内更新';
    default: return `当前构建 ${shortBuildId(state.localBuildId)}`;
  }
}

function updateStatusClass(state: AppUpdateState): string {
  if (state.phase === 'current' || state.phase === 'ready') return 'text-emerald-400';
  if (state.phase === 'available' || state.phase === 'offline') return 'text-amber-300';
  if (state.phase === 'error' || state.phase === 'unsupported') return 'text-red-300';
  return 'text-slate-500';
}

/** 触发一次本地下载。立刻释放临时链接会让 Firefox / Safari 还没开始读就失去数据源。 */
function downloadJsonFile(data: string, filename: string): void {
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function Settings() {
  const world = useGameStore((s) => s.world);

  if (!world) return <div className="text-slate-400">正在加载...</div>;
  return <SettingsContent world={world} />;
}

function SettingsContent({ world }: { world: GameWorld }) {
  const { i18n } = useTranslation();
  const favoriteTeamIds = useGameStore((s) => s.favoriteTeamIds);
  const setFavoriteTeams = useGameStore((s) => s.setFavoriteTeams);
  const setPrimaryFavoriteTeam = useGameStore((s) => s.setPrimaryFavoriteTeam);
  const toggleFavoriteTeam = useGameStore((s) => s.toggleFavoriteTeam);
  const resetGame = useGameStore((s) => s.resetGame);
  const trimStorage = useGameStore((s) => s.trimStorage);
  const isAdvancing = useGameStore((s) => s.isAdvancing);
  const [showConfirm, setShowConfirm] = useState(false);
  const [guideOpen, setGuideOpen] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const feedbackPreferences = useFeedbackPreferences();
  const appUpdate = useSyncExternalStore(
    subscribeAppUpdate,
    getAppUpdateState,
    getAppUpdateState,
  );

  const saveKey = SAVE_STORAGE_KEY;
  let saveSize = '未知';
  let saveBytes = 0;
  try {
    const raw = localStorage.getItem(saveKey);
    saveBytes = conservativeUTF16Bytes(raw);
    if (raw) saveSize = saveBytes >= 1024 * 1024
      ? `${(saveBytes / 1024 / 1024).toFixed(2)} MB`
      : `${(saveBytes / 1024).toFixed(0)} KB`;
  } catch {
    saveSize = '不可用';
  }

  // Runtime statistics
  const stats = useMemo(() => {
    const allRecords = Object.entries(world.teamSeasonRecords).flatMap(([, recs]) => recs);
    const totalGoals = allRecords.reduce((s, r) => s + r.leagueGF, 0);
    const totalMatches = allRecords.reduce((s, r) => s + r.leaguePlayed, 0) / 2;
    const avgGoals = totalMatches > 0 ? (totalGoals / totalMatches).toFixed(2) : '0';

    const totalCoachChanges = world.honorHistory.reduce((s, h) => s + h.coachChanges.length, 0);

    let topTrophy = { name: '-', count: 0 };
    for (const [tid, trophies] of Object.entries(world.teamTrophies)) {
      if (trophies.length > topTrophy.count) {
        topTrophy = { name: getTeamName(tid, world.teamBases), count: trophies.length };
      }
    }

    const currentChampion = world.honorHistory.length > 0
      ? getTeamName(world.honorHistory[world.honorHistory.length - 1].league1Champion, world.teamBases)
      : '-';

    const isWorldCupYear = world.seasonState.seasonNumber % BALANCE.WORLD_CUP_INTERVAL === 0;

    return { totalGoals, totalMatches: Math.round(totalMatches), avgGoals, totalCoachChanges, topTrophy, currentChampion, isWorldCupYear };
  }, [world]);

  return (
    <PageShell width="narrow">
      <PageHeader title="设置" description="管理声音、存档、界面与宇宙规则说明" />

      {/* Language switcher */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">语言 / Language</h3>
        <div className="flex gap-2">
          <button onClick={() => setLanguage('zh')}
            data-ui-feedback="selection"
            className={`flex-1 px-4 py-2 rounded-md text-sm cursor-pointer transition-colors ${i18n.language === 'zh' ? 'bg-[var(--action)] text-white' : 'bg-[var(--surface-raised)] text-slate-400 hover:text-slate-200'}`}>
            中文
          </button>
          <button onClick={() => setLanguage('en')}
            data-ui-feedback="selection"
            className={`flex-1 px-4 py-2 rounded-md text-sm cursor-pointer transition-colors ${i18n.language === 'en' ? 'bg-[var(--action)] text-white' : 'bg-[var(--surface-raised)] text-slate-400 hover:text-slate-200'}`}>
            English
          </button>
        </div>
        <p className="text-[10px] text-slate-500 mt-2">部分内容（球队名称、新闻文案）暂时仅支持中文</p>
      </div>

      {/*
        The team editor was only reachable from the welcome screen, so once a
        world existed the feature was effectively gone — the mobile return
        target even pointed back here, at a page with no such entry.
      */}
      {ALLOW_CUSTOM_CONTENT && (
        <section className="rounded-lg border border-slate-700 bg-slate-800 p-4">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">球队编辑</h3>
          <Link
            to="/team-editor"
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md bg-[var(--surface-raised)] px-4 py-2 text-sm text-slate-200 transition-colors hover:bg-slate-700"
          >
            <span className="flex items-center gap-2">
              <Icon name="building" size={15} />
              自定义球队
            </span>
            <span aria-hidden="true" className="text-slate-500">→</span>
          </Link>
          <p className="mt-2 text-[10px] text-slate-500">编辑球队名称、颜色与队徽，开始观察后仍可随时修改。</p>
        </section>
      )}

      <section
        data-testid="feedback-settings"
        className="rounded-lg border border-slate-700 bg-slate-800 p-4"
        aria-labelledby="feedback-settings-title"
      >
        <h3 id="feedback-settings-title" className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          声音与触觉
        </h3>
        <div className="divide-y divide-slate-700/60">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-2">
            <span>
              <span className="block text-sm font-medium text-slate-200">现场与关键声音</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">直播使用动态球场氛围，关键操作、开局、决赛与赛季终章使用短声音</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              data-testid="sound-preference"
              checked={feedbackPreferences.soundEnabled}
              onChange={event => {
                const soundEnabled = event.target.checked;
                setFeedbackPreferences({ soundEnabled });
                if (soundEnabled) {
                  unlockGameAudio();
                  playGameFeedback('start');
                } else {
                  suspendGameAudio();
                }
              }}
              className="h-5 w-5 shrink-0 accent-emerald-500"
            />
          </label>
          <div className="py-3" data-testid="sound-profile-setting">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-slate-200">球场声场</span>
              <span className="text-[10px] text-slate-500">调整观众、动作与短音乐层级</span>
            </div>
            <div className="grid grid-cols-3 overflow-hidden rounded-md border border-slate-700 bg-slate-900/45" role="group" aria-label="球场声场强度">
              {([
                ['quiet', '安静'],
                ['balanced', '均衡'],
                ['stadium', '球场'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  data-testid={`sound-profile-${value}`}
                  aria-pressed={feedbackPreferences.soundProfile === value}
                  onClick={() => {
                    setFeedbackPreferences({ soundProfile: value });
                    if (feedbackPreferences.soundEnabled) {
                      unlockGameAudio();
                      playGameFeedback('start');
                    }
                  }}
                  className={`min-h-11 border-r border-slate-700 px-2 text-xs last:border-r-0 ${
                    feedbackPreferences.soundProfile === value
                      ? 'bg-emerald-600 text-white'
                      : 'cursor-pointer text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 py-3 sm:grid-cols-2" data-testid="sound-level-settings">
            {([
              ['effectsVolume', '比赛与界面音效', feedbackPreferences.effectsVolume, 'effects-volume'],
              ['musicVolume', '主题音乐', feedbackPreferences.musicVolume, 'music-volume'],
            ] as const).map(([field, label, value, testId]) => (
              <label key={field} className="block rounded-md border border-slate-700/70 bg-slate-900/35 px-3 py-2">
                <span className="mb-2 flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-slate-300">{label}</span>
                  <span className="tabular-nums text-slate-500">{Math.round(value * 100)}%</span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={Math.round(value * 100)}
                  data-testid={testId}
                  aria-label={`${label}音量`}
                  onChange={event => setFeedbackPreferences({ [field]: Number(event.target.value) / 100 })}
                  onPointerUp={() => {
                    if (!feedbackPreferences.soundEnabled) return;
                    unlockGameAudio();
                    if (field === 'musicVolume') playGameFeedback('start');
                    else playUiFeedback('confirm');
                  }}
                  className="h-6 w-full cursor-pointer accent-emerald-500"
                />
              </label>
            ))}
          </div>
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-2">
            <span>
              <span className="block text-sm font-medium text-slate-200">重大时刻触觉</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">默认关闭，仅在重大爆冷和赛季结束时短促触发</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              data-testid="haptics-preference"
              checked={feedbackPreferences.hapticsEnabled}
              onChange={event => setFeedbackPreferences({ hapticsEnabled: event.target.checked })}
              className="h-5 w-5 shrink-0 accent-emerald-500"
            />
          </label>
        </div>
      </section>

      {/* Favorite teams (up to 3) */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">关注球队</h3>
          <span className="text-[10px] text-slate-500">已选 {favoriteTeamIds.length}/3</span>
        </div>

        {/* Selected slots */}
        <div className="grid grid-cols-3 gap-2 mb-3">
          {[0, 1, 2].map((slot) => {
            const tid = favoriteTeamIds[slot];
            const team = tid ? world.teamBases[tid] : null;
            return (
              <div
                key={slot}
                className={`rounded-lg border-2 border-dashed p-2 text-center ${
                  team ? 'border-blue-500/40 bg-blue-900/10' : 'border-slate-700 bg-slate-900/30'
                }`}
              >
                {team ? (
                  <div className="flex flex-col items-center gap-1">
                    <span className={`text-[10px] font-semibold ${slot === 0 ? 'text-blue-300' : 'text-slate-600'}`}>
                      {slot === 0 ? '主要观察' : '次要关注'}
                    </span>
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: team.color }} />
                    <div className="text-xs text-slate-100 font-medium whitespace-nowrap" title={team.name}>{team.shortName}</div>
                    {slot > 0 && (
                      <button
                        onClick={() => setPrimaryFavoriteTeam(tid)}
                        className="min-h-8 text-[10px] text-blue-400 hover:text-blue-300 cursor-pointer"
                      >
                        设为主要
                      </button>
                    )}
                    <button
                      onClick={() => toggleFavoriteTeam(tid)}
                      className="text-[10px] text-red-400 hover:text-red-300 cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-600 py-3">空槽位</div>
                )}
              </div>
            );
          })}
        </div>

        {/* Picker dropdown */}
        <select
          value=""
          aria-label="添加或切换关注球队"
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            if (favoriteTeamIds.includes(v)) {
              toggleFavoriteTeam(v);
            } else {
              toggleFavoriteTeam(v);
            }
            // Reset select
            e.target.value = '';
          }}
          className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-sm text-slate-200 focus:border-[var(--focus-ring)] cursor-pointer"
        >
          <option value="">+ 添加 / 切换关注球队</option>
          {Object.values(world.teamBases).map((t) => (
            <option key={t.id} value={t.id}>
              {favoriteTeamIds.includes(t.id) ? '✓ ' : ''}
              {t.name}
            </option>
          ))}
        </select>

        {favoriteTeamIds.length > 0 && (
          <button
            onClick={() => setFavoriteTeams([])}
            className="text-[10px] text-slate-500 hover:text-red-400 mt-2 cursor-pointer"
          >
            清空全部关注
          </button>
        )}
        <p className="text-[10px] text-slate-500 mt-2">主要观察球队优先进入本轮焦点；其余球队保留快捷摘要与新闻关注。</p>
      </div>

      {/* Game info */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">游戏信息</h3>
        <div className="grid grid-cols-2 gap-y-2 text-sm">
          <span className="text-slate-500">当前赛季</span>
          <span className="text-slate-200">第 {world.seasonState.seasonNumber} 赛季{stats.isWorldCupYear ? ' ⭐ 世界杯年' : ''}</span>
          <span className="text-slate-500">随机种子</span>
          <span className="text-slate-200 font-mono">{world.seed}</span>
          <span className="text-slate-500">历史赛季</span>
          <span className="text-slate-200">{world.honorHistory.length} 个</span>
          <span className="text-slate-500">球队数量</span>
          <span className="text-slate-200">{Object.keys(world.teamBases).length} 支</span>
          <span className="text-slate-500">教练数量</span>
          <span className="text-slate-200">{Object.keys(world.coachBases).length} 名</span>
          <span className="text-slate-500">球员总数</span>
          <span className="text-slate-200">{Object.values(world.squads).reduce((s, sq) => s + sq.length, 0)} 名</span>
          <span className="text-slate-500">存档大小</span>
          <span className={isSaveNearCapacity(saveBytes) ? 'text-amber-300' : 'text-slate-200'}>{saveSize}</span>
          <span className="pt-1.5 text-slate-500">版本</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-200">v{APP_VERSION}</span>
              <button
                type="button"
                data-testid="check-app-update"
                disabled={appUpdate.phase === 'checking' || appUpdate.phase === 'ready'}
                onClick={() => {
                  playUiFeedback('selection');
                  void checkForAppUpdate();
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-600 bg-slate-900/60 px-2.5 text-xs font-medium text-slate-300 transition-colors hover:border-emerald-600 hover:text-emerald-300 disabled:cursor-wait disabled:opacity-60"
              >
                <Icon
                  name={appUpdate.phase === 'ready' ? 'check' : 'refresh'}
                  size={14}
                  className={appUpdate.phase === 'checking' ? 'animate-spin motion-reduce:animate-none' : undefined}
                />
                {appUpdate.phase === 'checking'
                  ? '检查中'
                  : appUpdate.phase === 'ready'
                    ? '更新就绪'
                    : appUpdate.phase === 'available'
                      ? '再次检查'
                      : '检查更新'}
              </button>
            </div>
            <p
              role="status"
              aria-live="polite"
              data-testid="app-update-status"
              className={`mt-1.5 text-[10px] leading-4 ${updateStatusClass(appUpdate)}`}
            >
              {updateStatusCopy(appUpdate)}
            </p>
          </div>
        </div>
      </div>

      {/* Release notes */}
      <section className="overflow-hidden rounded-lg border border-slate-700 bg-slate-800">
        <div className="border-b border-slate-700/60 px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">更新日志</h3>
        </div>
        <div className="divide-y divide-slate-700/50">
          {CHANGELOG.map((release, index) => (
            <details key={release.version} open={index === 0} className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-slate-700/30">
                <span className={index === 0 ? 'text-sm font-bold text-emerald-300' : 'text-sm font-semibold text-slate-300'}>v{release.version}</span>
                <span className="min-w-0 flex-1 text-sm text-slate-200">{release.title}</span>
                <span className="text-xs text-slate-400">{release.date}</span>
                <span aria-hidden="true" className="text-xs text-slate-500 group-open:rotate-180">▼</span>
              </summary>
              <ul className="space-y-1.5 px-4 pb-3 pl-8 text-xs leading-relaxed text-slate-400">
                {release.items.map(item => <li key={item} className="list-disc">{item}</li>)}
              </ul>
            </details>
          ))}
        </div>
      </section>

      {/* Runtime stats */}
      {world.honorHistory.length > 0 && (
        <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">历史统计</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <StatCard label="总进球" value={`${stats.totalGoals}`} />
            <StatCard label="总场次" value={`${stats.totalMatches}`} />
            <StatCard label="场均进球" value={stats.avgGoals} />
            <StatCard label="换帅次数" value={`${stats.totalCoachChanges}`} />
            <StatCard label="奖杯王" value={stats.topTrophy.count > 0 ? `${stats.topTrophy.name} (${stats.topTrophy.count})` : '-'} small />
            <StatCard label="卫冕冠军" value={stats.currentChampion} small />
          </div>
        </div>
      )}

      {DevDataHealthPanel && (
        <Suspense fallback={null}>
          <DevDataHealthPanel world={world} />
        </Suspense>
      )}

      {/* Game Guide */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-700/60">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">游戏指南</h3>
        </div>
        <div className="divide-y divide-slate-700/40">
          {SETTINGS_GUIDE_ITEMS.map((item) => {
            const expanded = guideOpen === item.key;
            const contentId = `settings-guide-${item.key}`;
            return (
              <div key={item.key}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={contentId}
                  onClick={() => setGuideOpen(expanded ? null : item.key)}
                  className="flex min-h-12 w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-slate-700/30"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center text-emerald-300">
                      <Icon name={item.icon} size={17} />
                    </span>
                    <span className="text-sm text-slate-200">{item.title}</span>
                  </div>
                  <Icon
                    name="arrow-down"
                    size={15}
                    className={`shrink-0 text-slate-500 transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
                  />
                </button>
                {expanded && (
                  <div id={contentId} className="px-4 pb-3 pl-[3.25rem]">
                    <p className="text-xs text-slate-400 leading-relaxed">{item.content}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Save management */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">存档管理</h3>
        <div className="space-y-2">
          <button
            onClick={() => {
              try {
                downloadJsonFile(exportCurrentSave(saveKey), `football-universe-s${world.seasonState.seasonNumber}.json`);
                setSaveMessage('存档已导出为标准 JSON');
              } catch (error) {
                setSaveMessage(error instanceof Error ? error.message : '导出失败');
              }
            }}
            className="w-full px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 text-sm rounded-lg transition-colors cursor-pointer text-left"
          >
            导出存档
            <span className="block text-[10px] text-slate-500 mt-0.5">下载当前存档为 JSON 文件</span>
          </button>

          {ALLOW_CUSTOM_CONTENT ? <label className="block w-full px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 text-sm rounded-lg transition-colors cursor-pointer text-left focus-within:outline-2 focus-within:outline-[var(--focus-ring)]">
            导入存档
            <span className="block text-[10px] text-slate-500 mt-0.5">从 JSON 文件恢复存档</span>
            <input
              type="file"
              accept=".json"
              className="sr-only"
              disabled={isAdvancing}
              onChange={(e) => {
                const input = e.target;
                const file = input.files?.[0];
                if (!file) return;
                // 允许取消之后再次选同一个文件重试。
                input.value = '';
                // 导入是「换存储 + 刷新」，在途推进的写入会在刷新前后把旧世界写回来。
                if (useGameStore.getState().isAdvancing) {
                  setSaveMessage('正在推进，请等推进结束后再导入存档。');
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => {
                  void (async () => {
                    try {
                      const text = reader.result as string;
                      if (!window.confirm('导入会覆盖本机当前存档，且无法撤销。确定继续吗？继续前会先自动下载一份当前存档作备份。')) return;
                      // 覆盖前先自动导出一份当前存档：导入本身没有撤销。
                      const backup = exportCurrentSave(saveKey);
                      downloadJsonFile(backup, `football-universe-backup-s${world.seasonState.seasonNumber}-${Date.now()}.json`);
                      // 等下载真正开始再覆盖并刷新，否则页面重载可能把下载掐掉。
                      await new Promise<void>((resolve) => { window.setTimeout(resolve, 800); });
                      // 读文件、确认、备份下载都隔着时间，这期间可能已经开始推进。
                      if (useGameStore.getState().isAdvancing) {
                        setSaveMessage('正在推进，请等推进结束后再导入存档。');
                        return;
                      }
                      importCurrentSave(saveKey, text);
                      window.location.reload();
                    } catch (error) {
                      setSaveMessage(error instanceof Error ? error.message : '导入失败');
                    }
                  })();
                };
                reader.readAsText(file);
              }}
            />
          </label> : <p className="text-xs text-slate-400">参赛版暂不支持手动导入；自动保存、刷新恢复和备份导出仍可使用。</p>}

          <button
            disabled={isAdvancing}
            onClick={() => {
              if (!window.confirm('清理后将无法查看已完成比赛的事件回放和出场阵容快照。比分、技术统计、球员累计、奖项和财务都会保留。确定继续吗？')) return;
              const cleanup = trimStorage();
              if (!cleanup || cleanup.archivedResults === 0) {
                setSaveMessage('当前没有可清理的已完成比赛详情');
                return;
              }
              const reducedKB = Math.max(0, cleanup.rawBytesBefore - cleanup.rawBytesAfter) / 1024;
              setSaveMessage(`已清理 ${cleanup.archivedResults} 场比赛的 ${cleanup.removedEvents} 条事件和 ${cleanup.removedMatchdaySnapshots} 份出场快照，原始存档减少约 ${reducedKB.toFixed(0)} KB；比分、技术统计和累计数据已保留。`);
            }}
            className="w-full px-4 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-slate-200 text-sm rounded-lg transition-colors cursor-pointer text-left"
          >
            清理详细战报
            <span className="block text-[10px] text-slate-500 mt-0.5">删除已完成比赛的事件回放和出场阵容快照，保留赛果与统计</span>
          </button>
        </div>
        {saveMessage && <p role="status" aria-live="polite" className="mt-2 text-xs text-slate-400">{saveMessage}</p>}
        <SaveCompositionPanel world={world} />
      </div>

      {/* Cloud saves: manual upload/download only, personal edition only */}
      {ALLOW_CUSTOM_CONTENT && <CloudSavePanel season={world.seasonState.seasonNumber} />}

      {/* Danger zone */}
      <div className="bg-[var(--surface-panel)] rounded-lg border border-red-900/30 p-4">
        <h3 className="text-xs font-semibold text-red-400 uppercase tracking-wider mb-3">危险操作</h3>
        {!showConfirm ? (
          <button
            disabled={isAdvancing}
            onClick={() => setShowConfirm(true)}
            className="w-full px-4 py-2 bg-red-900/30 hover:bg-red-900/50 disabled:opacity-50 disabled:cursor-not-allowed text-red-400 text-sm rounded-lg transition-colors cursor-pointer"
          >
            重置游戏
            <span className="block text-[10px] text-red-500/60 mt-0.5">删除所有存档数据，重新开始</span>
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-red-400">确定要删除所有数据吗？此操作不可撤销。</p>
            <div className="flex gap-2">
              <button
                disabled={isAdvancing}
                onClick={() => { resetGame(); setShowConfirm(false); }}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm rounded-lg transition-colors cursor-pointer"
              >
                确认删除
              </button>
              <button
                onClick={() => setShowConfirm(false)}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-300 text-sm rounded-lg transition-colors cursor-pointer"
              >
                取消
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Credits */}
      <div className="text-center text-xs text-slate-600 py-4">
        <p>{__APP_BRAND__.fullName}</p>
        <p className="mt-1">v{APP_VERSION} · {EDITION_LABEL} · {PRESET_ID} · by KurtDubain</p>
      </div>
    </PageShell>
  );
}

function StatCard({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="bg-slate-700/30 rounded-lg p-2.5 text-center">
      <div className={`font-bold text-slate-100 truncate ${small ? 'text-xs' : 'text-lg'}`} title={value}>{value}</div>
      <div className="text-[10px] text-slate-500 mt-0.5">{label}</div>
    </div>
  );
}

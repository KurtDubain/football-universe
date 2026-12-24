import { useEffect, useRef, useState } from 'react';
import { setAppUpdateBlocker, useGameStore } from '../store/game-store';
import { importCurrentSave } from '../store/save-backup';
import { SAVE_STORAGE_KEY } from '../store/save-schema';
import {
  DEFAULT_CLOUD_SAVE_BASE_URL,
  clearCloudSaveConfig,
  deleteCloudSave,
  downloadCloudSave,
  listCloudSaves,
  readCloudSaveConfig,
  uploadCurrentSave,
  writeCloudSaveConfig,
  type CloudSaveConfig,
  type CloudSavePhase,
  type CloudSaveProgress,
  type CloudSaveSummary,
} from '../services/cloud-saves';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '未知大小';
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/** 进度里的 0 字节要显示成「0 KB」，不能落到「未知大小」。 */
function formatProgressBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  return formatBytes(bytes);
}

function formatSavedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '未知时间' : date.toLocaleString('zh-CN');
}

type PanelProgress = CloudSaveProgress & { speed: number };

const PHASE_LABEL: Record<CloudSavePhase, string> = {
  pack: '正在打包存档…',
  upload: '正在上传',
  download: '正在下载',
  write: '正在写入本机…',
};

function progressLabel(progress: PanelProgress): string {
  const label = PHASE_LABEL[progress.phase];
  const counted = progress.phase === 'upload' || progress.phase === 'download';
  if (!counted || progress.total <= 0) return label;
  const speed = progress.speed > 0 ? ` · ${formatProgressBytes(Math.round(progress.speed))}/s` : '';
  return `${label} ${formatProgressBytes(progress.loaded)} / ${formatProgressBytes(progress.total)}${speed}`;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/**
 * 云存档面板：手动上传 / 下载，接在设置页已有的导出与导入之上。
 * 令牌只存在本机浏览器里；下载仍然走 `importCurrentSave` 的存档闸门，
 * 所以版本不对的云端存档会被原样拒绝，而不是被悄悄写进本机。
 *
 * 传输期间显示阶段、已传字节与速度，并允许取消：14 季存档的上传体有十几 MB，
 * 没有进度的话界面只会一直灰着。
 */
export default function CloudSavePanel({ season }: { season: number }) {
  const [config, setConfig] = useState<CloudSaveConfig | null>(() => readCloudSaveConfig());
  const [baseUrl, setBaseUrl] = useState(() => readCloudSaveConfig()?.baseUrl ?? DEFAULT_CLOUD_SAVE_BASE_URL);
  const [token, setToken] = useState('');
  const [name, setName] = useState('');
  const [saves, setSaves] = useState<CloudSaveSummary[] | null>(null);
  const [gzip, setGzip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<PanelProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const progressRef = useRef<{ phase: CloudSavePhase | null; startedAt: number }>({ phase: null, startedAt: 0 });

  // 传输中途被自动更新刷新会掐断上传下载，所以传输期间挡住更新刷新。
  useEffect(() => {
    setAppUpdateBlocker('cloud-save-transfer', busy);
    return () => setAppUpdateBlocker('cloud-save-transfer', false);
  }, [busy]);

  useEffect(() => {
    if (!config) return;
    let cancelled = false;
    listCloudSaves(config)
      .then((list) => {
        if (cancelled) return;
        setSaves(list.saves);
        setGzip(list.gzip);
      })
      .catch((error: unknown) => {
        if (!cancelled) setMessage(error instanceof Error ? error.message : '读取云端列表失败');
      });
    return () => { cancelled = true; };
  }, [config]);

  function reportProgress(next: CloudSaveProgress): void {
    const now = performance.now();
    if (progressRef.current.phase !== next.phase) {
      progressRef.current = { phase: next.phase, startedAt: now };
    }
    const elapsedSeconds = (now - progressRef.current.startedAt) / 1000;
    const counted = next.phase === 'upload' || next.phase === 'download';
    const speed = counted && elapsedSeconds > 0.3 ? next.loaded / elapsedSeconds : 0;
    setProgress({ ...next, speed });
  }

  function beginTransfer(): AbortController {
    const controller = new AbortController();
    abortRef.current = controller;
    progressRef.current = { phase: null, startedAt: performance.now() };
    return controller;
  }

  function endTransfer(): void {
    abortRef.current = null;
    progressRef.current = { phase: null, startedAt: 0 };
    setProgress(null);
  }

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setMessage(isAbortError(error) ? '已取消' : error instanceof Error ? error.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  const handleConnect = () => run(async () => {
    if (token.trim().length === 0) {
      setMessage('请先填写令牌');
      return;
    }
    const next: CloudSaveConfig = { baseUrl, token: token.trim() };
    writeCloudSaveConfig(next);
    const stored = readCloudSaveConfig();
    setConfig(stored);
    setToken('');
    const list = await listCloudSaves(next);
    setSaves(list.saves);
    setGzip(list.gzip);
    setMessage(`已连接，云端有 ${list.saves.length} 份存档`);
  });

  const handleRefresh = () => run(async () => {
    if (!config) return;
    const list = await listCloudSaves(config);
    setSaves(list.saves);
    setGzip(list.gzip);
    setMessage(`云端有 ${list.saves.length} 份存档`);
  });

  const handleUpload = () => run(async () => {
    if (!config) return;
    const label = name.trim() || `第 ${season} 赛季 · ${new Date().toLocaleString('zh-CN')}`;
    const controller = beginTransfer();
    try {
      const meta = await uploadCurrentSave(config, {
        name: label,
        season,
        gzip,
        signal: controller.signal,
        onProgress: reportProgress,
      });
      setName('');
      const list = await listCloudSaves(config);
      setSaves(list.saves);
      setGzip(list.gzip);
      setMessage(`已上传「${meta.name}」`);
    } finally {
      endTransfer();
    }
  });

  const handleDownload = (summary: CloudSaveSummary) => run(async () => {
    if (!config) return;
    // 下载是「换存储 + 刷新」，在途推进的写入会把旧世界写回来，所以推进期间不接。
    if (useGameStore.getState().isAdvancing) {
      setMessage('正在推进，请等推进结束后再下载覆盖。');
      return;
    }
    if (!window.confirm(`下载「${summary.name}」会覆盖本机当前存档，确定继续吗？`)) return;
    const controller = beginTransfer();
    try {
      const text = await downloadCloudSave(config, summary.id, {
        expectedBytes: summary.bytes,
        signal: controller.signal,
        onProgress: reportProgress,
      });
      setProgress({ phase: 'write', loaded: 0, total: 0, speed: 0 });
      // 写入本机是同步的校验 + 压缩（十几 MB 存档约一秒多），先把这一帧画出来再开始。
      await new Promise<void>((resolve) => { requestAnimationFrame(() => setTimeout(resolve, 0)); });
      // 下载前那次确认隔着一整段传输，期间本机可能已经推进或重置过；写入前再问一次。
      if (!window.confirm(`「${summary.name}」已下载完成。现在会覆盖本机当前存档并刷新页面，且无法撤销。确定写入吗？`)) return;
      // 整段传输期间本机可能已经开始推进，写入前再核一次。
      if (useGameStore.getState().isAdvancing) {
        setMessage('正在推进，请等推进结束后再下载覆盖。');
        return;
      }
      importCurrentSave(SAVE_STORAGE_KEY, text);
      window.location.reload();
    } finally {
      endTransfer();
    }
  });

  const handleDelete = (summary: CloudSaveSummary) => run(async () => {
    if (!config) return;
    if (!window.confirm(`删除云端「${summary.name}」？本机存档不受影响。`)) return;
    await deleteCloudSave(config, summary.id);
    const list = await listCloudSaves(config);
    setSaves(list.saves);
    setGzip(list.gzip);
    setMessage(`已删除「${summary.name}」`);
  });

  const handleDisconnect = () => {
    clearCloudSaveConfig();
    setConfig(null);
    setSaves(null);
    setGzip(false);
    setMessage('已断开连接，本机存档不受影响');
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const inputClass = 'w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder:text-slate-500';
  const buttonClass = 'px-4 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-slate-200 text-sm rounded-lg transition-colors cursor-pointer';
  const percent = progress && progress.total > 0
    ? Math.min(100, (progress.loaded / progress.total) * 100)
    : 0;

  return (
    <div className="bg-[var(--surface-panel)] rounded-lg border border-slate-700 p-4">
      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">云存档</h3>
      <p className="text-xs text-slate-500 mb-3">
        手动上传与下载，不会自动同步。上传的是当前存档的完整副本；下载会覆盖本机当前存档。
      </p>

      {!config ? (
        <div className="space-y-2">
          <label className="block text-xs text-slate-400" htmlFor="cloud-save-base-url">服务地址</label>
          <input
            id="cloud-save-base-url"
            className={inputClass}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder={DEFAULT_CLOUD_SAVE_BASE_URL}
          />
          <label className="block text-xs text-slate-400" htmlFor="cloud-save-token">令牌</label>
          <input
            id="cloud-save-token"
            className={inputClass}
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="只保存在这台浏览器里"
          />
          <button className={`${buttonClass} w-full text-left`} onClick={handleConnect} disabled={busy}>
            保存并连接
            <span className="block text-[10px] text-slate-500 mt-0.5">连上后可以上传当前存档、下载云端存档</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`第 ${season} 赛季 · 现在`}
              aria-label="存档名称"
            />
            <button className={`${buttonClass} shrink-0`} onClick={handleUpload} disabled={busy}>上传当前存档</button>
          </div>
          <div className="flex gap-2">
            <button className={buttonClass} onClick={handleRefresh} disabled={busy}>刷新列表</button>
            <button className={buttonClass} onClick={handleDisconnect} disabled={busy}>断开连接</button>
          </div>

          {saves === null ? (
            <p className="text-xs text-slate-500">正在读取云端列表...</p>
          ) : saves.length === 0 ? (
            <p className="text-xs text-slate-500">云端还没有存档。</p>
          ) : (
            <ul className="space-y-2">
              {saves.map((summary) => (
                <li
                  key={summary.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-700/70 bg-slate-800/40 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm text-slate-200">{summary.name}</div>
                    <div className="text-[10px] text-slate-500">
                      第 {summary.season} 赛季 · {formatSavedAt(summary.savedAt)} · {formatBytes(summary.bytes)}
                      {summary.appVersion ? ` · v${summary.appVersion}` : ''}
                      {summary.schemaVersion ? ` · 存档 ${summary.schemaVersion}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button className={buttonClass} onClick={() => handleDownload(summary)} disabled={busy}>下载</button>
                    <button className={buttonClass} onClick={() => handleDelete(summary)} disabled={busy}>删除</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {progress && (
        <div className="mt-2">
          {percent > 0 && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-700">
              {/*
                刻意不加 CSS 过渡：下载时字节流事件很密，每次更新都会打断上一段过渡，
                实测条子会一直停在个位数百分比（内联宽度 99.8% 时渲染只有 9.3%）。
                直接按百分比渲染，进度条才跟得上真实的字节进度。
              */}
              <div className="h-full bg-emerald-500" style={{ width: `${percent.toFixed(1)}%` }} />
            </div>
          )}
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500 tabular-nums">{progressLabel(progress)}</span>
            <button
              className="shrink-0 text-[10px] text-slate-400 hover:text-blue-300 cursor-pointer"
              onClick={handleCancel}
            >
              取消
            </button>
          </div>
        </div>
      )}

      {message && <p className="mt-2 text-xs text-slate-400">{message}</p>}
    </div>
  );
}

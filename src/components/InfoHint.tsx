import { useId, useState, type ReactNode } from 'react';

/**
 * 标题旁的小问号：解释这段数据受存档裁剪规则影响的口径。
 *
 * 悬停、聚焦和点击都能展开——桌面端不必先点一次，触屏端点一下即可；
 * 失焦、按 Esc 或移开鼠标都会收起。面板挂在触发器的悬浮层里，
 * 鼠标移到面板上不会把它关掉。
 */
export default function InfoHint({
  label,
  children,
  align = 'left',
}: {
  /** 触发按钮的无障碍名称，例如「数据说明」。 */
  label: string;
  children: ReactNode;
  /** 面板向哪一侧展开；标题靠左时用 left，靠右时用 right。 */
  align?: 'left' | 'right';
}) {
  const [pinned, setPinned] = useState(false);
  const [active, setActive] = useState(false);
  const panelId = useId();
  const open = pinned || active;

  const close = () => {
    setPinned(false);
    setActive(false);
  };

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setPinned(current => !current)}
        onFocus={() => setActive(true)}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-600/70 bg-slate-800/80 text-[11px] font-semibold leading-none text-slate-400 transition-colors hover:border-slate-500 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        ?
      </button>
      {open && (
        <span
          id={panelId}
          role="tooltip"
          className={`absolute top-full z-30 mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-600/70 bg-slate-900 p-2.5 text-left text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {children}
        </span>
      )}
    </span>
  );
}

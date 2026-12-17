import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { playUiFeedback } from '../feedback/game-feedback';

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

type PageWidth = 'narrow' | 'standard' | 'wide' | 'full';

const pageWidthClass: Record<PageWidth, string> = {
  narrow: 'max-w-3xl',
  standard: 'max-w-5xl',
  wide: 'max-w-6xl',
  full: 'max-w-none',
};

interface PageShellProps extends HTMLAttributes<HTMLDivElement> {
  width?: PageWidth;
}

export function PageShell({ width = 'standard', className, ...props }: PageShellProps) {
  return (
    <div
      data-ui="page-shell"
      className={cx('ui-page-shell', pageWidthClass[width], className)}
      {...props}
    />
  );
}

interface PageHeaderProps {
  title: ReactNode;
  icon?: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, icon, description, meta, actions, className }: PageHeaderProps) {
  return (
    <header data-ui="page-header" className={cx('ui-page-header', className)}>
      <div className="flex min-w-0 items-center gap-3">
        {icon && <div className="ui-page-icon" aria-hidden="true">{icon}</div>}
        <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="ui-page-title">{title}</h1>
          {meta && <div className="ui-page-meta tabular-nums">{meta}</div>}
        </div>
        {description && <div className="ui-page-description">{description}</div>}
        </div>
      </div>
      {actions && <div className="ui-page-actions">{actions}</div>}
    </header>
  );
}

interface SectionHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function SectionHeader({ title, description, actions, className }: SectionHeaderProps) {
  return (
    <div data-ui="section-header" className={cx('ui-section-header', className)}>
      <div className="min-w-0">
        <h2 className="ui-section-title">{title}</h2>
        {description && <div className="ui-section-description">{description}</div>}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

type PanelTone = 'default' | 'subtle' | 'floating';

interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  tone?: PanelTone;
  padded?: boolean;
}

export function Panel({ tone = 'default', padded = true, className, ...props }: PanelProps) {
  return (
    <div
      data-ui="panel"
      data-tone={tone}
      className={cx('ui-panel', padded && 'ui-panel-padded', className)}
      {...props}
    />
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  stretch?: boolean;
  scrollable?: boolean;
}

export function IcpFiling() {
  if (typeof __ICP_FILING_ENABLED__ === 'undefined' || !__ICP_FILING_ENABLED__) return null;
  return (
    <div data-testid="icp-filing" data-floating-advance-obstacle className="shrink-0 px-3 py-3 text-center text-[12px] font-normal text-slate-500">
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center whitespace-nowrap">
        冀ICP备2023028175号-1
      </a>
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  stretch = false,
  scrollable = false,
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef(new Map<string, HTMLButtonElement>());
  const [scrollEdges, setScrollEdges] = useState({ atStart: true, atEnd: true });

  const updateScrollEdges = useCallback(() => {
    const element = containerRef.current;
    if (!element || !scrollable) return;
    setScrollEdges({
      atStart: element.scrollLeft <= 2,
      atEnd: element.scrollLeft + element.clientWidth >= element.scrollWidth - 2,
    });
  }, [scrollable]);

  // tab 模式下整个 tablist 只占一个 Tab 停靠点，方向键在选项间移动。
  // 之前每个选项各自是一个停靠点，一屏十几个分段控件会把键盘用户困在原地。
  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled = options.filter(option => !option.disabled);
    if (enabled.length === 0) return;
    const currentIndex = enabled.findIndex(option => option.value === value);
    const lastIndex = enabled.length - 1;
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        nextIndex = currentIndex >= lastIndex ? 0 : currentIndex + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        nextIndex = currentIndex <= 0 ? lastIndex : currentIndex - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = lastIndex;
        break;
      default:
        return;
    }
    event.preventDefault();
    const next = enabled[nextIndex];
    optionRefs.current.get(next.value)?.focus();
    if (next.value === value) return;
    playUiFeedback('selection');
    onChange(next.value);
  }, [onChange, options, value]);

  // 受控值不在选项里时退回第一个可用项，否则整个控件会从 Tab 序列里消失。
  const tabbableValue = options.some(option => option.value === value)
    ? value
    : options.find(option => !option.disabled)?.value;

  useEffect(() => {
    const element = containerRef.current;
    if (!element || !scrollable) return;

    const selected = element.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    // 全局 CSS 的 scroll-behavior: auto !important 管不到 JS 显式传入的 smooth。
    const reduceMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    selected?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'nearest' });
    const frame = window.requestAnimationFrame(updateScrollEdges);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateScrollEdges);
    observer?.observe(element);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [scrollable, updateScrollEdges, value]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      data-ui="segmented-control"
      data-scroll-start={scrollEdges.atStart}
      data-scroll-end={scrollEdges.atEnd}
      onScroll={updateScrollEdges}
      onKeyDown={handleKeyDown}
      className={cx(
        'ui-segmented',
        stretch && 'ui-segmented-stretch',
        scrollable && 'ui-segmented-scrollable',
        className,
      )}
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              if (element) optionRefs.current.set(option.value, element);
              else optionRefs.current.delete(option.value);
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={option.value === tabbableValue ? 0 : -1}
            disabled={option.disabled}
            onClick={() => {
              if (selected) return;
              playUiFeedback('selection');
              onChange(option.value);
            }}
            className="ui-segmented-option"
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

type StatusTone = 'neutral' | 'action' | 'success' | 'warning' | 'danger' | 'honor';

interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusTone;
}

export function StatusBadge({ tone = 'neutral', className, ...props }: StatusBadgeProps) {
  return (
    <span
      data-ui="status-badge"
      data-tone={tone}
      className={cx('ui-status-badge tabular-nums', className)}
      {...props}
    />
  );
}

interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, icon, className }: EmptyStateProps) {
  return (
    <div data-ui="empty-state" className={cx('ui-empty-state', className)}>
      {icon && <div className="ui-empty-state-icon" aria-hidden="true">{icon}</div>}
      <div className="ui-empty-state-title">{title}</div>
      {description && <div className="ui-empty-state-description">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

interface LoadingSkeletonProps extends HTMLAttributes<HTMLDivElement> {
  fullPage?: boolean;
}

export function LoadingSkeleton({ fullPage = false, className, ...props }: LoadingSkeletonProps) {
  return (
    <div
      role="status"
      aria-label="正在加载页面"
      className={cx('ui-loading-shell', fullPage && 'ui-loading-full-page', className)}
      {...props}
    >
      <span className="sr-only">正在加载...</span>
      <div className="ui-loading-content animate-pulse motion-reduce:animate-none" aria-hidden="true">
        <div className="ui-skeleton h-7 w-32" />
        <div className="ui-skeleton h-20" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="ui-skeleton h-36" />
          <div className="ui-skeleton h-36" />
        </div>
      </div>
    </div>
  );
}

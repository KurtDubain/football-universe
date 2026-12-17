import { useCallback, useEffect, useRef, useState } from 'react';

export interface ScrollEdges {
  atStart: boolean;
  atEnd: boolean;
}

/**
 * 横向滚动容器两端的到达状态，用来挂 `.ui-scroll-hint` 的 mask 渐隐。
 *
 * 内容没有溢出时两端都是 true，调用方据此不加任何遮罩；只在一端到头时
 * 渐隐另一侧。元素自身与首个子元素的尺寸变化都会重算，所以表格行数变化、
 * 晋级图列数变化不需要调用方再手动刷新。
 */
export function useScrollEdges<T extends HTMLElement>(enabled = true, contentKey?: unknown) {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState<ScrollEdges>({ atStart: true, atEnd: true });

  const update = useCallback(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const atStart = element.scrollLeft <= 2;
    const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 2;
    // 滚动事件很密，状态没变就不重渲染。
    setEdges(previous => (previous.atStart === atStart && previous.atEnd === atEnd ? previous : { atStart, atEnd }));
  }, [enabled]);

  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;

    const frame = window.requestAnimationFrame(update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    const content = element.firstElementChild;
    if (content) observer?.observe(content);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
    // contentKey 变化说明容器里的内容整体换了（例如切换结果类型），
    // 重新观察新的首个子元素。
  }, [contentKey, enabled, update]);

  return { ref, edges, update };
}

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface ViewportOptions {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  hidden: boolean;
  layerColumnWidth: number;
  timelineCellWidth: number;
  totalFrames: number;
}

export function useTimelineViewport({
  scrollContainerRef, hidden, layerColumnWidth, timelineCellWidth, totalFrames
}: ViewportOptions) {
  const [rowWindow, setRowWindow] = useState({ first: 0, end: 14 });
  const [visRange, setVisRange] = useState<{ start: number; end: number }>({ start: 1, end: 80 });
  const scrollRafRef = useRef<number | null>(null);

  // Sync horizontal virtualized frame window on scroll, resize, zoom, or totalFrames change
  const syncVisibleFrames = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || hidden) return;
    const viewW = Math.max(320, el.clientWidth - layerColumnWidth);
    const first = Math.max(0, Math.floor(el.scrollTop / 26) - 3);
    const rowEnd = first + Math.ceil(el.clientHeight / 26) + 7;
    setRowWindow(prev => prev.first === first && prev.end === rowEnd ? prev : { first, end: rowEnd });
    const scrollX = Math.max(0, el.scrollLeft);
    const overscan = 12;
    const start = Math.max(1, Math.floor(scrollX / timelineCellWidth) + 1 - overscan);
    const end = Math.min(totalFrames, Math.ceil((scrollX + viewW) / timelineCellWidth) + 1 + overscan);
    setVisRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [scrollContainerRef, timelineCellWidth, totalFrames, hidden, layerColumnWidth]);

  useEffect(() => {
    syncVisibleFrames();
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        syncVisibleFrames();
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => syncVisibleFrames());
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [scrollContainerRef, syncVisibleFrames]);

  const visStart = Math.max(1, Math.min(totalFrames, visRange.start));
  const visEnd = Math.max(visStart, Math.min(totalFrames, visRange.end));
  // Memoized so panel re-renders (playback frame, hover preview) keep the same
  // viewport identity and memoized tracks can bail out.
  const viewport = useMemo(() => ({
    gridWidth: totalFrames * timelineCellWidth,
    leftSpacerPx: (visStart - 1) * timelineCellWidth,
    visStart, visEnd,
    visibleFrames: Array.from({ length: visEnd - visStart + 1 }, (_, i) => visStart + i),
    timelineCellWidth, totalFrames
  }), [visStart, visEnd, timelineCellWidth, totalFrames]);
  return { rowWindow, viewport, syncVisibleFrames };
}

import { useLayoutEffect, useRef, useState } from 'react';

// Keep row geometry and names available for drag, keyboard and range selection.
// Mount the expensive SVG controls and canvases only near the visible area.
const callbacks = new WeakMap<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;
export function useLayerRow(lazy: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!lazy || !row) return;
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin: '240px' });
    callbacks.set(row, next => {
      // Keep a pen's capture target mounted through edge scrolling.
      if (!next && (row.dataset.moving || row.matches(':focus-within'))) return;
      setVisible(next);
    });
    observer.observe(row);
    return () => {
      callbacks.delete(row);
      observer?.unobserve(row);
    };
  }, [lazy]);
  return { ref, show: !lazy || visible };
}

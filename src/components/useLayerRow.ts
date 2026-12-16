import { useLayoutEffect, useRef, useState } from 'react';

// Keep row geometry and names available for drag, keyboard and range selection.
// Mount the expensive SVG controls and canvases only near the visible area.
const callbacks = new WeakMap<Element, (visible?: boolean) => void>();
let observer: IntersectionObserver | undefined;

// A stationary offscreen row won't receive another intersection on release.
export function endLayerRowMove(row: HTMLElement) {
  delete row.dataset.moving;
  callbacks.get(row)?.();
}

export function useLayerRow(lazy: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!lazy || !row) return;
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin: '240px' });
    let intersecting = false;
    const onFocusOut = () => {
      // Focus may be moving between two controls in this same row.
      queueMicrotask(() => {
        if (callbacks.get(row) === update) update();
      });
    };
    const update = (next = intersecting) => {
      intersecting = next;
      if (!next && row.matches(':focus-within')) {
        row.addEventListener('focusout', onFocusOut);
        return;
      }
      row.removeEventListener('focusout', onFocusOut);
      // Keep a pen's capture target mounted through edge scrolling.
      if (!next && row.dataset.moving) return;
      setVisible(next);
    };
    callbacks.set(row, update);
    observer.observe(row);
    return () => {
      row.removeEventListener('focusout', onFocusOut);
      callbacks.delete(row);
      observer?.unobserve(row);
    };
  }, [lazy]);
  return { ref, show: !lazy || visible };
}

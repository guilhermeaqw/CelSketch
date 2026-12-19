import type { MutableRefObject } from 'react';

export type GestureCleanup = MutableRefObject<(() => void) | null>;

export function trackPointer(
  active: GestureCleanup,
  move: (event: PointerEvent) => void,
  finish?: (event?:Event) => void,
  handle?: Element
) {
  const stop = (event?:Event) => {
    finish?.(event);
    if (handle) {
      window.removeEventListener('blur', stop);
      handle.removeEventListener('lostpointercapture', stop);
    }
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    active.current = null;
  };
  active.current?.();
  active.current = stop;
  if (handle) {
    window.addEventListener('blur', stop);
    handle.addEventListener('lostpointercapture', stop);
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  return stop;
}

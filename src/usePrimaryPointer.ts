import { useEffect, useRef } from 'react';

export function usePrimaryPointer() {
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const track = (e: PointerEvent) => {
      if (e.isPrimary) pointer.current = { x: e.clientX, y: e.clientY };
    };
    const leave = (e: PointerEvent) => {
      if (e.isPrimary && !e.relatedTarget) pointer.current = null;
    };
    window.addEventListener('pointermove', track, true);
    window.addEventListener('pointerout', leave, true);
    return () => {
      window.removeEventListener('pointermove', track, true);
      window.removeEventListener('pointerout', leave, true);
    };
  }, []);

  return pointer;
}

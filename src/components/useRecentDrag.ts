import { useRef, useState } from 'react';

export function useRecentDrag(moveRecent: (from: number, to: number) => void) {
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const didDragRef = useRef(false);

  const startRecentDrag = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let currentOver = idx;

    const onMove = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        active = true;
        didDragRef.current = true;
        setDraggingIdx(idx);
        setDragOverIdx(idx);
      }
      if (!active) return;

      for (const [i, el] of cardRefs.current.entries()) {
        const r = el.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
          currentOver = i;
          setDragOverIdx(i);
          break;
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (active && currentOver !== idx) {
        moveRecent(idx, currentOver);
      }
      setDraggingIdx(null);
      setDragOverIdx(null);
      if (active) {
        window.setTimeout(() => {
          didDragRef.current = false;
        }, 60);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return { draggingIdx, dragOverIdx, cardRefs, didDragRef, startRecentDrag };
}

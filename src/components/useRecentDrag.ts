import { useRef, useState } from 'react';

export function useRecentDrag(moveRecent: (from: number, to: number) => void) {
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const didDragRef = useRef(false);

  const startRecentDrag = (idx: number, e: React.PointerEvent<HTMLDivElement>, sortable: boolean, moveTo: (id:string)=>void) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let currentOver = idx;
    let folder: HTMLElement | null = null;
    const target = (ev:PointerEvent) => document.elementFromPoint(ev.clientX,ev.clientY)
      ?.closest<HTMLElement>('[data-library-folder]') ?? null;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        active = true;
        didDragRef.current = true;
        setDraggingIdx(idx);
        setDragOverIdx(idx);
      }
      if (!active) return;

      const next = target(ev);
      if (next !== folder) {
        folder?.removeAttribute('data-drop');
        folder = next;
        folder?.setAttribute('data-drop','true');
      }
      currentOver = idx;
      if (folder || !sortable) { setDragOverIdx(null); return; }
      for (const [i, el] of cardRefs.current.entries()) {
        const r = el.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
          currentOver = i;
          setDragOverIdx(i);
          break;
        }
      }
    };

    const onUp = (ev:PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      folder?.removeAttribute('data-drop');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (active && ev.type === 'pointerup') {
        const destination = target(ev)?.dataset.libraryFolder;
        if (destination !== undefined) moveTo(destination);
        else if (sortable && currentOver !== idx) moveRecent(idx, currentOver);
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

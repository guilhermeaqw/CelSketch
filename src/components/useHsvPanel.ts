import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

function panelPosition(panel: HTMLElement, x: number, y: number) {
  const { offsetWidth: width, offsetHeight: height } = panel;
  return {
    x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
    y: Math.max(40, Math.min(y, window.innerHeight - height - 8))
  };
}

export function useHsvPanel(hsvModalOpen: boolean) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ pointer: number; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!hsvModalOpen || !panel) return;
    const previous = document.activeElement;
    panel.querySelector<HTMLInputElement>('input[type="range"]')?.focus({ preventScroll: true });
    const reposition = () => {
      const rect = panel.getBoundingClientRect();
      const next = panelPosition(panel, rect.left, rect.top);
      if (next.x !== rect.left || next.y !== rect.top) setPos(next);
    };
    reposition();
    const observer = new ResizeObserver(reposition);
    observer.observe(panel);
    window.addEventListener('resize', reposition);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', reposition);
      if (previous instanceof HTMLElement && previous.isConnected &&
          (panel.contains(document.activeElement) || document.activeElement === document.body)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [hsvModalOpen]);

  // Draggable header pointer handlers
  const handleHeaderPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || dragRef.current || (e.target as Element).closest('button')) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointer: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleHeaderPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel || dragRef.current?.pointer !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPos(panelPosition(panel, dragRef.current.origX + dx, dragRef.current.origY + dy));
  };

  const handleHeaderPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointer === e.pointerId) dragRef.current = null;
  };

  return { pos, panelRef, handleHeaderPointerDown, handleHeaderPointerMove, handleHeaderPointerUp };
}

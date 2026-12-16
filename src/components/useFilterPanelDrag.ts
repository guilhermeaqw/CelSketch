import { useRef, useState, type PointerEvent } from 'react';

export function useFilterPanelDrag(rightInset: number, bottomInset: number) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const handleHeaderPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const handleHeaderPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const nextX = Math.max(8, Math.min(window.innerWidth - rightInset, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
    const nextY = Math.max(40, Math.min(window.innerHeight - bottomInset, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
    setPos({ x: nextX, y: nextY });
  };
  const handleHeaderPointerUp = () => {
    dragRef.current = null;
  };

  return { pos, panelRef, handleHeaderPointerDown, handleHeaderPointerMove, handleHeaderPointerUp };
}

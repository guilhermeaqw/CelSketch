import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';
import type { Point } from '../types/harmony';

interface ViewportOptions {
  pos: Point[];
  width: (index: number) => number;
  height: (index: number) => number;
  isDragging: () => boolean;
}

export function useBrushNodeViewport({ pos, width, height, isDragging }: ViewportOptions) {
  const scroll = useRef<HTMLDivElement>(null);
  const pointer = useRef<Point>();
  const pan = useRef<{ id: number; x: number; y: number }>();
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [menu, showMenu] = useState<Point | null>(null);

  function local(x: number, y: number) {
    return { x: (x - view.x) / view.z, y: (y - view.y) / view.z };
  }

  function frame() {
    const box = scroll.current!;
    const left = Math.min(...pos.map(p => p.x));
    const top = Math.min(...pos.map(p => p.y));
    const w = Math.max(...pos.map((p, i) => p.x + width(i))) - left;
    const h = Math.max(...pos.map((p, i) => p.y + height(i))) - top;
    const z = Math.max(0.05, Math.min(1, (box.clientWidth - 44) / w, (box.clientHeight - 44) / h));
    setView({
      x: (box.clientWidth - w * z) / 2 - left * z,
      y: (box.clientHeight - h * z) / 2 - top * z,
      z
    });
  }

  function endPan(box: HTMLDivElement, id: number) {
    if (pan.current?.id !== id) return;
    pan.current = undefined;
    delete box.dataset.panning;
    if (box.hasPointerCapture(id)) box.releasePointerCapture(id);
  }

  useLayoutEffect(() => {
    const box = scroll.current!;
    function wheel(e: WheelEvent) {
      if ((e.target as HTMLElement).closest('.node-picker')) return;
      e.preventDefault();
      if (pan.current || isDragging()) return;
      const rect = box.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      setView(v => {
        const z = Math.max(0.05, Math.min(3, v.z * Math.exp(-Math.sign(e.deltaY) * 0.14)));
        return { z, x: x - (x - v.x) * z / v.z, y: y - (y - v.y) * z / v.z };
      });
    }
    const releaseSpace = (e: KeyboardEvent) => {
      if (e.code === 'Space') delete box.dataset.hand;
    };
    const reset = () => {
      delete box.dataset.hand;
      if (pan.current) endPan(box, pan.current.id);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keyup', releaseSpace, true);
    window.addEventListener('blur', reset);
    return () => {
      box.removeEventListener('wheel', wheel);
      window.removeEventListener('keyup', releaseSpace, true);
      window.removeEventListener('blur', reset);
    };
  }, [isDragging]);

  const scrollEvents: HTMLAttributes<HTMLDivElement> = {
    onContextMenu(e) {
      e.preventDefault();
      e.stopPropagation();
      if ((e.target as HTMLElement).closest('section,.node-picker')) return;
      const rect = e.currentTarget.getBoundingClientRect();
      showMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    },
    onPointerDownCapture(e) {
      if (menu || pan.current || isDragging()) return;
      const box = e.currentTarget;
      const blank = !(e.target as Element).closest('section,.node-picker');
      const primary = e.button === 0 && e.isPrimary;
      if (e.button !== 1 && !(primary && (box.dataset.hand || (blank && e.pointerType === 'pen')))) return;
      e.preventDefault();
      e.stopPropagation();
      box.focus({ preventScroll: true });
      box.setPointerCapture(e.pointerId);
      pan.current = { id: e.pointerId, x: e.clientX - view.x, y: e.clientY - view.y };
      box.dataset.panning = 'true';
    },
    onPointerMove(e) {
      const rect = e.currentTarget.getBoundingClientRect();
      pointer.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const p = pan.current;
      if (p?.id === e.pointerId) setView({ ...view, x: e.clientX - p.x, y: e.clientY - p.y });
    },
    onPointerUp: e => endPan(e.currentTarget, e.pointerId),
    onPointerCancel: e => endPan(e.currentTarget, e.pointerId),
    onLostPointerCapture: e => endPan(e.currentTarget, e.pointerId)
  };

  return { scroll, pointer, pan, view, setView, menu, showMenu, local, frame, scrollEvents };
}

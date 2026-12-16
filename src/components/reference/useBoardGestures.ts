import { useState } from 'react';
import { trackPointer, type GestureCleanup } from './trackPointer';
import type { RefItem } from './types';

interface BoardGestures {
  itemsRef: React.MutableRefObject<RefItem[]>;
  selectedIdsRef: React.MutableRefObject<string[]>;
  setItems: React.Dispatch<React.SetStateAction<RefItem[]>>;
  setSelectedIds: (ids: string[]) => void;
  showToast: (message: string) => void;
  activeCleanupRef: GestureCleanup;
  boardRef: React.RefObject<HTMLDivElement>;
  boardZoomRef: React.MutableRefObject<number>;
  boardPanRef: React.MutableRefObject<{ x: number; y: number }>;
  setBoardPan: (pan: { x: number; y: number }) => void;
  setEditingNoteId: (id: null) => void;
  setEditingGroupId: (id: null) => void;
  spaceHeld: boolean;
  rHeld: boolean;
  dropperMode: boolean;
}

export function useBoardGestures({
  itemsRef, selectedIdsRef, setItems, setSelectedIds, showToast, activeCleanupRef,
  boardRef, boardZoomRef, boardPanRef, setBoardPan, setEditingNoteId, setEditingGroupId,
  spaceHeld, rHeld, dropperMode
}: BoardGestures) {
  const [marqueeBox, setMarqueeBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const handleBoardPointerDown = (e: React.PointerEvent) => {
    const refHost = (e.currentTarget as HTMLElement).closest('[data-ref-window]') as HTMLElement | null;
    refHost?.focus();
    setEditingNoteId(null);
    setEditingGroupId(null);

    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      const startX = e.clientX,
        startY = e.clientY;
      const orig = { ...boardPanRef.current };
      const onMove = (ev: PointerEvent) =>
        setBoardPan({ x: orig.x + (ev.clientX - startX), y: orig.y + (ev.clientY - startY) });
      trackPointer(activeCleanupRef, onMove);
      return;
    }

    if (e.button === 0 && rHeld && selectedIdsRef.current.length > 0) {
      const target = itemsRef.current.find((it) => it.id === selectedIdsRef.current[0]);
      if (target) {
        startItemRotate(target, e, selectedIdsRef.current);
        return;
      }
    }

    if (e.button === 0 && !dropperMode) {
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (!e.shiftKey) setSelectedIds([]);
      const startClientX = e.clientX - rect.left;
      const startClientY = e.clientY - rect.top;
      const initialSel = e.shiftKey ? [...selectedIdsRef.current] : [];

      const onMove = (ev: PointerEvent) => {
        const curX = ev.clientX - rect.left;
        const curY = ev.clientY - rect.top;
        const rx = Math.min(startClientX, curX),
          ry = Math.min(startClientY, curY);
        const rw = Math.abs(curX - startClientX),
          rh = Math.abs(curY - startClientY);
        if (rw < 4 && rh < 4) return;
        setMarqueeBox({ x: rx, y: ry, w: rw, h: rh });
        const z = boardZoomRef.current || 1;
        const p = boardPanRef.current;
        const bx1 = (rx - p.x) / z,
          by1 = (ry - p.y) / z;
        const bx2 = (rx + rw - p.x) / z,
          by2 = (ry + rh - p.y) / z;
        const hits = itemsRef.current
          .filter((it) => it.x < bx2 && it.x + it.w > bx1 && it.y < by2 && it.y + it.h > by1)
          .map((it) => it.id);
        setSelectedIds(Array.from(new Set([...initialSel, ...hits])));
      };
      trackPointer(activeCleanupRef, onMove, () => setMarqueeBox(null));
    }
  };

  const startItemsDrag = (targetIds: string[], e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const refHost = (e.currentTarget as HTMLElement).closest('[data-ref-window]') as HTMLElement | null;
    refHost?.focus();
    const startX = e.clientX,
      startY = e.clientY;
    const dragSet = new Set(targetIds);
    const origMap = new Map<string, { x: number; y: number }>();
    for (const it of itemsRef.current) {
      if (dragSet.has(it.id)) origMap.set(it.id, { x: it.x, y: it.y });
    }
    const onMove = (ev: PointerEvent) => {
      const z = boardZoomRef.current || 1;
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      setItems((prev) =>
        prev.map((it) => {
          const orig = origMap.get(it.id);
          return orig ? { ...it, x: orig.x + dx, y: orig.y + dy } : it;
        })
      );
    };
    trackPointer(activeCleanupRef, onMove);
  };

  const startItemResize = (item: RefItem, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX,
      startY = e.clientY;
    const origW = item.w,
      origH = item.h;
    const ratio = origH / Math.max(1, origW);

    const onMove = (ev: PointerEvent) => {
      const z = boardZoomRef.current || 1;
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      if (item.kind === 'text') {
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, w: Math.max(120, Math.round(origW + dx)), h: Math.max(54, Math.round(origH + dy)) }
              : it
          )
        );
      } else {
        const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy / Math.max(0.1, ratio);
        const nextW = Math.max(48, origW + delta);
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, w: Math.round(nextW), h: Math.round(nextW * ratio) } : it
          )
        );
      }
    };
    trackPointer(activeCleanupRef, onMove);
  };

  const startItemRotate = (anchorItem: RefItem, e: React.PointerEvent, targetIds?: string[]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const z = boardZoomRef.current || 1;
    const p = boardPanRef.current;
    const centerScreenX = rect.left + p.x + (anchorItem.x + anchorItem.w / 2) * z;
    const centerScreenY = rect.top + p.y + (anchorItem.y + anchorItem.h / 2) * z;
    const startAngle = Math.atan2(e.clientY - centerScreenY, e.clientX - centerScreenX);
    const ids = new Set(targetIds && targetIds.length > 0 ? targetIds : [anchorItem.id]);
    const origRot = new Map<string, number>();
    for (const it of itemsRef.current) {
      if (ids.has(it.id)) origRot.set(it.id, it.rotation || 0);
    }

    const onMove = (ev: PointerEvent) => {
      const curAngle = Math.atan2(ev.clientY - centerScreenY, ev.clientX - centerScreenX);
      const deltaDeg = ((curAngle - startAngle) * 180) / Math.PI;
      let displayDeg = 0;
      setItems((prev) =>
        prev.map((it) => {
          const base = origRot.get(it.id);
          if (base === undefined) return it;
          let next = base + deltaDeg;
          if (ev.shiftKey) next = Math.round(next / 15) * 15;
          next = ((next + 180) % 360 + 360) % 360 - 180;
          displayDeg = Math.round(next);
          return { ...it, rotation: next };
        })
      );
      showToast(`Rotação: ${displayDeg}°${ev.shiftKey ? ' (15°)' : ''}`);
    };
    trackPointer(activeCleanupRef, onMove);
  };


  return { marqueeBox, handleBoardPointerDown, startItemsDrag, startItemResize, startItemRotate };
}

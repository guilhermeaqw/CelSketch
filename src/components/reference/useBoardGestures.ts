import { useState } from 'react';
import { trackPointer, type GestureCleanup } from './trackPointer';
import { dropTargets, groupAt, usedGroups } from './groupTree';
import type { RefGroup, RefItem } from './types';

interface BoardGestures {
  groupsRef: React.MutableRefObject<RefGroup[]>;
  setGroups: React.Dispatch<React.SetStateAction<RefGroup[]>>;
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
  groupsRef, setGroups, itemsRef, selectedIdsRef, setItems, setSelectedIds, showToast, activeCleanupRef,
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
      const {pointerId,clientX,clientY}=e;
      const handle=e.currentTarget as HTMLElement;
      const world=handle.querySelector<HTMLElement>('[data-ref-world]');
      if(!world)return;
      activeCleanupRef.current?.();
      if(e.isTrusted)handle.setPointerCapture(pointerId);
      const orig=boardPanRef.current;
      const zoom=boardZoomRef.current;
      let end=orig;
      handle.dataset.panning='true';
      const move=(ev:PointerEvent)=>{
        if(ev.pointerId!==pointerId)return;
        end={x:orig.x+ev.clientX-clientX,y:orig.y+ev.clientY-clientY};
        // Move the whole board as a single surface without re-rendering every card.
        world.style.transform=`translate(${end.x}px, ${end.y}px) scale(${zoom})`;
      };
      trackPointer(activeCleanupRef,move,event=>{
        if(event?.type==='pointerup')move(event as PointerEvent);
        delete handle.dataset.panning;
        boardPanRef.current=end;
        setBoardPan(end);
      },handle,pointerId);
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

  const [dropId,setDropId] = useState<string>();
  const startItemsDrag = (targetIds: string[], e: React.PointerEvent, movingGroup?:string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const refHost = (e.currentTarget as HTMLElement).closest('[data-ref-window]') as HTMLElement | null;
    refHost?.focus();
    const startX = e.clientX,
      startY = e.clientY;
    const dragSet = new Set(targetIds);
    // Freeze hit areas so dragging a member cannot stretch its own target.
    const frames = dropTargets(groupsRef.current,itemsRef.current,movingGroup);
    const rect = boardRef.current?.getBoundingClientRect();
    const hit = (ev:PointerEvent) => rect && groupAt(frames,
      (ev.clientX-rect.left-boardPanRef.current.x)/boardZoomRef.current,
      (ev.clientY-rect.top-boardPanRef.current.y)/boardZoomRef.current);
    let moved = false;
    const origMap = new Map<string, { x: number; y: number }>();
    for (const it of itemsRef.current) {
      if (dragSet.has(it.id)) origMap.set(it.id, { x: it.x, y: it.y });
    }
    const onMove = (ev: PointerEvent) => {
      const z = boardZoomRef.current || 1;
      if (!moved && Math.hypot(ev.clientX-startX,ev.clientY-startY)<4) return;
      moved = true;
      setDropId(hit(ev));
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      setItems((prev) =>
        prev.map((it) => {
          const orig = origMap.get(it.id);
          return orig ? { ...it, x: orig.x + dx, y: orig.y + dy } : it;
        })
      );
    };
    const owner=e.pointerId;
    const handle=e.currentTarget as HTMLElement;
    if(e.isTrusted)handle.setPointerCapture(owner);
    let frame=0;
    let pending:PointerEvent;
    trackPointer(activeCleanupRef, ev=>{
      if(ev.pointerId!==owner)return;
      pending=ev;
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;onMove(pending)});
    }, event => {
      cancelAnimationFrame(frame);
      setDropId(undefined);
      if (!rect || event?.type !== 'pointerup') return;
      onMove(event as PointerEvent);
      if (!moved) return;
      setDropId(undefined);
      const destination = hit(event as PointerEvent);
      if (movingGroup) {
        setGroups(prev => usedGroups(prev.map(g=>g.id===movingGroup ?
          {...g,parentId:destination} : g),itemsRef.current));
      } else {
        const assign = (it:RefItem) => dragSet.has(it.id) ? {...it,groupId:destination} : it;
        setItems(prev=>prev.map(assign));
        setGroups(prev=>usedGroups(prev,itemsRef.current.map(assign)));
      }
    },handle,owner);
  };

  const startItemResize = (item: RefItem, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const { currentTarget: handle, pointerId, clientX, clientY } = e;
    if (e.isTrusted) handle.setPointerCapture(pointerId);
    const corner = handle.getAttribute('data-resize-corner') || 'se';
    const sx = corner.endsWith('w') ? -1 : 1;
    const sy = corner.startsWith('n') ? -1 : 1;
    const angle = ((item.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const { w: origW, h: origH } = item;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const z = boardZoomRef.current || 1;
      const dx = (ev.clientX - clientX) / z;
      const dy = (ev.clientY - clientY) / z;
      const dw = sx * (cos * dx + sin * dy);
      const dh = sy * (cos * dy - sin * dx);
      let w: number, h: number;
      if (item.kind === 'text') {
        w = Math.max(120, Math.round(origW + dw));
        h = Math.max(54, Math.round(origH + dh));
      } else {
        // Project onto the diagonal for smooth proportional scaling.
        const scale = 1 + (dw * origW + dh * origH) / (origW ** 2 + origH ** 2);
        w = Math.max(48, origW * scale);
        h = w * origH / origW;
      }

      // Move the center in board coordinates to keep the opposite corner fixed.
      const u = sx * (w - origW) / 2;
      const v = sy * (h - origH) / 2;
      const x = item.x + (origW - w) / 2 + cos * u - sin * v;
      const y = item.y + (origH - h) / 2 + sin * u + cos * v;
      setItems((prev) => prev.map((it) => it.id === item.id ? { ...it, x, y, w, h } : it));
    };
    trackPointer(activeCleanupRef, onMove, ev=>{
      if(ev?.type==='pointerup')onMove(ev as PointerEvent);
    }, handle, pointerId);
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


  return { dropId, marqueeBox, handleBoardPointerDown, startItemsDrag, startItemResize, startItemRotate };
}

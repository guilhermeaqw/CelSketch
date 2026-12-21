import { useCallback, useEffect, useRef } from 'react';
import { arrange, bounds, type LayoutGroup } from './layout';
import type { RefItem } from './types';

interface ViewportOptions {
  boardVersion:number;
  isVisible: boolean;
  boardRef: React.RefObject<HTMLDivElement>;
  boardZoomRef: React.MutableRefObject<number>;
  boardPanRef: React.MutableRefObject<{ x: number; y: number }>;
  setBoardZoom: (zoom: number) => void;
  setBoardPan: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  groupsRef?: React.RefObject<readonly LayoutGroup[]>;
  itemsRef: React.MutableRefObject<RefItem[]>;
  selectedIdsRef: React.MutableRefObject<string[]>;
  setItems: (items: RefItem[]) => void;
  showToast: (message: string) => void;
}

export function useReferenceViewport({
  boardVersion, isVisible, boardRef, boardZoomRef, boardPanRef, setBoardZoom, setBoardPan,
  groupsRef, itemsRef, selectedIdsRef, setItems, showToast
}: ViewportOptions) {
  const stopRef=useRef<()=>void>(()=>{});
  useEffect(() => {
    const board = boardRef.current;
    if (!board || !isVisible) return;
    let frame = 0;
    let targetZoom = boardZoomRef.current;
    let anchorX = 0;
    let anchorY = 0;
    let lastTime = 0;

    const stopZoom = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    stopRef.current=stopZoom;
    const animate = (now: number) => {
      const zoom = boardZoomRef.current;
      const pan = boardPanRef.current;
      const blend = 1 - Math.exp(-Math.max(1, now - lastTime) / 32);
      lastTime = now;
      const next = Math.abs(targetZoom - zoom) < targetZoom * .0005
        ? targetZoom : zoom + (targetZoom - zoom) * blend;
      const ratio = next / zoom;
      const nextPan = {
        x: anchorX + (pan.x - anchorX) * ratio,
        y: anchorY + (pan.y - anchorY) * ratio
      };
      boardZoomRef.current = next;
      boardPanRef.current = nextPan;
      setBoardZoom(next);
      setBoardPan(nextPan);
      frame = next === targetZoom ? 0 : requestAnimationFrame(animate);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (board.dataset.panning) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? board.clientHeight : 1;
      if (!e.ctrlKey && !e.metaKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        stopZoom();
        const pan = boardPanRef.current;
        const nextPan = {
          x: pan.x - (e.deltaX || e.deltaY) * unit,
          y: pan.y - (e.shiftKey ? 0 : e.deltaY * unit)
        };
        boardPanRef.current = nextPan;
        setBoardPan(nextPan);
        return;
      }
      if (!e.deltaY) return;
      const rect = board.getBoundingClientRect();
      anchorX = e.clientX - rect.left - board.clientLeft;
      anchorY = e.clientY - rect.top - board.clientTop;
      const base = frame ? targetZoom : boardZoomRef.current;
      const speed = e.ctrlKey && Math.abs(e.deltaY * unit) < 20 ? 0.01 : 0.0012;
      targetZoom = Math.max(0.01, Math.min(12, base * Math.exp(-e.deltaY * unit * speed)));
      if (!frame && targetZoom !== base) {
        // Show the first zoom step even when the compositor delays its next frame.
        const now = performance.now();
        lastTime = now - 16;
        animate(now);
      }
    };
    board.addEventListener('wheel', onWheel, { passive: false });
    board.addEventListener('pointerdown', stopZoom, true);
    window.addEventListener('keydown', stopZoom, true);
    return () => {
      stopZoom();
      board.removeEventListener('wheel', onWheel);
      board.removeEventListener('pointerdown', stopZoom, true);
      window.removeEventListener('keydown', stopZoom, true);
    };
  }, [boardVersion, isVisible, boardRef, boardZoomRef, boardPanRef, setBoardZoom, setBoardPan]);

  const getSpawnPos = useCallback((offsetIdx = 0) => {
    const rect = boardRef.current?.getBoundingClientRect();
    const z = boardZoomRef.current || 1;
    const p = boardPanRef.current;
    const cx = rect ? (rect.width / 2 - p.x) / z : 180;
    const cy = rect ? (rect.height / 2 - p.y) / z : 160;
    const off = (offsetIdx % 7) * 22;
    return { x: Math.round(cx - 110 + off), y: Math.round(cy - 90 + off) };
  }, []);

  const fitItems = useCallback((cur: RefItem[]) => {
    stopRef.current();
    const board = boardRef.current;
    if (!board || cur.length === 0) {
      setBoardZoom(1);
      setBoardPan({ x: 0, y: 0 });
      return;
    }
    const { minX, minY, maxX, maxY } = bounds(cur, true, groupsRef?.current ?? []);
    const rect = board.getBoundingClientRect();
    const pad = 32;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const nextZ = Math.max(0.01, Math.min(2.5, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
    boardZoomRef.current = nextZ;
    setBoardZoom(nextZ);
    setBoardPan({
      x: (rect.width - bw * nextZ) / 2 - minX * nextZ,
      y: (rect.height - bh * nextZ) / 2 - minY * nextZ
    });
  }, [groupsRef]);

  const fitAllItems = useCallback(() => fitItems(itemsRef.current), [fitItems]);

  const autoPackGrid = useCallback(() => {
    const board = boardRef.current;
    if (!board || !itemsRef.current.length) return;
    const ids = selectedIdsRef.current;
    const current = itemsRef.current;
    const aspect = board.clientWidth / Math.max(1, board.clientHeight);
    const next = arrange(current, ids, aspect, groupsRef?.current ?? []);
    if (next === current) return;
    setItems(next);
    // arrange preserves object identity only for fixed items.
    fitItems(next.filter((item, i) => item !== current[i]));
    showToast(ids.length > 1 ? 'Seleção organizada' : 'Referências organizadas');
  }, [fitItems, groupsRef, showToast]);

  return { getSpawnPos, fitAllItems, autoPackGrid };
}

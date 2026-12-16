import { useCallback, useEffect } from 'react';
import { arrange, bounds } from './layout';
import type { RefItem } from './types';

interface ViewportOptions {
  isVisible: boolean;
  boardRef: React.RefObject<HTMLDivElement>;
  boardZoomRef: React.MutableRefObject<number>;
  boardPanRef: React.MutableRefObject<{ x: number; y: number }>;
  setBoardZoom: (zoom: number) => void;
  setBoardPan: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  itemsRef: React.MutableRefObject<RefItem[]>;
  selectedIdsRef: React.MutableRefObject<string[]>;
  setItems: (items: RefItem[]) => void;
  showToast: (message: string) => void;
}

export function useReferenceViewport({
  isVisible, boardRef, boardZoomRef, boardPanRef, setBoardZoom, setBoardPan,
  itemsRef, selectedIdsRef, setItems, showToast
}: ViewportOptions) {
  useEffect(() => {
    const board = boardRef.current;
    if (!board || !isVisible) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = board.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const prevZ = boardZoomRef.current;
      const nextZ = Math.max(0.15, Math.min(6, prevZ * factor));
      const ratio = nextZ / prevZ;
      boardZoomRef.current = nextZ;
      setBoardZoom(nextZ);
      setBoardPan((p) => ({ x: mx - (mx - p.x) * ratio, y: my - (my - p.y) * ratio }));
    };
    board.addEventListener('wheel', onWheel, { passive: false });
    return () => board.removeEventListener('wheel', onWheel);
  }, [isVisible]);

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
    const board = boardRef.current;
    if (!board || cur.length === 0) {
      setBoardZoom(1);
      setBoardPan({ x: 0, y: 0 });
      return;
    }
    const { minX, minY, maxX, maxY } = bounds(cur);
    const rect = board.getBoundingClientRect();
    const pad = 32;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const nextZ = Math.max(0.18, Math.min(2.5, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
    boardZoomRef.current = nextZ;
    setBoardZoom(nextZ);
    setBoardPan({
      x: (rect.width - bw * nextZ) / 2 - minX * nextZ,
      y: (rect.height - bh * nextZ) / 2 - minY * nextZ
    });
  }, []);

  const fitAllItems = useCallback(() => fitItems(itemsRef.current), [fitItems]);

  const autoPackGrid = useCallback(() => {
    const board = boardRef.current;
    if (!board || !itemsRef.current.length) return;
    const ids = selectedIdsRef.current;
    const next = arrange(itemsRef.current, ids, board.clientWidth / Math.max(1, board.clientHeight));
    setItems(next);
    const selection = new Set(ids);
    fitItems(ids.length > 1 ? next.filter(item => selection.has(item.id)) : next);
    showToast(ids.length > 1 ? 'Seleção organizada' : 'Referências organizadas');
  }, [fitItems, showToast]);

  return { getSpawnPos, fitAllItems, autoPackGrid };
}

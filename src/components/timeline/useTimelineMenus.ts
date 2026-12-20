import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function useTimelineMenus() {
  const [frameMenu, setFrameMenu] = useState<{ x: number; y: number; layerId: string; frame: number } | null>(null);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const createAdjustment = useCallback(() => {
    const id = useHarmonyStore.getState().addAdjustmentLayer();
    if (id) setAdjustId(id);
  }, []);
  const [layerMenu, setLayerMenu] = useState<{ x: number; y: number; layerId: string } | null>(null);
  const frameMenuRef = useRef<HTMLDivElement>(null);
  const layerMenuRef = useRef<HTMLDivElement>(null);

  // Close right-click frame menu on click-outside or Escape
  useEffect(() => {
    if (!frameMenu) return;
    const onDown = (e: PointerEvent) => {
      if (frameMenuRef.current && !frameMenuRef.current.contains(e.target as Node)) {
        setFrameMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFrameMenu(null);
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [frameMenu]);

  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (layerMenuRef.current && !layerMenuRef.current.contains(e.target as Node)) {
        setLayerMenu(null);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayerMenu(null);
    };
    window.addEventListener('pointerdown', onDocPointerDown);
    window.addEventListener('keydown', onDocKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onDocPointerDown);
      window.removeEventListener('keydown', onDocKeyDown);
    };
  }, []);
  return useMemo(() => ({ frameMenu, setFrameMenu, frameMenuRef, layerMenu, setLayerMenu, layerMenuRef,
    adjustId, setAdjustId, createAdjustment }),
  [frameMenu, layerMenu, adjustId, createAdjustment]);
}

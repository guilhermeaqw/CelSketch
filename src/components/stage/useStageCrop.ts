import type { useStageScene } from './useStageScene';
import { type CropHandle } from '../canvas/transformHelpers';
import { useEffect, useState, useCallback } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { type Point } from '../../types/harmony';
type Inputs = {
  scene: Pick<
    ReturnType<typeof useStageScene>,
    'cropMode' | 'canvasWidth' | 'canvasHeight' | 'resizeCanvas' | 'setCropMode' | 'zoom'
  >;
};

export function useStageCrop({ scene }: Inputs) {
  const { cropMode, canvasWidth, canvasHeight, resizeCanvas, setCropMode, zoom } = scene;

  const [cropRect, setCropRect] = useState({ left: 0, top: 0, right: 1920, bottom: 1080 });
  const [activeCropHandle, setActiveCropHandle] = useState<CropHandle | null>(null);
  const [cropDragStart, setCropDragStart] = useState<{
    pt: Point;
    rect: { left: number; top: number; right: number; bottom: number };
  } | null>(null);
  const [hoverCropHandle, setHoverCropHandle] = useState<CropHandle | null>(null);

  useEffect(() => {
    if (cropMode) {
      setCropRect({ left: 0, top: 0, right: canvasWidth, bottom: canvasHeight });
      setActiveCropHandle(null);
      setCropDragStart(null);
    }
  }, [cropMode, canvasWidth, canvasHeight]);

  // Enter / Escape shortcuts while in Crop Mode
  useEffect(() => {
    if (!cropMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('.wheel-dialog, .cs-history, .cs-art-tool')) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        const w = Math.max(64, Math.round(cropRect.right - cropRect.left));
        const h = Math.max(64, Math.round(cropRect.bottom - cropRect.top));
        resizeCanvas(Math.round(cropRect.left), Math.round(cropRect.top), w, h);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setCropMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [cropMode, cropRect, resizeCanvas, setCropMode]);

  const hitTestCropHandle = useCallback(
    (pt: Point): CropHandle | null => {
      const tol = 14 / zoom;
      const midX = (cropRect.left + cropRect.right) / 2;
      const midY = (cropRect.top + cropRect.bottom) / 2;
      const handles: { id: CropHandle; x: number; y: number }[] = [
        { id: 'nw', x: cropRect.left, y: cropRect.top },
        { id: 'n', x: midX, y: cropRect.top },
        { id: 'ne', x: cropRect.right, y: cropRect.top },
        { id: 'e', x: cropRect.right, y: midY },
        { id: 'se', x: cropRect.right, y: cropRect.bottom },
        { id: 's', x: midX, y: cropRect.bottom },
        { id: 'sw', x: cropRect.left, y: cropRect.bottom },
        { id: 'w', x: cropRect.left, y: midY }
      ];
      for (const h of handles) {
        if (Math.abs(pt.x - h.x) <= tol && Math.abs(pt.y - h.y) <= tol) {
          return h.id;
        }
      }
      if (pt.x >= cropRect.left && pt.x <= cropRect.right && pt.y >= cropRect.top && pt.y <= cropRect.bottom) {
        return 'move';
      }
      return null;
    },
    [cropRect, zoom]
  );

  return {
    cropRect,
    hitTestCropHandle,
    setActiveCropHandle,
    setCropDragStart,
    activeCropHandle,
    cropDragStart,
    setCropRect,
    setHoverCropHandle,
    hoverCropHandle
  };
}

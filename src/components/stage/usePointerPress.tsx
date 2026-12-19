import type { useStrokeSession } from './useStrokeSession';
import type { useStudyPreview } from './useStudyPreview';
import type { useStageTransform } from './useStageTransform';
import type { useStageScene } from './useStageScene';
import type { useStageSampling } from './useStageSampling';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageNavigation } from './useStageNavigation';
import type { useStageFeedback } from './useStageFeedback';
import type { useStageCrop } from './useStageCrop';
import type { createToolPress } from './createToolPress';
import { cloneQuad } from '../canvas/transformHelpers';
import { reconcileAltHeld } from './altPickState';
import React from 'react';
type Inputs = {
  gesture: ReturnType<typeof useStrokeSession>;
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'editingStudy'>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'transformActive'
    | 'transformQuad'
    | 'setTransformMenuPos'
    | 'hitTestTransformHandle'
    | 'setActiveTransformHandle'
    | 'setTransformDragStart'
  >;
  props: { onOpenWheel: (origin: { x: number; y: number; pointerId: number }) => void };
  scene: Pick<
    ReturnType<typeof useStageScene>,
    'panX' | 'panY' | 'cropMode' | 'activeTool' | 'rotation' | 'perspectiveMode' | 'zoom'
  >;
  input: Pick<
    ReturnType<typeof useStageSampling>,
    'getPointFromEvent' | 'pickLayerAtCanvasPoint' | 'sampleColorAtClient'
  >;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'containerRef'>;
  navigation: Pick<ReturnType<typeof useStageNavigation>, 'zoomAtCursor'>;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'setPenStatus' | 'setEyedropperPreviewHex'>;
  crop: Pick<
    ReturnType<typeof useStageCrop>,
    'hitTestCropHandle' | 'setActiveCropHandle' | 'setCropDragStart' | 'cropRect'
  >;
  startTool: ReturnType<typeof createToolPress>;
};

export function usePointerPress({
  gesture,
  studyView,
  transformState,
  props,
  scene,
  input,
  surfaces,
  navigation,
  feedback,
  crop,
  startTool
}: Inputs) {
  const {
    activePointer,
    setIsPanning,
    setPanStart,
    dHeld,
    altHeld,
    setAltHeld,
    rHeld,
    setRotateOrigin,
    setIsRotating,
    spaceHeld,
    vanishingPoints,
    setDraggingVpIndex
  } = gesture;
  const { editingStudy } = studyView;
  const {
    transformActive,
    transformQuad,
    setTransformMenuPos,
    hitTestTransformHandle,
    setActiveTransformHandle,
    setTransformDragStart
  } = transformState;
  const { onOpenWheel } = props;
  const { panX, panY, cropMode, activeTool, rotation, perspectiveMode, zoom } = scene;
  const { getPointFromEvent, pickLayerAtCanvasPoint, sampleColorAtClient } = input;
  const { containerRef } = surfaces;
  const { zoomAtCursor } = navigation;
  const { setPenStatus, setEyedropperPreviewHex } = feedback;
  const { hitTestCropHandle, setActiveCropHandle, setCropDragStart, cropRect } = crop;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Repair a lost Alt keyup/keydown before deciding pick vs paint, so the
    // cursor and the next pointermove agree with the physical key.
    if (e.altKey !== altHeld) {
      reconcileAltHeld(altHeld, { type: 'pointer', altKey: e.altKey }, setAltHeld, () =>
        setEyedropperPreviewHex(null)
      );
    }
    if (e.button === 2 && activePointer.current === null && !editingStudy && !transformActive) {
      e.preventDefault();
      onOpenWheel({ x: e.clientX, y: e.clientY, pointerId: e.pointerId });
      return;
    }
    const eraserTip = e.pointerType === 'pen' && e.button === 5 && (e.buttons & 32) !== 0;
    if (activePointer.current !== null || (e.button !== 0 && e.button !== 1 && !eraserTip)) return;
    const { pointerId, pointerType, isTrusted } = e;
    activePointer.current = { pointerId, pointerType, isTrusted };
    if (isTrusted) {
      try {
        e.currentTarget.setPointerCapture(pointerId);
      } catch {
        // The pointer may already have disconnected.
      }
    }
    if (e.button === 1) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - panX, y: e.clientY - panY });
      return;
    }

    // Hold D + Click -> pick the topmost layer containing pixels under the cursor! (disabled during Transform/Crop)
    if (dHeld && !transformActive && !cropMode) {
      const pt = getPointFromEvent(e);
      pickLayerAtCanvasPoint(pt, e.clientX, e.clientY);
      return;
    }

    // Hold Alt (when not using Selection/Zoom/Transform/Crop tools) or Eyedropper tool -> pick color from canvas!
    const isAltBlockedTool =
      activeTool === 'lasso' ||
      activeTool === 'polylasso' ||
      activeTool === 'polylassofill' ||
      activeTool === 'rectselect' ||
      activeTool === 'ellipseselect' ||
      activeTool === 'magicwand' ||
      activeTool === 'zoom';
    if (!transformActive && !cropMode && ((e.altKey && !isAltBlockedTool) || activeTool === 'eyedropper')) {
      sampleColorAtClient(e.clientX, e.clientY);
      return;
    }

    if (rHeld) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const cx = rect.left + rect.width / 2 + panX;
        const cy = rect.top + rect.height / 2 + panY;
        const startAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
        setRotateOrigin({ angle: startAngle, baseRot: rotation });
        setIsRotating(true);
      }
      return;
    }

    if ((!transformActive && activeTool === 'hand') || spaceHeld) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - panX, y: e.clientY - panY });
      return;
    }

    if (!transformActive && activeTool === 'zoom') {
      zoomAtCursor(e.clientX, e.clientY, e.altKey ? 0.8 : 1.25);
      return;
    }

    const pt = getPointFromEvent(e);
    setPenStatus({ type: e.pointerType || 'mouse', pressure: pt.pressure ?? 1 });

    // Draggable Perspective Vanishing Points
    if (!transformActive && perspectiveMode > 0) {
      const vpCount = perspectiveMode === 4 ? 1 : perspectiveMode;
      const tol = 16 / zoom;
      for (let i = 0; i < vpCount; i++) {
        if (Math.hypot(pt.x - vanishingPoints[i].x, pt.y - vanishingPoints[i].y) <= tol) {
          setDraggingVpIndex(i);
          return;
        }
      }
    }

    // Free Transform Mode (Ctrl+T) pointer down
    if (transformActive && transformQuad) {
      setTransformMenuPos(null);
      const hit = hitTestTransformHandle(pt, transformQuad);
      if (hit) {
        setActiveTransformHandle(hit);
        setTransformDragStart({ pt, quad: cloneQuad(transformQuad) });
      }
      return;
    }

    // Canvas Crop Mode pointer down
    if (cropMode) {
      const handle = hitTestCropHandle(pt);
      if (handle) {
        setActiveCropHandle(handle);
        setCropDragStart({ pt, rect: { ...cropRect } });
      }
      return;
    }

    // Interactive 2D Camera direct manipulation (when Camera layer is active & not in Camera View Mode)

    return startTool(e, pt);
  };
  return { handlePointerDown };
}

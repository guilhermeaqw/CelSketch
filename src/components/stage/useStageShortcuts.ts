import type { useStageTransform } from './useStageTransform';
import type { useStageSelection } from './useStageSelection';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageFeedback } from './useStageFeedback';
import { cloneQuad } from '../canvas/transformHelpers';
import { useEffect } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { Point, Stroke } from '../../types/harmony';
import { renderStroke, getEffectiveFrameStrokes, getInterpolatedLayerTransform } from '../../utils/canvasRenderer';
import { getSelectionBounds, traceSelectionPath } from '../../utils/selectionUtils';
type Inputs = {
  transformState: ReturnType<typeof useStageTransform>;
  selection: ReturnType<typeof useStageSelection>;
  scene: ReturnType<typeof useStageScene>;
  gesture: Pick<
    ReturnType<typeof useStrokeSession>,
    'setSpaceHeld' | 'setRHeld' | 'setDHeld' | 'setAltHeld' | 'setIsPanning' | 'setIsRotating'
  >;
  feedback: Pick<ReturnType<typeof useStageFeedback>, 'setEyedropperPreviewHex'>;
};
function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    const t = (target.type || 'text').toLowerCase();
    return t !== 'range' && t !== 'checkbox' && t !== 'radio' && t !== 'button' && t !== 'color';
  }
  return false;
}
export function useStageShortcuts({ transformState, selection, scene, gesture, feedback }: Inputs) {
  const {
    transformActive,
    commitTransform,
    openTransform,
    transformDragStart,
    setTransformQuad,
    setActiveTransformHandle,
    setTransformDragStart,
    redoTransformStep,
    undoTransformStep,
    cancelTransform,
    transformQuad,
    setTransformQuadHistory,
    setTransformQuadRedo
  } = transformState;
  const {
    lassoClosed,
    selectionPolys,
    lassoInverted,
    deleteSelection,
    closeLassoAndSelect,
    fillSelection,
    lassoPoints,
    freeLasso,
    setSelectionPolys,
    setLassoPoints,
    setLassoClosed,
    setLassoInverted,
    setLassoCursor,
    setSelectedStrokeIds,
    commitPolyFill,
    selectionOpModeRef
  } = selection;
  const {
    layers,
    activeLayerId,
    currentFrame,
    canvasWidth,
    canvasHeight,
    infiniteCanvas,
    activeArtLayer,
    activeSwatch,
    setClipboardStrokes,
    activeTool
  } = scene;
  const { setSpaceHeld, setRHeld, setDHeld, setAltHeld, setIsPanning, setIsRotating } = gesture;
  const { setEyedropperPreviewHex } = feedback;

  // Ctrl+T to open Transform, Ctrl+Z / Ctrl+Shift+Z step undo/redo inside Transform, Enter to commit, Escape to cancel, Arrow keys to nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('.wheel-dialog')) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (transformActive) commitTransform();
        else openTransform();
      } else if (transformActive && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (transformDragStart) {
          setTransformQuad(transformDragStart.quad);
          setActiveTransformHandle(null);
          setTransformDragStart(null);
          return;
        }
        if (e.shiftKey) redoTransformStep();
        else undoTransformStep();
      } else if (transformActive && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        commitTransform();
      } else if (transformActive && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        cancelTransform();
      } else if (
        transformActive &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        // This window capture listener runs before focused controls can handle their arrows.
        if (
          e.defaultPrevented ||
          e.isComposing ||
          (e.target instanceof Element &&
            e.target.closest(
              'input, select, textarea, button, a[href], summary, [role="separator"], [role="slider"], [role="button"], [tabindex]:not([data-drawing-canvas])'
            ))
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (transformQuad) {
          setTransformQuadHistory((h) => [...h.slice(-29), cloneQuad(transformQuad)]);
          setTransformQuadRedo([]);
          setTransformQuad({
            tl: { x: transformQuad.tl.x + dx, y: transformQuad.tl.y + dy },
            tr: { x: transformQuad.tr.x + dx, y: transformQuad.tr.y + dy },
            br: { x: transformQuad.br.x + dx, y: transformQuad.br.y + dy },
            bl: { x: transformQuad.bl.x + dx, y: transformQuad.bl.y + dy }
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [
    transformActive,
    transformQuad,
    transformDragStart,
    openTransform,
    commitTransform,
    cancelTransform,
    undoTransformStep,
    redoTransformStep
  ]);

  // Selection keyboard controls: Ctrl+A (Select All), Alt+Backspace (Fill), Delete/Backspace, Enter, Esc/Ctrl+D
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('.wheel-dialog')) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;

      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'x') &&
        lassoClosed &&
        selectionPolys.length > 0
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const isCut = e.key.toLowerCase() === 'x';
        const activeLayer = layers.find((l) => l.id === activeLayerId);
        if (!activeLayer) return;
        const strokes = getEffectiveFrameStrokes(activeLayer, currentFrame);
        if (strokes.length === 0) return;

        const bounds = getSelectionBounds(selectionPolys, lassoInverted, canvasWidth, canvasHeight);
        if (!bounds) return;
        const bx = infiniteCanvas ? Math.floor(bounds.minX) : Math.max(0, Math.floor(bounds.minX));
        const by = infiniteCanvas ? Math.floor(bounds.minY) : Math.max(0, Math.floor(bounds.minY));
        const bw = Math.min(infiniteCanvas ? Infinity : canvasWidth - bx, Math.ceil(bounds.maxX - bx));
        const bh = Math.min(infiniteCanvas ? Infinity : canvasHeight - by, Math.ceil(bounds.maxY - by));
        if (bw <= 0 || bh <= 0) return;
        if (bw * bh > 33554432 || Math.max(bw, bh) > 16384) {
          window.alert('Seleção muito grande para copiar. Reduza a área selecionada.');
          return;
        }
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = bw;
        cropCanvas.height = bh;
        const cctx = cropCanvas.getContext('2d');
        if (!cctx) return;
        traceSelectionPath(cctx, selectionPolys, lassoInverted, canvasWidth, canvasHeight, bx, by);
        cctx.clip('evenodd');
        const transform = getInterpolatedLayerTransform(activeLayer, currentFrame);
        cctx.translate(canvasWidth / 2 + transform.x - bx, canvasHeight / 2 + transform.y - by);
        cctx.rotate((transform.rotation * Math.PI) / 180);
        cctx.scale(transform.scale, transform.scale);
        cctx.translate(-canvasWidth / 2, -canvasHeight / 2);
        for (const stroke of strokes) renderStroke(cctx, stroke);
        const png = cropCanvas.toDataURL('image/png');
        if (!png.startsWith('data:image/png')) return;

        const croppedStroke: Stroke = {
          id: `st-clip-${Date.now()}`,
          tool: 'image',
          artLayer: activeArtLayer,
          swatchId: activeSwatch.id,
          color: '#ffffff',
          size: 1,
          opacity: 1,
          smoothing: 0,
          points: [{ x: bx, y: by }],
          imageDataUrl: png,
          imageX: bx,
          imageY: by,
          imageW: bw,
          imageH: bh
        };
        setClipboardStrokes([croppedStroke]);
        if (isCut) {
          deleteSelection();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const fullRect: Point[] = [
          { x: 0, y: 0 },
          { x: canvasWidth, y: 0 },
          { x: canvasWidth, y: canvasHeight },
          { x: 0, y: canvasHeight }
        ];
        closeLassoAndSelect(fullRect, false, 'replace');
        return;
      }

      if (e.altKey && e.key === 'Backspace' && lassoClosed && selectionPolys.length > 0) {
        e.preventDefault();
        fillSelection();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && lassoClosed && selectionPolys.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        deleteSelection();
      } else if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd')) {
        if (lassoPoints.length > 0 || selectionPolys.length > 0) {
          freeLasso.current = null;
          e.preventDefault();
          setSelectionPolys([]);
          setLassoPoints([]);
          setLassoClosed(false);
          setLassoInverted(false);
          setLassoCursor(null);
          setSelectedStrokeIds([]);
        }
      } else if (e.key === 'Enter' && lassoPoints.length >= 3) {
        e.preventDefault();
        if (activeTool === 'polylassofill') {
          commitPolyFill(lassoPoints);
        } else {
          closeLassoAndSelect(lassoPoints, false, selectionOpModeRef.current);
          selectionOpModeRef.current = 'replace';
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [
    canvasWidth,
    canvasHeight,
    selectionPolys,
    lassoPoints,
    lassoClosed,
    lassoInverted,
    activeTool,
    commitPolyFill,
    closeLassoAndSelect,
    fillSelection,
    deleteSelection,
    layers,
    activeLayerId,
    currentFrame,
    activeArtLayer,
    activeSwatch.id,
    setClipboardStrokes,
    infiniteCanvas
  ]);

  // Hold Space to pan, Hold R to rotate canvas
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('.wheel-dialog')) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (isTextEditingTarget(e.target)) return;
      if (e.code === 'Space' && !e.shiftKey) {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setRHeld(true);
      } else if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setDHeld(true);
      } else if (e.key === 'Alt') {
        setAltHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpaceHeld(false);
        setIsPanning(false);
      } else if (e.key.toLowerCase() === 'r') {
        setRHeld(false);
        setIsRotating(false);
      } else if (e.key.toLowerCase() === 'd') {
        setDHeld(false);
      } else if (e.key === 'Alt') {
        setAltHeld(false);
        setEyedropperPreviewHex(null);
      }
    };
    const onBlur = () => {
      setSpaceHeld(false);
      setIsPanning(false);
      setRHeld(false);
      setIsRotating(false);
      setDHeld(false);
      setAltHeld(false);
      setEyedropperPreviewHex(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}

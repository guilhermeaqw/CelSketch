import { invalidateSmudgeAppend, paintSmudgeAppend } from '../../utils/smudgeAppend';
import type { Inputs } from './layerPainterInputs';
import { dabAppendRect } from '../../tiles/dabAppend';
import { layerCacheCapacity } from '../../utils/bitmapBudget';
import { invalidateDraft, restoreDraft, segmentDraft } from '../../tiles/draftRestore';
import { paintSymmetricDabs } from '../../utils/liveSymmetry';
import { previewRoundEraser, compositeScratchSymmetry } from '../canvas/strokePreview';
import type { viewportLayer } from '../canvas/infiniteView';
import { paintSymmetryRibbons } from '../../utils/symmetryRibbons';
import { symmetryCopies } from '../../utils/symmetry';
import type { Stroke, DrawingLayer } from '../../types/harmony';
import {
  renderStroke,
  canRenderLiveIncremental,
  liveIncrementalUsesScratch,
  createLiveDabState,
  renderLiveStrokeIncremental
} from '../../utils/canvasRenderer';
import { viewportDabs,discardViewportDabs } from '../../utils/viewportDabs';
import { viewportRibbon } from '../../utils/viewportRibbon';
import { invalidateRibbonAppend, paintRibbonAppend } from '../../utils/ribbonAppend';
import { paintMirroredRibbon } from '../../utils/mirroredRibbon';
import { invalidateStampAppend, paintStampAppend } from '../../utils/stampAppend';
import { pendingLiveAdoption } from '../../utils/layerHistoryCache';
import { liveDabPoints } from '../../utils/liveHoldback';

type LiveDraftContext = {
  draftStroke: Stroke;
  layer: DrawingLayer;
  strokes: Stroke[];
  ordered: DrawingLayer[];
  base: () => HTMLCanvasElement;
  baseCacheKey: string;
  snapshot: ((canvas: HTMLCanvasElement) => void) | undefined;
  viewport: DOMMatrix | null;
  view: ReturnType<typeof viewportLayer> | undefined;
  paint: (ctx: CanvasRenderingContext2D, stroke: Stroke) => void;
  lctx: CanvasRenderingContext2D;
  layerBuffer: HTMLCanvasElement;
  canvasWidth: number;
  canvasHeight: number;
  worldWidth: number;
  worldHeight: number;
  symmetryMode: Inputs['scene']['symmetryMode'];
  symmetrySettings: Inputs['scene']['symmetrySettings'];
  isEcoMode: boolean;
  imageTick: number;
  shiftLineAxisRef: Inputs['gesture']['shiftLineAxisRef'];
  surfaces: Pick<
    Inputs['surfaces'],
    | 'liveGeometry'
    | 'liveStrokeIdRef'
    | 'liveStrokeRenderedCountRef'
    | 'liveStrokeCanvasRef'
    | 'liveDabStateRef'
    | 'symmetryDabs'
    | 'layerBitmapCacheRef'
  >;
  recordAdoption: (
    kind: 'ribbon' | 'dab' | 'scratch' | 'smudge',
    draft: Stroke,
    baseKey: string,
    baseStrokes: Stroke[],
    alphaLock: boolean,
    offerKey: string,
    adoptableTarget: boolean,
    projection?: import('./useStageSurfaces').LiveAdoptionCandidate['projection']
  ) => void;
  dropAdoption: (strokeId?: string) => void;
  offerKey: string;
  adoptableTarget: boolean;
};

// Paint the in-progress draft over the active cel into layerBuffer and
// return it as the layer source. Incremental dab/scratch/ribbon paths seal
// the buffer for pen-up adoption; the fallback re-renders exactly.
export function paintLiveDraft(context: LiveDraftContext) {
  const {
    draftStroke, layer, strokes, ordered, base, baseCacheKey, snapshot, viewport, view, paint,
    lctx, layerBuffer, canvasWidth, canvasHeight, worldWidth, worldHeight,
    symmetryMode, symmetrySettings, isEcoMode, imageTick, shiftLineAxisRef,
    recordAdoption, dropAdoption, offerKey, adoptableTarget
  } = context;
  const {
    liveGeometry, liveStrokeIdRef, liveStrokeRenderedCountRef, liveStrokeCanvasRef,
    liveDabStateRef, symmetryDabs, layerBitmapCacheRef
  } = context.surfaces;

  // A ready adoption from a previous stroke must not swap the buffer
  // mid-draft; if its pen-up paint never consumed it, drop it.
  const pending = pendingLiveAdoption(layerBitmapCacheRef.current);
  if (pending?.ready && pending.strokeId !== draftStroke.id) dropAdoption(pending.strokeId);
  const effectiveDraft =
    layer.alphaLock && draftStroke.tool !== 'eraser' && draftStroke.tool !== 'erase_poly'
      ? { ...draftStroke, alphaLock: true }
      : draftStroke;
  const canIncremental = !viewport && canRenderLiveIncremental(effectiveDraft) && !shiftLineAxisRef.current;

  const viewportGesture=view && !snapshot && symmetryMode==='none' && !shiftLineAxisRef.current;
  const revision=baseCacheKey+':'+strokes.length+':'+imageTick+':'+isEcoMode;
  const background=()=>strokes.length ? base() : null;
  if (!snapshot && !viewport && symmetryMode==='none' && !shiftLineAxisRef.current &&
      (effectiveDraft.preset==='blur_smudge' || effectiveDraft.preset==='blur_drag'||effectiveDraft.preset==='smudge:pigment')) {
    const entry=layerBitmapCacheRef.current.get(baseCacheKey);
    if (!pending || pending.canvas!==layerBuffer || pending.strokeId!==effectiveDraft.id ||
        (strokes.length && entry?.strokesRef!==strokes)) invalidateSmudgeAppend(layerBuffer);
    if (paintSmudgeAppend(lctx,effectiveDraft,background,revision)) {
      invalidateDraft(layerBuffer);
      invalidateRibbonAppend(layerBuffer);
      invalidateStampAppend(layerBuffer);
      liveStrokeIdRef.current=null;
      liveStrokeRenderedCountRef.current=0;
      recordAdoption('smudge',effectiveDraft,baseCacheKey,strokes,!!effectiveDraft.alphaLock,offerKey,adoptableTarget);
      return layerBuffer;
    }
  }
  invalidateSmudgeAppend(layerBuffer);
  const dabs=viewportGesture && viewportDabs(lctx,effectiveDraft,view,background,revision);
  if(!dabs)discardViewportDabs(layerBuffer);
  if(dabs || (viewportGesture && viewportRibbon(lctx,effectiveDraft,view,background,revision))){
    if(dabs)invalidateRibbonAppend(layerBuffer);
    invalidateDraft(layerBuffer);
    invalidateStampAppend(layerBuffer);
    // Only the identical reduced viewport may reuse this bitmap on pen-up.
    // The untransformed document cache and exports always replay the original.
    const scale=view && Math.hypot(view.matrix.a,view.matrix.b);
    if(view && scale && scale<1 && (!dabs || scale>=.2) &&
        adoptableTarget && effectiveDraft.points.length>=256){
      recordAdoption(dabs?'dab':'ribbon',effectiveDraft,baseCacheKey,strokes,!!effectiveDraft.alphaLock,
        offerKey,adoptableTarget,{matrix:view.matrix,key:view.key,revision});
    }else dropAdoption(effectiveDraft.id);
    liveStrokeIdRef.current=null;
    liveStrokeRenderedCountRef.current=0;
    return layerBuffer;
  }
  // Changing the ruler or renderer must not resume ink over a different base.
  if (liveStrokeCanvasRef.current && (canIncremental || symmetryMode === 'none' || view ||
      snapshot || shiftLineAxisRef.current)) invalidateRibbonAppend(liveStrokeCanvasRef.current);
  if (canIncremental) {
    invalidateRibbonAppend(layerBuffer);
    invalidateDraft(layerBuffer);
    invalidateStampAppend(layerBuffer);
    // Stamp only points already known to survive the committed endpoint
    // hook trim, so liftoff jitter no longer refuses pen-up adoption.
    const heldPoints = liveDabPoints(effectiveDraft.points, draftStroke);
    const liveDraft = heldPoints === effectiveDraft.points
      ? effectiveDraft : { ...effectiveDraft, points: heldPoints };
    const usesScratch = liveIncrementalUsesScratch(effectiveDraft);
    const geometry = liveGeometry.current;
    const isNewStroke =
      !geometry ||
      geometry.settings !== symmetrySettings ||
      geometry.mode !== symmetryMode ||
      geometry.width !== worldWidth ||
      geometry.height !== worldHeight ||
      liveStrokeIdRef.current !== effectiveDraft.id ||
      liveStrokeRenderedCountRef.current > effectiveDraft.points.length;

    if (isNewStroke)
      liveGeometry.current = {
        settings: symmetrySettings,
        mode: symmetryMode,
        width: worldWidth,
        height: worldHeight
      };
    if (usesScratch) {
      // Non-compounding incremental brushes (Line.sut / Binary with opacity < 1):
      // stamp incrementally at alpha=1 on liveStrokeCanvas, then composite ONCE at stroke.opacity!
      if (!liveStrokeCanvasRef.current) {
        liveStrokeCanvasRef.current = document.createElement('canvas');
      }
      const lsCanvas = liveStrokeCanvasRef.current;
      if (lsCanvas.width !== canvasWidth || lsCanvas.height !== canvasHeight) {
        lsCanvas.width = canvasWidth;
        lsCanvas.height = canvasHeight;
        liveStrokeIdRef.current = null;
        liveStrokeRenderedCountRef.current = 0;
      }
      const previous = liveStrokeRenderedCountRef.current;
      const lsCtx = lsCanvas.getContext('2d');
      if (lsCtx) {
        if (isNewStroke || liveStrokeIdRef.current !== effectiveDraft.id) {
          lsCtx.clearRect(0, 0, canvasWidth, canvasHeight);
          liveStrokeIdRef.current = effectiveDraft.id;
          liveDabStateRef.current = createLiveDabState();
          symmetryDabs.current = [];
          liveStrokeRenderedCountRef.current = 0;
        }
        if (effectiveDraft.points.length > liveStrokeRenderedCountRef.current) {
          renderLiveStrokeIncremental(lsCtx, liveDraft, liveDabStateRef.current, true);
          liveStrokeRenderedCountRef.current = effectiveDraft.points.length;
        }
      }

      const rect = !isNewStroke && lsCtx && symmetryMode === 'none'
        ? dabAppendRect(lctx, effectiveDraft, previous) : undefined;
      if (rect) {
        lctx.clearRect(rect.x, rect.y, rect.width, rect.height);
        if (strokes.length) lctx.drawImage(base(), rect.x, rect.y, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height);
      } else {
        lctx.clearRect(0, 0, canvasWidth, canvasHeight);
        if (strokes.length) lctx.drawImage(base(), 0, 0);
      }
      compositeScratchSymmetry(lctx, lsCanvas, liveDraft,
        symmetryMode === 'none' ? null : symmetrySettings,
        worldWidth, worldHeight, layer.alphaLock, rect);
    } else {
      // Direct O(1) incremental stamping onto layerBuffer (ZERO per-frame clear/base-copy, 100% pixel-identical!)
      if (isNewStroke) {
        lctx.clearRect(0, 0, canvasWidth, canvasHeight);
        if (strokes.length > 0) {
          const baseBmp = base();
          lctx.drawImage(baseBmp, 0, 0);
        }
        liveStrokeIdRef.current = effectiveDraft.id;
        liveDabStateRef.current = createLiveDabState();
        symmetryDabs.current = [];
        liveStrokeRenderedCountRef.current = 0;
      }
      if (effectiveDraft.points.length > liveStrokeRenderedCountRef.current) {
        renderLiveStrokeIncremental(lctx, liveDraft, liveDabStateRef.current, false);
        if (symmetryMode !== 'none') {
          paintSymmetricDabs(lctx, liveDraft, symmetrySettings, worldWidth, worldHeight, symmetryDabs.current);
        }
        liveStrokeRenderedCountRef.current = effectiveDraft.points.length;
      }
    }
    recordAdoption(usesScratch ? 'scratch' : 'dab', effectiveDraft, baseCacheKey, strokes,
      !!effectiveDraft.alphaLock, offerKey, adoptableTarget);
    return layerBuffer;
  } else if (!view && !snapshot && symmetryMode === 'none' && !shiftLineAxisRef.current &&
      paintStampAppend(lctx, effectiveDraft, () => strokes.length ? base() : null,
        `${baseCacheKey}:${strokes.length}:${imageTick}`)) {
    // Append-only stamp: only the new segment's dabs were stamped. No
    // pen-up adoption yet, so the committed replay adds the endpoint dab.
    invalidateDraft(layerBuffer);
    invalidateRibbonAppend(layerBuffer);
    dropAdoption(effectiveDraft.id);
    liveStrokeIdRef.current = null;
    liveStrokeRenderedCountRef.current = 0;
    return layerBuffer;
  } else if (!view && !snapshot && !shiftLineAxisRef.current &&
      (symmetryMode === 'none'
        ? paintRibbonAppend(lctx, effectiveDraft, background, `${baseCacheKey}:${strokes.length}:${imageTick}`)
        : paintMirroredRibbon(lctx, effectiveDraft, background, `${baseCacheKey}:${strokes.length}:${imageTick}`,
            symmetrySettings, liveStrokeCanvasRef))) {
    if (symmetryMode !== 'none') invalidateRibbonAppend(layerBuffer);
    invalidateDraft(layerBuffer);
    invalidateStampAppend(layerBuffer);
    liveStrokeIdRef.current = null;
    liveStrokeRenderedCountRef.current = 0;
    recordAdoption('ribbon', effectiveDraft, baseCacheKey, strokes,
      !!effectiveDraft.alphaLock, offerKey, adoptableTarget);
    return layerBuffer;
  } else {
    if (liveStrokeCanvasRef.current) invalidateRibbonAppend(liveStrokeCanvasRef.current);
    dropAdoption(effectiveDraft.id);
    invalidateRibbonAppend(layerBuffer);
    invalidateStampAppend(layerBuffer);
    liveStrokeIdRef.current = null;
    liveStrokeRenderedCountRef.current = 0;
    // With one cache slot, another layer can evict the active cel between samples.
    const retainPatch = !snapshot && ordered.length > 1 &&
      layerCacheCapacity(canvasWidth, canvasHeight, isEcoMode) === 1;
    // Segment restore for append-only fallback brushes: base back only
    // in the new segment rectangle, draft re-rendered clipped to it.
    const segment = !view && !snapshot && symmetryMode === 'none' &&
      !shiftLineAxisRef.current && !retainPatch
      ? segmentDraft(lctx, effectiveDraft, strokes, imageTick, base)
      : undefined;
    if (segment) {
      lctx.save();
      lctx.beginPath();
      lctx.rect(segment.x, segment.y, segment.width, segment.height);
      lctx.clip();
      if (!previewRoundEraser(lctx, effectiveDraft)) {
        renderStroke(lctx, effectiveDraft, undefined, 1, true);
      }
      lctx.restore();
    } else {
      restoreDraft(lctx, effectiveDraft, strokes, imageTick, base, symmetryMode === 'none', retainPatch, view);
      if (view || symmetryMode !== 'none' || !previewRoundEraser(lctx, effectiveDraft)) {
        if (view) view.paintLive(lctx, effectiveDraft);
        else renderStroke(lctx, effectiveDraft, undefined, 1, true);
      }
    }
    if (symmetryMode !== 'none' && (snapshot || shiftLineAxisRef.current ||
        !paintSymmetryRibbons(lctx, draftStroke, effectiveDraft, symmetrySettings, worldWidth, worldHeight, view?.matrix))) {
      for (const copy of symmetryCopies(effectiveDraft, symmetrySettings, worldWidth, worldHeight))
        paint(lctx, copy);
    }
    return layerBuffer;
  }
}

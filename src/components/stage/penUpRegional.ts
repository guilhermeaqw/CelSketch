import { expandRect, postHalo, rectContains, regionalRects, stackHalo, type Rect, type RegionalRects } from '../../tiles/postHalo';
import type { PostUpdate } from '../../tiles/postRegion';
import { preserveRegion } from '../../utils/regionPreserve';
import { applyPostProcessToCanvas } from '../../utils/postProcessUtils';
import { finishDraftRect, stagePostUpdate } from './stagePostUpdate';
import { hasPostLayer } from './postProjection';
import { canClipPost, hasActiveAdjustment } from './stageFeatures';
import type { paintStageScene } from './paintStageScene';
import type { DrawingLayer, PostProcessSettings, Stroke } from '../../types/harmony';

// Pen-up regional post/adjustment: the deferred pass only recomposes and
// reprocesses dirty+halo instead of the full canvas synchronously.
export type PenUpRegional = { rects: RegionalRects; suffixHalo: number };
type Inputs = Parameters<typeof paintStageScene>[0];

// Global post: the retained post surface already holds the previous
// processed frame outside the output rect (it is untouched while
// drawing), and the ring inside the work rect is restored after the
// pass, so the surface stays exact everywhere. Returns the regional
// plan plus the post update chain, or just the chain for a full pass.
export function beginGlobalRegional(
  ppCanvas: HTMLCanvasElement, inputs: Inputs, chainEligible: boolean, regionalEligible: boolean,
  width: number, height: number
): { regional?: PenUpRegional; postUpdate?: PostUpdate; restoreRing?: () => void } {
  const { scene, studyView } = inputs;
  const postUpdate = stagePostUpdate(ppCanvas, inputs, chainEligible);
  if (!regionalEligible || scene.lightTable || scene.cameraViewMode || studyView.study ||
      scene.symmetryMode !== 'none' || !postUpdate?.dirty || !postUpdate.previous) {
    return { postUpdate };
  }
  const rects = regionalRects(postUpdate.dirty, stackHalo(scene.layers, scene.postProcess), width, height);
  if (!rects) return { postUpdate };
  const restoreRing = preserveRegion(ppCanvas, rects.work, rects.out);
  if (!restoreRing) return { postUpdate };
  return { regional: { rects, suffixHalo: postHalo(scene.postProcess) }, postUpdate, restoreRing };
}

// Adjustment-only: needs the caller's screen clip to cover the output
// rect (dirtyRect is that clip in document space). Outside it the
// screen keeps the previous adjusted frame, and the stack surface is
// only exact inside the work rect.
export function beginAdjustmentRegional(
  draftRect: Rect | undefined, dirtyRect: Rect | undefined,
  layers: DrawingLayer[], width: number, height: number
): PenUpRegional | undefined {
  if (!draftRect || !dirtyRect) return;
  const rects = regionalRects(draftRect, stackHalo(layers), width, height);
  if (rects && rectContains(dirtyRect, rects.out)) return { rects, suffixHalo: 0 };
}

// Clip composition to the work rect; clear it when composing into an
// isolated stack (the post surface is already cleared by its owner).
export function clipRegional(ctx: CanvasRenderingContext2D, regional: PenUpRegional, clear: boolean) {
  const { work } = regional.rects;
  ctx.beginPath();
  ctx.rect(work.x, work.y, work.width, work.height);
  ctx.clip();
  if (clear) ctx.clearRect(work.x, work.y, work.width, work.height);
}

// Blit the isolated stack back: global post samples one suffix halo
// beyond the output rect; adjustment-only output is exact inside out
// and stale outside it.
export function blitRegional(
  destination: CanvasRenderingContext2D, source: HTMLCanvasElement,
  regional: PenUpRegional, width: number, height: number
) {
  const blit = expandRect(regional.rects.out, regional.suffixHalo, width, height);
  destination.drawImage(source, blit.x, blit.y, blit.width, blit.height,
    blit.x, blit.y, blit.width, blit.height);
}

// Run the deferred global post over dirty+halo and restore the ring.
// Upload/scissor dirty grows by the adjustment reach; the CPU pass
// writes exactly dirty+total halo.
export function applyRegionalPost(
  target: HTMLCanvasElement, settings: PostProcessSettings,
  regional: PenUpRegional | undefined, postUpdate: PostUpdate | undefined,
  restoreRing: (() => void) | undefined, layers: DrawingLayer[], width: number, height: number
) {
  if (!postUpdate?.dirty) {
    applyPostProcessToCanvas(target, settings, postUpdate);
    return;
  }
  // Even on the full-composition fallback, the GPU scissor dirty must
  // grow by the adjustment reach: that is how far the composed source
  // actually changed before the global pass samples it.
  const adjHalo = regional ? regional.rects.halo - regional.suffixHalo
    : stackHalo(layers) ;
  applyPostProcessToCanvas(target, settings, {
    ...postUpdate,
    dirty: expandRect(postUpdate.dirty, adjHalo, width, height),
    write: regional?.rects.out
  });
  restoreRing?.();
}

// Path2D for a document rectangle (adjustment stack clip).
export function rectPath(rect: Rect) {
  const path = new Path2D();
  path.rect(rect.x, rect.y, rect.width, rect.height);
  return path;
}

// Decide the adjustment-stack region for one paint: regional pen-up
// pass when it can engage, per-pixel ink clip for vignette-only
// adjustments, live segment clip while drawing. On pen-up a clipped
// stack is only exact in the first two cases (regional composition is
// valid in dirty+2*halo and writes dirty+halo); otherwise region stays
// undefined and the caller composes the full stack into the retained
// surface, blitted inside the halo-expanded screen clip: exact
// everywhere, never a seam where a spatial pass sampled stale pixels
// past the clip edge. partialSurface marks a retained surface that is
// exact only inside the clip and must not be reused as a projection.
export function beginStackRegional(
  inputs: Inputs,
  options: {
    regional?: PenUpRegional;
    draftStroke: Stroke | null;
    adjustments: boolean;
    snapshot?: (canvas: HTMLCanvasElement) => void;
    hasOnion: boolean;
    globalPost: boolean;
    viewport: DOMMatrix | null;
    useOffscreenStage: boolean;
    dirtyRect?: Rect;
    adjustmentClip?: Path2D;
    seeded: boolean;
    width: number;
    height: number;
  }
): { regional?: PenUpRegional; inkRegion?: Path2D; region?: Path2D; partialSurface: boolean } {
  const { scene, surfaces, studyView } = inputs;
  const { adjustments, dirtyRect, width, height } = options;
  let regional = options.regional;
  let partialSurface = false;
  const draftRect = finishDraftRect(surfaces.postProcessCanvasRef.current, inputs,
    options.draftStroke,
    adjustments && !options.snapshot && !options.hasOnion && !options.globalPost &&
    !options.viewport && !options.useOffscreenStage && hasActiveAdjustment(scene.layers) && hasPostLayer(scene.layers) &&
    (canClipPost(scene.layers) || !!dirtyRect), !!options.adjustmentClip, options.seeded, !!dirtyRect);
  // Keep post visible during the stroke. The screen clip already covers
  // the effect spread. Read an additional halo for filters near its edge.
  // A grouped erasure cannot use the single-layer append detector. The stage
  // clip already includes every affected tile and the final stabilizer tail.
  const group = !!scene.eraseIds && !!dirtyRect && !options.viewport && !options.snapshot && !options.hasOnion;
  if ((options.draftStroke || group) && (options.globalPost || (adjustments && (group || !canClipPost(scene.layers))))) {
    const global = options.globalPost ? scene.postProcess : undefined;
    // StageTiles has already padded its screen clip by stackHalo.
    // For the isolated stack this is the final output, not the raw ink.
    // Expand only the input; each earlier filter still writes its suffix.
    if (!options.globalPost && dirtyRect && !options.viewport && !options.snapshot &&
        !options.hasOnion && hasPostLayer(scene.layers) && dirtyRect.width>0 && dirtyRect.height>0) {
      const halo=stackHalo(scene.layers);
      const work=expandRect(dirtyRect,halo,width,height);
      if (halo>0 && work.width*work.height<width*height) {
        const rects={dirty:dirtyRect,out:dirtyRect,work,halo:0};
        return {regional:{rects,suffixHalo:0},partialSurface:true};
      }
    }
    const rects = dirtyRect && !options.viewport && !options.snapshot && !options.hasOnion &&
      regionalRects(dirtyRect, stackHalo(scene.layers, global), width, height);
    return {
      regional: rects ? { rects, suffixHalo:postHalo(global) } : undefined,
      partialSurface: !!rects
    };
  }
  if (!regional && !options.draftStroke && adjustments && !scene.lightTable &&
      !scene.cameraViewMode && !studyView.study && scene.symmetryMode === 'none') {
    regional = beginAdjustmentRegional(draftRect, dirtyRect, scene.layers, width, height);
    partialSurface = !!regional;
  }
  const inkRegion = draftRect && !regional && (options.draftStroke || !dirtyRect) && canClipPost(scene.layers)
    ? rectPath(draftRect) : undefined;
  const region = inkRegion ?? (options.draftStroke && !options.useOffscreenStage &&
    !options.viewport ? options.adjustmentClip : undefined);
  if (region && !options.draftStroke) partialSurface = true;
  return { regional, inkRegion, region, partialSurface };
}

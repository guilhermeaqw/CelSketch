import type { Stroke } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSurfaces } from './useStageSurfaces';
import { clearLiveAdoption, pendingLiveAdoption } from '../../utils/layerHistoryCache';
import { finalizeLiveAdoption } from './finalizeLiveAdoption';
import { trimEndpointHooks } from '../../utils/brushGeometry';
import { renderLiveStrokeIncremental } from '../../utils/liveBrush';
import { paintSymmetricDabs, symmetryFootprintsDisjoint } from '../../utils/liveSymmetry';
import { pointsBounds } from '../../tiles/eligibility';
import { restoreDraftRect, tileRect } from '../../tiles/draftRestore';

type SealerSurfaces = Pick<
  ReturnType<typeof useStageSurfaces>,
  'layerBitmapCacheRef' | 'layerBufferRef' | 'liveStrokeCanvasRef' |
  'liveDabStateRef' | 'liveAdoptionRef' | 'imageTick' | 'symmetryDabs'
>;
type SealerScene = Pick<
  ReturnType<typeof useStageScene>,
  'symmetryMode' | 'symmetrySettings' | 'canvasWidth' | 'canvasHeight'
>;

// Seal the live buffer for adoption, covering the cases the plain finalize
// refuses or cannot see: endpoint-hook trims (live painting held those
// points back, so the trimmed tail stamps exactly), symmetry copy tails,
// and the scratch-eraser composite operation. Any doubt drops the offer
// and pen-up replays as before.
export function createAdoptionSealer(
  surfaces: SealerSurfaces,
  scene: SealerScene,
  shiftLineAxisRef: ReturnType<typeof useStrokeSession>['shiftLineAxisRef'],
  isEcoMode: boolean
) {
  let sealed: {
    candidate: NonNullable<typeof surfaces.liveAdoptionRef.current>;
    pending: NonNullable<ReturnType<typeof pendingLiveAdoption>>;
  } | null = null;
  const finalizeAdoption = (committed: Stroke) => {
    const candidate = surfaces.liveAdoptionRef.current;
    const cache = surfaces.layerBitmapCacheRef.current;
    const pending = pendingLiveAdoption(cache);
    const dropOffer = () => {
      surfaces.liveAdoptionRef.current = null;
      clearLiveAdoption(cache, committed.id);
    };
    // Symmetry changed after the last live paint: the buffer does not
    // hold the copies the commit is about to append (or holds copies
    // it will not), so adoption would seal wrong pixels.
    if (candidate && candidate.strokeId === committed.id &&
        (candidate.symmetryMode !== scene.symmetryMode ||
         (scene.symmetryMode !== 'none' &&
          candidate.symmetrySettings !== scene.symmetrySettings))) {
      dropOffer();
      return;
    }
    // Interleaved live symmetry is pixel-exact only when the batch
    // footprints do not overlap (per-dab alpha rounding is order
    // sensitive); overlapping batches replay as before.
    if (candidate && candidate.kind === 'dab' && candidate.strokeId === committed.id &&
        scene.symmetryMode !== 'none' &&
        !symmetryFootprintsDisjoint(committed, scene.symmetrySettings,
          scene.canvasWidth, scene.canvasHeight)) {
      dropOffer();
      return;
    }
    const effective = candidate?.alphaLock && committed.tool !== 'eraser' && !committed.alphaLock
      ? { ...committed, alphaLock: true } : committed;
    const compositeScratchRect = (
      lctx: CanvasRenderingContext2D, scratch: HTMLCanvasElement,
      baseCanvas: HTMLCanvasElement | null
    ) => {
      if (!candidate) return;
      const bounds = pointsBounds(committed.points,
        Math.max(0, candidate.pointsLength - 2), committed.size * 2 + 8);
      const rect = bounds && tileRect(bounds, candidate.width, candidate.height);
      if (!rect) return;
      restoreDraftRect(lctx, rect, baseCanvas);
      lctx.save();
      lctx.globalAlpha = committed.opacity;
      lctx.globalCompositeOperation = committed.tool === 'eraser'
        ? 'destination-out' : candidate.alphaLock ? 'source-atop' : 'source-over';
      if (committed.preset === 'sai_binary') lctx.imageSmoothingEnabled = false;
      lctx.drawImage(scratch, rect.x, rect.y, rect.width, rect.height,
        rect.x, rect.y, rect.width, rect.height);
      lctx.restore();
    };
    const hookTrimmed = !!candidate && candidate.kind !== 'ribbon' &&
      candidate.strokeId === committed.id &&
      trimEndpointHooks(committed.points).length !== committed.points.length;
    if (hookTrimmed && candidate && pending?.strokeId === committed.id) {
      // Same validations as finalizeLiveAdoption, but the held-back
      // live points mean the trimmed tail is the exact committed delta
      // instead of a reason to replay the whole stroke.
      const layerBuffer = surfaces.layerBufferRef.current;
      const baseCanvas = cache.get(candidate.cacheKey)?.canvas ?? null;
      const lctx = layerBuffer?.getContext('2d');
      let ok = !shiftLineAxisRef.current && candidate.eco === isEcoMode &&
        pending.imgTick === surfaces.imageTick && !!layerBuffer &&
        pending.canvas === layerBuffer &&
        layerBuffer.width === candidate.width && layerBuffer.height === candidate.height &&
        (candidate.baseCount === 0 || !!baseCanvas) &&
        !!lctx && !lctx.isContextLost?.();
      if (ok && lctx) {
        try {
          if (candidate.kind === 'dab') {
            renderLiveStrokeIncremental(lctx, effective, surfaces.liveDabStateRef.current, false, true);
          } else {
            const scratch = surfaces.liveStrokeCanvasRef.current;
            const sctx = scratch?.getContext('2d');
            if (!scratch || scratch.width !== candidate.width ||
                scratch.height !== candidate.height || !sctx || sctx.isContextLost?.()) {
              ok = false;
            } else {
              renderLiveStrokeIncremental(sctx, effective, surfaces.liveDabStateRef.current, true, true);
              compositeScratchRect(lctx, scratch, baseCanvas);
            }
          }
        } catch {
          ok = false;
        }
      }
      if (!ok) {
        dropOffer();
        return;
      }
      pending.ready = true;
      surfaces.liveAdoptionRef.current = null;
    } else {
      finalizeLiveAdoption(surfaces, shiftLineAxisRef, isEcoMode, committed);
    }
    if (!candidate || !pending?.ready || pending.strokeId !== committed.id) return;
    try {
      const layerBuffer = surfaces.layerBufferRef.current;
      const lctx = layerBuffer?.getContext('2d');
      if (!layerBuffer || pending.canvas !== layerBuffer || !lctx || lctx.isContextLost?.()) {
        throw Error('sealed buffer unavailable');
      }
      if (scene.symmetryMode !== 'none' && candidate.kind === 'dab') {
        paintSymmetricDabs(lctx, effective, scene.symmetrySettings,
          scene.canvasWidth, scene.canvasHeight, surfaces.symmetryDabs.current, true);
      }
      if (candidate.kind === 'scratch' && committed.tool === 'eraser' && !hookTrimmed) {
        // finalizeLiveAdoption composited the scratch rect source-over;
        // an eraser must destination-out. Restore the base rect and
        // composite again with the right operation.
        const scratch = surfaces.liveStrokeCanvasRef.current;
        if (!scratch || scratch.width !== candidate.width ||
            scratch.height !== candidate.height) throw Error('scratch unavailable');
        compositeScratchRect(lctx, scratch, cache.get(candidate.cacheKey)?.canvas ?? null);
      }
    } catch {
      dropOffer();
      return;
    }
    sealed = { candidate, pending };
  };
  const extendOfferToCopies = (committed: Stroke, copies: Stroke[]) => {
    if (!sealed || !copies.length || !sealed.candidate.adoptableTarget ||
        !sealed.pending.ready) return;
    // Validation in cachedLayer checks the last appended stroke and
    // the points identity before it; point both at the batch tail.
    sealed.pending.baseCount = sealed.candidate.baseCount + copies.length;
    sealed.pending.strokeId = copies[copies.length - 1].id;
    sealed.pending.baseLastPoints =
      (copies.length > 1 ? copies[copies.length - 2] : committed).points;
  };
  return { finalizeAdoption, extendOfferToCopies };
}

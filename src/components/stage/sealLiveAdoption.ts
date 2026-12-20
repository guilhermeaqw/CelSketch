import type { Stroke } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageSurfaces } from './useStageSurfaces';
import { clearLiveAdoption, pendingLiveAdoption } from '../../utils/layerHistoryCache';
import { finalizeLiveAdoption } from './finalizeLiveAdoption';
import { paintSymmetricDabs, symmetryFootprintsDisjoint } from '../../utils/liveSymmetry';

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
// and scratch erasing. Any doubt drops the offer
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
    finalizeLiveAdoption(surfaces, shiftLineAxisRef, isEcoMode, committed, { endpointsHeldBack: true });
    if (!candidate || !pending?.ready || pending.strokeId !== committed.id) return;
    try {
      const layerBuffer = surfaces.layerBufferRef.current;
      const lctx = layerBuffer?.getContext('2d');
      if (!layerBuffer || pending.canvas !== layerBuffer || !lctx || lctx.isContextLost?.()) {
        throw Error('sealed buffer unavailable');
      }
      if (scene.symmetryMode !== 'none' && candidate.kind === 'dab') {
        const effective = candidate.alphaLock && committed.tool !== 'eraser' && !committed.alphaLock
          ? { ...committed, alphaLock: true } : committed;
        paintSymmetricDabs(lctx, effective, scene.symmetrySettings,
          scene.canvasWidth, scene.canvasHeight, surfaces.symmetryDabs.current, true);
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

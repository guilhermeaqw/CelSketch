import type { useStageSurfaces } from './useStageSurfaces';
import type { useStrokeSession } from './useStrokeSession';
import type { Stroke } from '../../types/harmony';
import { clearLiveAdoption, pendingLiveAdoption } from '../../utils/layerHistoryCache';
import { paintRibbonAppend } from '../../utils/ribbonAppend';
import { renderLiveStrokeIncremental } from '../../utils/liveBrush';
import { trimEndpointHooks } from '../../utils/brushGeometry';
import { pointsBounds } from '../../tiles/eligibility';
import { restoreDraftRect, tileRect } from '../../tiles/draftRestore';

type AdoptionSurfaces = Pick<
  ReturnType<typeof useStageSurfaces>,
  'layerBitmapCacheRef' | 'liveStrokeCanvasRef' | 'liveDabStateRef' | 'liveAdoptionRef' | 'layerBufferRef' | 'imageTick'
>;

// Seal the stroke: paint only the final delta (points since the last
// frame, stabilizer tail, finalize dab) into the live buffer that already
// holds base + draft, then mark it adoptable as the committed bitmap.
// Any doubt drops the offer and pen-up replays as before.
export function finalizeLiveAdoption(
  surfaces: AdoptionSurfaces,
  shiftLineAxisRef: ReturnType<typeof useStrokeSession>['shiftLineAxisRef'],
  isEcoMode: boolean,
  committed: Stroke
) {
  const candidate = surfaces.liveAdoptionRef.current;
  const cache = surfaces.layerBitmapCacheRef.current;
  const pending = pendingLiveAdoption(cache);
  const drop = () => {
    surfaces.liveAdoptionRef.current = null;
    clearLiveAdoption(cache, committed.id);
  };
  if (!candidate || candidate.strokeId !== committed.id ||
      !pending || pending.strokeId !== committed.id) return;
  const layerBuffer = surfaces.layerBufferRef.current;
  if (shiftLineAxisRef.current || candidate.eco !== isEcoMode || pending.imgTick !== surfaces.imageTick ||
      !layerBuffer || pending.canvas !== layerBuffer ||
      layerBuffer.width !== candidate.width || layerBuffer.height !== candidate.height) {
    return drop();
  }
  const baseCanvas = cache.get(candidate.cacheKey)?.canvas ?? null;
  if (candidate.baseCount > 0 && !baseCanvas) return drop();
  const effective = candidate.alphaLock && committed.tool !== 'eraser' && !committed.alphaLock
    ? { ...committed, alphaLock: true } : committed;
  const lctx = layerBuffer.getContext('2d');
  if (!lctx || lctx.isContextLost?.()) return drop();
  try {
    if (candidate.kind === 'ribbon') {
      if (!paintRibbonAppend(lctx, effective,
          () => candidate.baseCount ? baseCanvas : null, candidate.ribbonBaseKey)) {
        return drop();
      }
    } else {
      // A trimmed endpoint hook was already stamped live; only a full
      // replay reproduces the committed tip, so do not adopt.
      if (trimEndpointHooks(committed.points).length !== committed.points.length) return drop();
      if (candidate.kind === 'dab') {
        renderLiveStrokeIncremental(lctx, effective, surfaces.liveDabStateRef.current, false, true);
      } else {
        const scratch = surfaces.liveStrokeCanvasRef.current;
        if (!scratch || scratch.width !== candidate.width || scratch.height !== candidate.height) {
          return drop();
        }
        const sctx = scratch.getContext('2d');
        if (!sctx || sctx.isContextLost?.()) return drop();
        renderLiveStrokeIncremental(sctx, effective, surfaces.liveDabStateRef.current, true, true);
        // Recomposite only the changed segment rect over the restored base.
        const bounds = pointsBounds(committed.points,
          Math.max(0, candidate.pointsLength - 2), committed.size * 2 + 8);
        const rect = bounds && tileRect(bounds, candidate.width, candidate.height);
        if (rect) {
          restoreDraftRect(lctx, rect, baseCanvas);
          lctx.save();
          lctx.globalAlpha = committed.opacity;
          lctx.globalCompositeOperation = candidate.alphaLock ? 'source-atop' : 'source-over';
          if (committed.preset === 'sai_binary') lctx.imageSmoothingEnabled = false;
          lctx.drawImage(scratch, rect.x, rect.y, rect.width, rect.height,
            rect.x, rect.y, rect.width, rect.height);
          lctx.restore();
        }
      }
    }
  } catch {
    return drop();
  }
  pending.ready = true;
  surfaces.liveAdoptionRef.current = null;
}

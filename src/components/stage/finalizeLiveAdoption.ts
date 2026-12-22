import { invalidateSmudgeAppend, paintSmudgeAppend } from '../../utils/smudgeAppend';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStrokeSession } from './useStrokeSession';
import type { Stroke } from '../../types/harmony';
import { clearLiveAdoption, pendingLiveAdoption } from '../../utils/layerHistoryCache';
import { viewportRibbon } from '../../utils/viewportRibbon';
import { viewportDabs } from '../../utils/viewportDabs';
import { paintRibbonAppend } from '../../utils/ribbonAppend';
import { paintMirroredRibbon } from '../../utils/mirroredRibbon';
import { renderLiveStrokeIncremental } from '../../utils/liveBrush';
import { trimEndpointHooks } from '../../utils/brushGeometry';
import { pointsBounds } from '../../tiles/eligibility';
import { restoreDraftRect, tileRect } from '../../tiles/draftRestore';
import { noteAdoptionReplay } from '../../tiles/paintStats';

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
  committed: Stroke,
  options?: { endpointsHeldBack: boolean }
) {
  const candidate = surfaces.liveAdoptionRef.current;
  const cache = surfaces.layerBitmapCacheRef.current;
  const pending = pendingLiveAdoption(cache);
  // Every drop replays the committed stroke on pen-up; record why.
  const drop = (reason: string) => {
    if (candidate?.kind==='smudge' && pending) invalidateSmudgeAppend(pending.canvas);
    noteAdoptionReplay(reason);
    surfaces.liveAdoptionRef.current = null;
    clearLiveAdoption(cache, committed.id);
  };
  if (!candidate || candidate.strokeId !== committed.id ||
      !pending || pending.strokeId !== committed.id) {
    // No sealed buffer was offered for this stroke (ineligible live path),
    // so pen-up replays. Shapes never offer and are not counted.
    if (committed.tool === 'brush' || committed.tool === 'pencil' || committed.tool === 'eraser') {
      noteAdoptionReplay(!candidate && !pending ? 'sem-oferta' : 'oferta-incompleta');
    }
    return;
  }
  const layerBuffer = surfaces.layerBufferRef.current;
  if (shiftLineAxisRef.current) return drop('linha-shift');
  if (candidate.eco !== isEcoMode) return drop('eco-mudou');
  if (pending.imgTick !== surfaces.imageTick) return drop('imagem-mudou');
  if (!layerBuffer) return drop('sem-buffer');
  if (pending.canvas !== layerBuffer) return drop('buffer-trocado');
  if (layerBuffer.width !== candidate.width || layerBuffer.height !== candidate.height) {
    return drop('tamanho-mudou');
  }
  const baseCanvas = cache.get(candidate.cacheKey)?.canvas ?? null;
  if (candidate.baseCount > 0 && !baseCanvas) return drop('base-sumiu');
  const effective = candidate.alphaLock && committed.tool !== 'eraser' && !committed.alphaLock
    ? { ...committed, alphaLock: true } : committed;
  const lctx = layerBuffer.getContext('2d');
  if (!lctx || lctx.isContextLost?.()) return drop('contexto-perdido');
  try {
    if(candidate.projection){
      const projection=candidate.projection;
      if(!candidate.adoptableTarget || !projection.key || !candidate.cacheKey.endsWith(projection.key) ||
         !pending.key.endsWith(projection.key))return drop('vista-mudou');
      const entry=cache.get(candidate.cacheKey);
      if(candidate.baseCount && (!entry || entry.imgTick!==pending.imgTick ||
         entry.canvas.width!==candidate.width || entry.canvas.height!==candidate.height ||
         entry.width!==candidate.width || entry.height!==candidate.height ||
         entry.strokesRef.length!==candidate.baseCount ||
         entry.strokesRef[candidate.baseCount-1]?.points!==pending.baseLastPoints ||
         entry.canvas.getContext('2d')?.isContextLost?.()))return drop('base-mudou');
      const paint=candidate.kind==='ribbon' ? viewportRibbon : viewportDabs;
      if(!paint(lctx,effective,projection,()=>candidate.baseCount?baseCanvas:null,
          projection.revision,true))return drop('vista-invalida');
    } else if (candidate.kind === 'smudge') {
      const entry=cache.get(candidate.cacheKey);
      if (candidate.baseCount && (!entry || entry.imgTick!==pending.imgTick ||
          entry.strokesRef.length!==candidate.baseCount ||
          entry.strokesRef[candidate.baseCount-1]?.points!==pending.baseLastPoints ||
          entry.canvas.width!==candidate.width || entry.canvas.height!==candidate.height ||
          entry.canvas.getContext('2d')?.isContextLost?.())) return drop('base-mudou');
      if (!paintSmudgeAppend(lctx,effective,()=>candidate.baseCount?baseCanvas:null,
          candidate.ribbonBaseKey+':'+isEcoMode,true)) return drop('mistura-invalida');
      invalidateSmudgeAppend(layerBuffer);
    } else if (candidate.kind === 'ribbon') {
      const background = () => candidate.baseCount ? baseCanvas : null;
      const mirrored = candidate.symmetryMode && candidate.symmetryMode !== 'none';
      const painted = mirrored
        ? candidate.symmetrySettings && paintMirroredRibbon(lctx, effective, background,
            candidate.ribbonBaseKey, candidate.symmetrySettings, surfaces.liveStrokeCanvasRef, true)
        : paintRibbonAppend(lctx, effective, background, candidate.ribbonBaseKey);
      if (!painted) {
        return drop('ribbon-recusou');
      }
    } else {
      // The sealer holds back endpoints, so the incremental renderer can
      // apply the trim without probing (and potentially copying) all points.
      if (!options?.endpointsHeldBack &&
          trimEndpointHooks(committed.points).length !== committed.points.length) {
        return drop('ponta-aparada');
      }
      if (candidate.kind === 'dab') {
        renderLiveStrokeIncremental(lctx, effective, surfaces.liveDabStateRef.current, false, true);
      } else {
        const scratch = surfaces.liveStrokeCanvasRef.current;
        if (!scratch || scratch.width !== candidate.width || scratch.height !== candidate.height) {
          return drop('scratch-invalido');
        }
        const sctx = scratch.getContext('2d');
        if (!sctx || sctx.isContextLost?.()) return drop('contexto-perdido');
        renderLiveStrokeIncremental(sctx, effective, surfaces.liveDabStateRef.current, true, true);
        // Recomposite only the changed segment rect over the restored base.
        const bounds = pointsBounds(committed.points,
          Math.max(0, candidate.pointsLength - 2), committed.size * 2 + 8);
        const rect = bounds && tileRect(bounds, candidate.width, candidate.height);
        if (rect) {
          restoreDraftRect(lctx, rect, baseCanvas);
          lctx.save();
          lctx.globalAlpha = committed.opacity;
          lctx.globalCompositeOperation = committed.tool === 'eraser'
            ? 'destination-out' : candidate.alphaLock ? 'source-atop' : 'source-over';
          if (committed.preset === 'sai_binary') lctx.imageSmoothingEnabled = false;
          lctx.drawImage(scratch, rect.x, rect.y, rect.width, rect.height,
            rect.x, rect.y, rect.width, rect.height);
          lctx.restore();
        }
      }
    }
  } catch {
    return drop('excecao');
  }
  pending.ready = true;
  surfaces.liveAdoptionRef.current = null;
}

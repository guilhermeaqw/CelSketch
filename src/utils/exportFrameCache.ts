import type { DrawingLayer, PostProcessSettings, Stroke } from '../types/harmony';
import { getActiveCameraLayer, getInterpolatedCamera } from './cameraUtils.ts';
import { drawnStack } from './drawnStack.ts';
import { getEffectiveFrameStrokes } from './frameIndex.ts';
import { imageReady, strokeImageUrls } from './imageCache.ts';
import { getInterpolatedLayerTransform, getLayerEffectiveOpacity } from './layerState.ts';
import { memorySliceBytes, registerGovernedCache } from './memoryGovernor.ts';
import { orderedPaper } from './orderedPaper.ts';
import { globalEcoMode } from './renderQuality.ts';

// Sessão de export proporcional ao que mudou. Duas reutilizações, ambas por
// identidade (o documento é imutável: editar troca o array de strokes do cel,
// como já assumem frameIndex, playbackCache e o CaptureRaster):
// 1. Frame inteiro: assinatura O(camadas desenhadas) com o cel efetivo de cada
//    camada visível (+ fonte de máscara), transform/opacidade/efeitos, câmera,
//    fundo e pós. Hold/fundo parado repete a assinatura e o canvas do chamador
//    já contém o frame: custo perto de zero, sem render nem encode repetido.
// 2. Raster por cel: camada estática (fundo) é pintada uma vez e composta por
//    drawImage nos frames seguintes, mesmo com personagem/câmera movendo.
//    Transform, opacidade, blend, efeitos e curva ficam fora do raster e são
//    aplicados na composição, então animá-los não invalida o cache.
// O raster é limitado pela fatia 'layerBitmaps' do governador (LRU) e a sessão
// se registra nele com prioridade baixa: sob pressão, despeja primeiro.

const EMPTY_CEL = {};
let sessionSeq = 0;

// Text depends on font loading state; never freeze it into a raster.
// Asset cels are cacheable only while every image/stamp frame has settled.
const assetFree = new WeakMap<Stroke[], boolean>();
export function celCacheable(strokes: Stroke[]): boolean {
  let free = assetFree.get(strokes);
  if (free === undefined) {
    free = !strokes.some(st => st.tool === 'text');
    if (free && strokeImageUrls(strokes).length === 0) assetFree.set(strokes, true);
    else if (!free) assetFree.set(strokes, false);
  }
  if (!free) return false;
  return strokeImageUrls(strokes).every(imageReady);
}

function postTokens(pp: PostProcessSettings | null | undefined, out: unknown[]) {
  if (!pp) { out.push(null); return; }
  out.push(pp.enabled, pp.bloomIntensity, pp.bloomRadius, pp.bloomThreshold,
    pp.chromaticAberration, pp.vignette, pp.motionBlur, pp.motionBlurAngle, pp.focusBlur, pp.focusX, pp.focusY, pp.focusRadius, pp.filmGrain,
    pp.glitchShift, pp.glitchPattern, pp.glitchSize, pp.glitchSeed, pp.glitchInterval,
    pp.creativeStyle, pp.creativeAmount, pp.creativeDensity, pp.creativeSize,
    pp.creativeDirection, pp.creativeColorA, pp.creativeColorB);
}

function layerTokens(
  layers: DrawingLayer[], layer: DrawingLayer, frame: number,
  paper: DrawingLayer | undefined, out: unknown[]
) {
  const strokes = getEffectiveFrameStrokes(layer, frame);
  const kf = getInterpolatedLayerTransform(layer, frame);
  const e = layer.effects;
  out.push(
    strokes.length ? strokes : EMPTY_CEL,
    layer.blendMode || 'source-over', !!layer.clippingMask, !!layer.adjustment,
    layer === paper, kf.x, kf.y, kf.scale, kf.rotation,
    getLayerEffectiveOpacity(layer, layers, frame, kf.opacity),
    e?.filter?.frame && e.filter.frame!==frame ? null : e?.filter ?? null, e?.blur || 0, e?.glow || 0, e?.glowColor || '', !!e?.dropShadow,
    e?.outline?.enabled ? e.outline : null, e?.curveMid ?? 128, e?.curvePoints ?? null
  );
  if (layer.adjustment) postTokens(layer.postProcess, out);
}

export interface ExportCacheStats {
  frameHits: number;
  frameMisses: number;
  rasterHits: number;
  rasterMisses: number;
  rasterEntries: number;
  rasterBytes: number;
}

export interface ExportFrameCache {
  /**
   * True when `canvas` already holds exactly this frame (caller must not have
   * mutated/resized it since the matching render). On false the signature is
   * recorded: the caller must render into that canvas now, or release the
   * session if rendering fails.
   */
  claimFrame(
    canvas: HTMLCanvasElement, layers: DrawingLayer[], frame: number,
    width: number, height: number, bgColor: string | null,
    useCamera: boolean, postProcess?: PostProcessSettings | null
  ): boolean;
  raster(strokes: Stroke[], width: number, height: number): HTMLCanvasElement | undefined;
  store(strokes: Stroke[], canvas: HTMLCanvasElement): void;
  stats(): ExportCacheStats;
  release(): void;
}

export function createExportFrameCache(
  maxBytes = memorySliceBytes('layerBitmaps')
): ExportFrameCache {
  const rasters = new Map<Stroke[], { canvas: HTMLCanvasElement; bytes: number }>();
  let rasterBytes = 0;
  let rasterWidth = 0;
  let rasterHeight = 0;
  let rasterEco = globalEcoMode;
  let lastCanvas: HTMLCanvasElement | null = null;
  let lastSignature: unknown[] | null = null;
  let frameHits = 0, frameMisses = 0, rasterHits = 0, rasterMisses = 0;
  let released = false;

  const dispose = (canvas: HTMLCanvasElement) => { canvas.width = 0; canvas.height = 0; };
  const clearRasters = () => {
    for (const entry of rasters.values()) dispose(entry.canvas);
    rasters.clear();
    rasterBytes = 0;
  };
  const evictOldest = () => {
    const oldest = rasters.entries().next().value;
    if (!oldest) return 0;
    rasters.delete(oldest[0]);
    rasterBytes -= oldest[1].bytes;
    dispose(oldest[1].canvas);
    return oldest[1].bytes;
  };

  const unregister = registerGovernedCache({
    id: `export-${++sessionSeq}`,
    priority: 5,
    estimateBytes: () => rasterBytes,
    evict: (bytesToFree) => {
      let freed = 0;
      while (freed < bytesToFree && rasters.size) freed += evictOldest();
      return freed;
    }
  });

  return {
    claimFrame(canvas, layers, frame, width, height, bgColor, useCamera, postProcess) {
      const paper = bgColor && bgColor !== 'transparent' ? orderedPaper(layers) : undefined;
      const signature: unknown[] = [
        width, height, bgColor, useCamera, globalEcoMode, !!paper,
        layers.some(l => l.adjustment && l.visible && !l.clippingMask)
      ];
      postTokens(postProcess, signature);
      const camLayer = useCamera ? getActiveCameraLayer(layers) : null;
      if (camLayer) {
        const cam = getInterpolatedCamera(camLayer, frame);
        signature.push(cam.x, cam.y, cam.zoom, cam.rotation);
      } else signature.push(null);
      for (const entry of drawnStack(layers, frame, paper)) {
        layerTokens(layers, entry.layer, frame, paper, signature);
        if (entry.maskSource) {
          signature.push('mask');
          layerTokens(layers, entry.maskSource, frame, paper, signature);
        }
      }
      if (lastCanvas === canvas && lastSignature &&
          lastSignature.length === signature.length &&
          lastSignature.every((token, i) => token === signature[i])) {
        frameHits++;
        return true;
      }
      frameMisses++;
      lastCanvas = canvas;
      lastSignature = signature;
      return false;
    },
    raster(strokes, width, height) {
      if (width !== rasterWidth || height !== rasterHeight || globalEcoMode !== rasterEco) {
        clearRasters();
        rasterWidth = width;
        rasterHeight = height;
        rasterEco = globalEcoMode;
        rasterMisses++;
        return undefined;
      }
      const entry = rasters.get(strokes);
      if (!entry) { rasterMisses++; return undefined; }
      // Refresh LRU order: static backgrounds stay resident.
      rasters.delete(strokes);
      rasters.set(strokes, entry);
      rasterHits++;
      return entry.canvas;
    },
    store(strokes, canvas) {
      if (released) { dispose(canvas); return; }
      if (canvas.width !== rasterWidth || canvas.height !== rasterHeight ||
          globalEcoMode !== rasterEco) {
        clearRasters();
        rasterWidth = canvas.width;
        rasterHeight = canvas.height;
        rasterEco = globalEcoMode;
      }
      const bytes = Math.max(1, canvas.width * canvas.height * 4);
      const previous = rasters.get(strokes);
      if (previous) {
        rasters.delete(strokes);
        rasterBytes -= previous.bytes;
        if (previous.canvas !== canvas) dispose(previous.canvas);
      }
      // One oversize cel (e.g. 8K background) is still worth keeping alone.
      while (rasters.size && rasterBytes + bytes > maxBytes) evictOldest();
      rasters.set(strokes, { canvas, bytes });
      rasterBytes += bytes;
    },
    stats: () => ({
      frameHits, frameMisses, rasterHits, rasterMisses,
      rasterEntries: rasters.size, rasterBytes
    }),
    release() {
      if (released) return;
      released = true;
      unregister();
      clearRasters();
      lastCanvas = null;
      lastSignature = null;
    }
  };
}

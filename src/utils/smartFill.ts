import type { DrawingLayer, Point } from '../types/harmony';
import { renderFrameToCanvas } from './canvasRenderer';
import { renderSingleLayerToCtx, buildClipMaskLocal } from './fillRaster';
import { chamferMorphClose, buildBarrierMask } from './smartFillBarriers';
import { buildSmartStrategies, buildFinerGapSchedule, type SmartFillReference } from './smartFillStrategy';
import { sampleBrushSeeds, buildBrushMask } from './smartBrushMask';
import { buildSilhouetteMask } from './silhouetteMask';
import { buildEnclosureMask } from './enclosureMask';
import { prepareFillLasso } from './fillLasso';
import { exportCroppedMaskPng, type SmartFillResult } from './smartFillPng';

export { chamferMorphClose };
export type { SmartFillReference };
export type { SmartFillResult };

export interface SmartFillOutcome {
  fill: SmartFillResult | null;
  message: string;
}

function renderReferencePixels(
  layers: DrawingLayer[],
  activeLayerId: string,
  reference: SmartFillReference,
  frame: number,
  width: number,
  height: number,
  bx0: number,
  by0: number,
  bw: number,
  bh: number
): Uint8ClampedArray | null {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;

  if (reference === 'active') {
    const active = layers.find((l) => l.id === activeLayerId);
    if (active) renderSingleLayerToCtx(sctx, active, frame, width, height);
  } else if (reference === 'all' || reference === 'other') {
    const targetLayers =
      reference === 'other' ? layers.filter((l) => l.id !== activeLayerId) : layers;
    renderFrameToCanvas(srcCanvas, targetLayers, frame, width, height, null, false);
  } else {
    // Specific layer chosen by user ("Usar linhas de: <Layer Name>")!
    const chosen = layers.find((l) => l.id === reference && l.type === 'drawing');
    if (chosen) {
      renderSingleLayerToCtx(sctx, chosen, frame, width, height);
    } else {
      // Fallback cleanly if chosen layer was deleted
      renderFrameToCanvas(srcCanvas, layers, frame, width, height, null, false);
    }
  }
  return sctx.getImageData(bx0, by0, bw, bh).data;
}

/**
 * Next-Gen Smart "Enclose and Fill" (Fechar e Preencher — Clip Studio Paint style!)
 * Handles:
 *  - Empty color layers (automatic fallback to Other/All layers!)
 *  - Already-colored layers (automatic fallback to Other layers / Dark Lineart detection!)
 *  - Open hand-drawn sketch gaps (circular Chamfer Close Gap + Progressive Auto-Gap Rescue up to 42px!)
 *  - Busts/portraits touching canvas edges (4-corner smart exterior flood!)
 *  - Anti-halo expansion clamped strictly inside the silhouette (ZERO leak outside!)
 */
export function performEncloseAndFill(
  layers: DrawingLayer[],
  activeLayerId: string,
  reference: SmartFillReference,
  frame: number,
  width: number,
  height: number,
  lassoPoly: Point[] | null,
  fillHex: string,
  tolerance = 32,
  expandPx = 1,
  closeGapPx = 10,
  bridgeInternalLines = true,
  clipPolys?: Point[][] | Point[] | null,
  clipInverted = false,
  autoRescueGap = true
): SmartFillOutcome {
  if (width <= 0 || height <= 0) {
    return { fill: null, message: 'Canvas inválido.' };
  }
  const lasso = prepareFillLasso(lassoPoly, width, height, closeGapPx, expandPx, autoRescueGap);
  if (lasso.error !== undefined) return { fill: null, message: lasso.error };
  const { bx0, by0, bw, bh, inLasso, fullFrameMode, lassoArea } = lasso;
  const clipMask = buildClipMaskLocal(clipPolys, clipInverted, width, height, bx0, by0, bw, bh);

  // Build candidate reference strategies (supports specific layer ID, 'all', 'active', + smart fallbacks!)
  const strategies = buildSmartStrategies(reference, layers);

  // Finer progressive gap schedule: user's chosen gap first, then smallest clean circular gap rescue!
  const gapSchedule = buildFinerGapSchedule(closeGapPx, autoRescueGap);

  const enclosure = { inLasso, clipMask, bw, bh, fullFrameMode, lassoArea, bridgeInternalLines, expandPx };
  let sawAnyBarrier = false;

  for (const strat of strategies) {
    const srcData = renderReferencePixels(layers, activeLayerId, strat.ref, frame, width, height, bx0, by0, bw, bh);
    if (!srcData) continue;

    const { rawBarrier, barrierCount } = buildBarrierMask(srcData, bw, bh, tolerance, strat.darkLines);
    if (barrierCount === 0) continue;
    sawAnyBarrier = true;

    for (let gIdx = 0; gIdx < gapSchedule.length; gIdx++) {
      const tryGap = gapSchedule[gIdx];
      const closedBarrier = tryGap > 0 ? chamferMorphClose(rawBarrier, bw, bh, tryGap) : rawBarrier;
      const region = buildEnclosureMask(rawBarrier, closedBarrier, gIdx > 0, enclosure);
      if (!region) continue;
      const exported = exportCroppedMaskPng(region, bw, bx0, by0, fillHex, tryGap, strat.tag);
      if (exported) {
        const extraNote =
          gIdx > 0
            ? ` (lacunas fechadas auto: ${tryGap}px)`
            : strat.tag
              ? ` (${strat.tag})`
              : '';
        return {
          fill: exported,
          message: `Preenchido com sucesso${extraNote}!`
        };
      }
    }
  }

  if (!sawAnyBarrier) {
    return {
      fill: null,
      message: 'Nenhum traço encontrado neste frame para preencher.'
    };
  }
  return {
    fill: null,
    message: 'Área aberta demais — feche a linha ou aumente "Fechar Lacunas".'
  };
}

/**
 * Smart Fill Brush ("Pincel Mágico / Paint Unfilled"):
 * Swipe a single stroke across multiple enclosed regions (hair locks, folds, eyes, clothes)
 * and EVERY enclosed region touched by the stroke is automatically flood-filled inside the lineart!
 * Automatically ignores the exterior background sea so starting/ending a swipe outside the drawing NEVER leaks!
 */
export function performSmartBrushFill(
  layers: DrawingLayer[],
  activeLayerId: string,
  reference: SmartFillReference,
  frame: number,
  width: number,
  height: number,
  brushPoints: Point[],
  fillHex: string,
  tolerance = 32,
  expandPx = 1,
  closeGapPx = 10,
  clipPolys?: Point[][] | Point[] | null,
  clipInverted = false
): SmartFillOutcome {
  if (width <= 0 || height <= 0 || brushPoints.length === 0) {
    return { fill: null, message: 'Passe o pincel sobre as áreas que deseja preencher.' };
  }

  const clipMask = buildClipMaskLocal(clipPolys, clipInverted, width, height, 0, 0, width, height);

  const seeds = sampleBrushSeeds(brushPoints, width, height);

  // Try reference strategy (specific layer ID, 'all', 'active', + smart fallbacks!)
  const strategies = buildSmartStrategies(reference, layers);

  for (const strat of strategies) {
    const srcData = renderReferencePixels(layers, activeLayerId, strat.ref, frame, width, height, 0, 0, width, height);
    if (!srcData) continue;

    const { rawBarrier, barrierCount } = buildBarrierMask(srcData, width, height, tolerance, strat.darkLines);
    if (barrierCount === 0) continue;

    const closedBarrier = closeGapPx > 0 ? chamferMorphClose(rawBarrier, width, height, closeGapPx) : rawBarrier;
    const region = buildBrushMask(closedBarrier, clipMask, seeds, width, height, expandPx);
    if (!region) continue;
    const exported = exportCroppedMaskPng(region, width, 0, 0, fillHex, closeGapPx, strat.tag);
    if (exported) {
      return {
        fill: exported,
        message: 'Áreas preenchidas com Pincel Mágico!'
      };
    }
  }

  return {
    fill: null,
    message: 'Passe o pincel por dentro de uma área fechada (ou aumente Fechar Lacunas).'
  };
}

/**
 * Outside-Click Silhouette Fill ("Silhueta — Clicar Fora"):
 *  - Click OUTSIDE the drawing (anywhere in empty background) -> floods the exact background from
 *    your click, INVERTS it, automatically rescues open sketch gaps up to 46px, and fills the
 *    ENTIRE solid character silhouette tucked cleanly under the lineart (ZERO halos, ZERO outer bleed)!
 *  - Click INSIDE an enclosed part (hair, shirt, eye) -> automatically fills just that enclosed part!
 */
export function performOutsideClickSilhouetteFill(
  layers: DrawingLayer[],
  activeLayerId: string,
  reference: SmartFillReference,
  frame: number,
  width: number,
  height: number,
  clickX: number,
  clickY: number,
  fillHex: string,
  closeGapPx = 12,
  clipPolys?: Point[][] | Point[] | null,
  clipInverted = false
): SmartFillOutcome {
  if (width <= 0 || height <= 0) {
    return { fill: null, message: 'Canvas inválido.' };
  }
  const cx0 = Math.max(0, Math.min(width - 1, Math.round(clickX)));
  const cy0 = Math.max(0, Math.min(height - 1, Math.round(clickY)));
  const clipMask = buildClipMaskLocal(clipPolys, clipInverted, width, height, 0, 0, width, height);

  const strategies = buildSmartStrategies(reference, layers);
  const gapSchedule = buildFinerGapSchedule(closeGapPx, true);

  let sawAnyBarrier = false;

  for (const strat of strategies) {
    const srcData = renderReferencePixels(layers, activeLayerId, strat.ref, frame, width, height, 0, 0, width, height);
    if (!srcData) continue;

    const { rawBarrier, barrierCount } = buildBarrierMask(srcData, width, height, 32, strat.darkLines);
    if (barrierCount === 0) continue;
    sawAnyBarrier = true;

    for (let gIdx = 0; gIdx < gapSchedule.length; gIdx++) {
      const tryGap = gapSchedule[gIdx];
      const closedBarrier = tryGap > 0 ? chamferMorphClose(rawBarrier, width, height, tryGap) : rawBarrier;

      const region = buildSilhouetteMask(rawBarrier, closedBarrier, clipMask, width, height, cx0, cy0, gIdx > 0);
      if (!region) continue;
      const exported = exportCroppedMaskPng(region, width, 0, 0, fillHex, tryGap, strat.tag);
      if (exported) {
        if (!region.reachedBorder) {
          return {
            fill: exported,
            message: 'Área preenchida!'
          };
        }
        const note = gIdx > 0 ? ` (lacunas fechadas: ${tryGap}px)` : '';
        return {
          fill: exported,
          message: `Silhueta preenchida${note}!`
        };
      }
    }
  }

  if (!sawAnyBarrier) {
    return { fill: null, message: 'Nenhum traço encontrado neste frame.' };
  }
  return {
    fill: null,
    message: 'Desenho com abertura grande — aumente "Fechar Lacunas" ou feche a ponta.'
  };
}

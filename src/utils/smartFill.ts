import type { DrawingLayer, Point } from '../types/harmony';
import { traceSelectionPath } from './selectionUtils';
import { getEffectiveFrameStrokes, getInterpolatedLayerTransform } from './layerResolver';
import { renderFrameToCanvas, renderStroke } from './canvasRenderer';

/** 'all' = all visible layers, 'active' = current layer, 'other' = all visible except current, or any specific layer.id */
export type SmartFillReference = string;

export interface SmartFillResult {
  dataUrl: string;
  x: number;
  y: number;
  w: number;
  h: number;
  usedGapPx: number;
  usedFallback?: string;
}

export interface SmartFillOutcome {
  fill: SmartFillResult | null;
  message: string;
}

/**
 * 2-Pass Chamfer 3-4 Distance Transform — O(W*H) independent of radius!
 * Produces smooth circular morphological closing (no boxy square corners) to seal hand-drawn lineart gaps.
 */
function chamferDistanceFrom(mask: Uint8Array, w: number, h: number, targetVal: 0 | 1): Uint16Array {
  const total = w * h;
  const INF = 60000;
  const dist = new Uint16Array(total);
  for (let i = 0; i < total; i++) {
    dist[i] = mask[i] === targetVal ? 0 : INF;
  }

  // Forward pass (top-left -> bottom-right)
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      let d = dist[i];
      if (d === 0) continue;
      if (x > 0) {
        const c = dist[i - 1] + 3;
        if (c < d) d = c;
      }
      if (y > 0) {
        const up = i - w;
        const c = dist[up] + 3;
        if (c < d) d = c;
        if (x > 0) {
          const c2 = dist[up - 1] + 4;
          if (c2 < d) d = c2;
        }
        if (x < w - 1) {
          const c3 = dist[up + 1] + 4;
          if (c3 < d) d = c3;
        }
      }
      dist[i] = d;
    }
  }

  // Backward pass (bottom-right -> top-left)
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = row + x;
      let d = dist[i];
      if (d === 0) continue;
      if (x < w - 1) {
        const c = dist[i + 1] + 3;
        if (c < d) d = c;
      }
      if (y < h - 1) {
        const dn = i + w;
        const c = dist[dn] + 3;
        if (c < d) d = c;
        if (x < w - 1) {
          const c2 = dist[dn + 1] + 4;
          if (c2 < d) d = c2;
        }
        if (x > 0) {
          const c3 = dist[dn - 1] + 4;
          if (c3 < d) d = c3;
        }
      }
      dist[i] = d;
    }
  }

  return dist;
}

export function chamferMorphClose(barrier: Uint8Array, w: number, h: number, gapPx: number): Uint8Array {
  if (gapPx <= 0) return barrier;
  const radius = Math.max(1, Math.ceil(gapPx / 2));
  const thresh = radius * 3;
  const total = w * h;

  // 1. Circular dilation of barrier (seals gaps up to ~2*radius px)
  const d1 = chamferDistanceFrom(barrier, w, h, 1);
  const dilated = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (d1[i] <= thresh) dilated[i] = 1;
  }

  // 2. Circular erosion back to original stroke thickness while keeping sealed gaps bridged
  const d2 = chamferDistanceFrom(dilated, w, h, 0);
  const closed = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (d2[i] > thresh) closed[i] = 1;
  }
  return closed;
}

function renderSingleLayerToCtx(
  sctx: CanvasRenderingContext2D,
  layer: DrawingLayer,
  frame: number,
  width: number,
  height: number
): void {
  sctx.clearRect(0, 0, width, height);
  const strokes = getEffectiveFrameStrokes(layer, frame);
  const kf = getInterpolatedLayerTransform(layer, frame);
  sctx.save();
  sctx.translate(width / 2 + kf.x, height / 2 + kf.y);
  sctx.rotate((kf.rotation * Math.PI) / 180);
  sctx.scale(kf.scale, kf.scale);
  sctx.translate(-width / 2, -height / 2);
  for (const st of strokes) {
    renderStroke(sctx, st);
  }
  sctx.restore();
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

function buildSmartStrategies(
  reference: SmartFillReference,
  layers: DrawingLayer[]
): Array<{ ref: SmartFillReference; darkLines: boolean; tag?: string }> {
  const isSpecificLayer =
    reference !== 'all' &&
    reference !== 'active' &&
    reference !== 'other' &&
    layers.some((l) => l.id === reference && l.type === 'drawing');

  if (isSpecificLayer) {
    // User explicitly picked a Lineart layer! Respect it strictly first, then dark-line on it!
    return [
      { ref: reference, darkLines: false },
      { ref: reference, darkLines: true, tag: 'traço escuro' }
    ];
  }
  const strategies: Array<{ ref: SmartFillReference; darkLines: boolean; tag?: string }> = [
    { ref: reference === 'active' || reference === 'other' ? reference : 'all', darkLines: false }
  ];
  if (reference !== 'other') {
    strategies.push({
      ref: 'other',
      darkLines: false,
      tag: reference === 'active' ? 'outras camadas' : 'lineart de outras camadas'
    });
  }
  strategies.push({ ref: 'all', darkLines: true, tag: 'traço escuro' });
  return strategies;
}

function buildFinerGapSchedule(baseGap: number, autoRescue: boolean): number[] {
  const g0 = Math.max(0, Math.round(baseGap));
  const list = [g0];
  if (!autoRescue) return list;
  // Finer increments keep sharp anime hair spikes & fingers crisp while still rescuing wide sketch gaps!
  for (const step of [g0 + 6, g0 + 14, g0 + 24, 46]) {
    const clamped = Math.min(48, step);
    if (clamped > list[list.length - 1]) list.push(clamped);
  }
  return list;
}

function buildBarrierMask(
  srcData: Uint8ClampedArray,
  bw: number,
  bh: number,
  tolerance: number,
  forceDarkLines = false
): { rawBarrier: Uint8Array; barrierCount: number; isOpaqueBg: boolean } {
  const localTotal = bw * bh;
  const rawBarrier = new Uint8Array(localTotal);
  let barrierCount = 0;

  if (forceDarkLines) {
    // Fallback mode for re-coloring inside an already-filled region: detect dark lineart strokes!
    const lumaMax = Math.min(200, Math.max(90, 145 + Math.round((tolerance - 32) * 0.4)));
    for (let i = 0; i < localTotal; i++) {
      const p = i * 4;
      if (srcData[p + 3] >= 70) {
        const luma = 0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2];
        if (luma <= lumaMax) {
          rawBarrier[i] = 1;
          barrierCount++;
        }
      }
    }
    return { rawBarrier, barrierCount, isOpaqueBg: false };
  }

  // Detect whether reference has an opaque paper/background layer (sample corners + perimeter)
  let borderSamples = 0;
  let opaqueBorderSamples = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  const sampleBorder = (idx: number) => {
    borderSamples++;
    const p = idx * 4;
    if (srcData[p + 3] >= 230) {
      opaqueBorderSamples++;
      sumR += srcData[p];
      sumG += srcData[p + 1];
      sumB += srcData[p + 2];
    }
  };
  const stepX = Math.max(1, Math.floor(bw / 64));
  const stepY = Math.max(1, Math.floor(bh / 64));
  for (let x = 0; x < bw; x += stepX) {
    sampleBorder(x);
    sampleBorder((bh - 1) * bw + x);
  }
  for (let y = 0; y < bh; y += stepY) {
    sampleBorder(y * bw);
    sampleBorder(y * bw + (bw - 1));
  }

  const isOpaqueBg = borderSamples > 0 && opaqueBorderSamples / borderSamples >= 0.55;
  const bgR = opaqueBorderSamples > 0 ? Math.round(sumR / opaqueBorderSamples) : 255;
  const bgG = opaqueBorderSamples > 0 ? Math.round(sumG / opaqueBorderSamples) : 255;
  const bgB = opaqueBorderSamples > 0 ? Math.round(sumB / opaqueBorderSamples) : 255;

  // Transparent layers: generous low threshold (~32 alpha at default tolerance) so pencil/sketch lines ALWAYS register!
  const alphaThreshold = Math.max(16, Math.min(180, Math.round(28 + tolerance * 0.35)));
  const colorTol = Math.max(16, tolerance);

  for (let i = 0; i < localTotal; i++) {
    const p = i * 4;
    let isBar: boolean;
    if (isOpaqueBg) {
      isBar =
        srcData[p + 3] < 180 ||
        Math.abs(srcData[p] - bgR) > colorTol ||
        Math.abs(srcData[p + 1] - bgG) > colorTol ||
        Math.abs(srcData[p + 2] - bgB) > colorTol;
    } else {
      isBar = srcData[p + 3] >= alphaThreshold;
    }
    if (isBar) {
      rawBarrier[i] = 1;
      barrierCount++;
    }
  }
  return { rawBarrier, barrierCount, isOpaqueBg };
}

/**
 * Flood-fills the exterior "outside sea" on `closedBarrier`.
 * - In `fullFrameMode`: seeds from the 4 CORNERS (and nearby clear edge pixels if a corner is blocked),
 *   so portraits/busts touching the bottom or side canvas edge NEVER leak!
 * - In `lasso` mode: seeds from all `!inLasso` non-barrier pixels (never seeding from inside the lasso!).
 */
function floodOutsideSea(
  closedBarrier: Uint8Array,
  inLasso: Uint8Array | null,
  bw: number,
  bh: number,
  fullFrameMode: boolean
): Uint8Array {
  const localTotal = bw * bh;
  const outside = new Uint8Array(localTotal);
  const stack: number[] = [];

  const seed = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= bw || y >= bh) return;
    const idx = y * bw + x;
    if (!outside[idx] && closedBarrier[idx] === 0) {
      outside[idx] = 1;
      stack.push(x, y);
    }
  };

  if (fullFrameMode) {
    // 4-Corner smart seeding: floods 100% of background around floating art AND seals busts/portraits touching bottom/side edges!
    const corners: Array<[number, number, number, number]> = [
      [0, 0, 1, 1],
      [bw - 1, 0, -1, 1],
      [0, bh - 1, 1, -1],
      [bw - 1, bh - 1, -1, -1]
    ];
    for (const [cx, cy, dx, dy] of corners) {
      let seeded = false;
      for (let d = 0; d <= 16 && !seeded; d++) {
        const px = cx + dx * d;
        const py = cy + dy * d;
        if (px >= 0 && px < bw && closedBarrier[cy * bw + px] === 0) {
          seed(px, cy);
          seeded = true;
        }
        if (!seeded && py >= 0 && py < bh && closedBarrier[py * bw + cx] === 0) {
          seed(cx, py);
          seeded = true;
        }
      }
    }
    // If ALL 4 corners were covered by art, fall back to seeding top edge clear pixels
    if (stack.length === 0) {
      for (let x = 0; x < bw; x++) seed(x, 0);
      for (let y = 0; y < bh; y++) {
        seed(0, y);
        seed(bw - 1, y);
      }
    }
  } else if (inLasso) {
    // Mark all !inLasso non-barrier pixels as outside, and ONLY push boundary seeds adjacent to `inLasso` (avoids multi-million stack spike!)
    for (let y = 0; y < bh; y++) {
      const row = y * bw;
      for (let x = 0; x < bw; x++) {
        const idx = row + x;
        if (!inLasso[idx] && closedBarrier[idx] === 0) {
          outside[idx] = 1;
          const touchesLasso =
            (x > 0 && inLasso[idx - 1]) ||
            (x + 1 < bw && inLasso[idx + 1]) ||
            (y > 0 && inLasso[idx - bw]) ||
            (y + 1 < bh && inLasso[idx + bw]);
          if (touchesLasso) {
            stack.push(x, y);
          }
        }
      }
    }
  }

  // Fast 4-connected scanline flood-fill
  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    let lx = x;
    while (lx > 0 && !outside[y * bw + lx - 1] && closedBarrier[y * bw + lx - 1] === 0) {
      lx--;
      outside[y * bw + lx] = 1;
    }
    let rx = x;
    while (rx < bw - 1 && !outside[y * bw + rx + 1] && closedBarrier[y * bw + rx + 1] === 0) {
      rx++;
      outside[y * bw + rx] = 1;
    }
    let spanUp = false;
    let spanDn = false;
    for (let cx = lx; cx <= rx; cx++) {
      if (y > 0) {
        const up = (y - 1) * bw + cx;
        const ok = !outside[up] && closedBarrier[up] === 0;
        if (!spanUp && ok) {
          outside[up] = 1;
          stack.push(cx, y - 1);
          spanUp = true;
        } else if (spanUp && !ok) {
          spanUp = false;
        }
      }
      if (y < bh - 1) {
        const dn = (y + 1) * bw + cx;
        const ok = !outside[dn] && closedBarrier[dn] === 0;
        if (!spanDn && ok) {
          outside[dn] = 1;
          stack.push(cx, y + 1);
          spanDn = true;
        } else if (spanDn && !ok) {
          spanDn = false;
        }
      }
    }
  }

  return outside;
}

function buildClipMaskLocal(
  clipPolys: Point[][] | Point[] | null | undefined,
  clipInverted: boolean,
  width: number,
  height: number,
  bx0: number,
  by0: number,
  bw: number,
  bh: number
): Uint8Array | null {
  const normalized: Point[][] =
    !clipPolys || clipPolys.length === 0
      ? []
      : Array.isArray(clipPolys[0])
        ? (clipPolys as Point[][])
        : [clipPolys as Point[]];
  if (normalized.length === 0 || !normalized.some((p) => p.length >= 3)) return null;
  const mc = document.createElement('canvas');
  mc.width = width;
  mc.height = height;
  const mctx = mc.getContext('2d', { willReadFrequently: true });
  if (!mctx) return null;
  mctx.fillStyle = '#fff';
  traceSelectionPath(mctx, normalized, clipInverted, width, height);
  mctx.fill('evenodd');
  const md = mctx.getImageData(bx0, by0, bw, bh).data;
  const clipMask = new Uint8Array(bw * bh);
  for (let i = 0; i < clipMask.length; i++) {
    if (md[i * 4 + 3] > 127) clipMask[i] = 1;
  }
  return clipMask;
}

function exportCroppedMaskPng(
  mask: Uint8Array,
  bw: number,
  bh: number,
  bx0: number,
  by0: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  fillHex: string,
  usedGapPx: number,
  usedFallback?: string
): SmartFillResult | null {
  if (maxX < minX || maxY < minY) return null;
  const clean = fillHex.replace('#', '');
  const fr = parseInt(clean.substring(0, 2) || '00', 16);
  const fg = parseInt(clean.substring(2, 4) || '00', 16);
  const fb = parseInt(clean.substring(4, 6) || '00', 16);

  const outW = maxX - minX + 1;
  const outH = maxY - minY + 1;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;
  const outImg = octx.createImageData(outW, outH);
  const outData = outImg.data;

  for (let y = 0; y < outH; y++) {
    const srcRow = (minY + y) * bw + minX;
    const dstRow = y * outW;
    for (let x = 0; x < outW; x++) {
      if (mask[srcRow + x]) {
        const p = (dstRow + x) * 4;
        outData[p] = fr;
        outData[p + 1] = fg;
        outData[p + 2] = fb;
        outData[p + 3] = 255;
      }
    }
  }
  octx.putImageData(outImg, 0, 0);
  return {
    dataUrl: outCanvas.toDataURL('image/png'),
    x: bx0 + minX,
    y: by0 + minY,
    w: outW,
    h: outH,
    usedGapPx,
    usedFallback
  };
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
  const fullFrameMode = !lassoPoly || lassoPoly.length < 3;

  // Pad generously so Chamfer closing & exterior sea have clean room even at max rescue gap (42px)
  const maxPossibleGap = autoRescueGap ? Math.max(closeGapPx, 42) : closeGapPx;
  const pad = Math.ceil(maxPossibleGap / 2) + Math.max(2, expandPx) + 4;
  let bx0 = 0;
  let by0 = 0;
  let bx1 = width - 1;
  let by1 = height - 1;
  if (!fullFrameMode && lassoPoly) {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (const p of lassoPoly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (maxX - minX < 3 || maxY - minY < 3) {
      return { fill: null, message: 'Desenhe um laço maior em volta da área que deseja preencher.' };
    }
    bx0 = Math.max(0, Math.floor(minX) - pad);
    by0 = Math.max(0, Math.floor(minY) - pad);
    bx1 = Math.min(width - 1, Math.ceil(maxX) + pad);
    by1 = Math.min(height - 1, Math.ceil(maxY) + pad);
  }
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  const localTotal = bw * bh;

  // Rasterize lasso region mask
  const inLasso = new Uint8Array(localTotal);
  let lassoArea = localTotal;
  if (fullFrameMode) {
    inLasso.fill(1);
  } else if (lassoPoly) {
    const lc = document.createElement('canvas');
    lc.width = bw;
    lc.height = bh;
    const lctx = lc.getContext('2d', { willReadFrequently: true });
    if (!lctx) return { fill: null, message: 'Erro ao criar máscara do laço.' };
    lctx.fillStyle = '#fff';
    lctx.beginPath();
    lctx.moveTo(lassoPoly[0].x - bx0, lassoPoly[0].y - by0);
    for (let i = 1; i < lassoPoly.length; i++) {
      lctx.lineTo(lassoPoly[i].x - bx0, lassoPoly[i].y - by0);
    }
    lctx.closePath();
    lctx.fill('evenodd');
    const ld = lctx.getImageData(0, 0, bw, bh).data;
    lassoArea = 0;
    for (let i = 0; i < localTotal; i++) {
      if (ld[i * 4 + 3] > 127) {
        inLasso[i] = 1;
        lassoArea++;
      }
    }
    if (lassoArea < 12) {
      return { fill: null, message: 'Área circulada muito pequena.' };
    }
  }

  const clipMask = buildClipMaskLocal(clipPolys, clipInverted, width, height, bx0, by0, bw, bh);

  // Build candidate reference strategies (supports specific layer ID, 'all', 'active', + smart fallbacks!)
  const strategies = buildSmartStrategies(reference, layers);

  // Finer progressive gap schedule: user's chosen gap first, then smallest clean circular gap rescue!
  const gapSchedule = buildFinerGapSchedule(closeGapPx, autoRescueGap);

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
      const outside = floodOutsideSea(closedBarrier, inLasso, bw, bh, fullFrameMode);

      // Collect strictly interior non-barrier pixels
      let mask = new Uint8Array(localTotal);
      // Closing can add pixels at corners even when the contour still leaks.
      // Require enclosed free space before accepting this gap size.
      let interiorCount = 0;
      let rawEmptyCount = 0;
      let fMinX = bw;
      let fMinY = bh;
      let fMaxX = -1;
      let fMaxY = -1;

      for (let y = 0; y < bh; y++) {
        const row = y * bw;
        for (let x = 0; x < bw; x++) {
          const idx = row + x;
          if (!inLasso[idx] || outside[idx] || rawBarrier[idx] !== 0) continue;
          if (clipMask && !clipMask[idx]) continue;
          mask[idx] = 1;
          rawEmptyCount++;
          if (!closedBarrier[idx]) interiorCount++;
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fMinY) fMinY = y;
          if (y > fMaxY) fMaxY = y;
        }
      }

      // Guard against empty results or runaway rescue filling the entire canvas/lasso
      const maxSaneArea = fullFrameMode ? Math.floor(localTotal * 0.9) : Math.floor(lassoArea * 0.95);
      if (interiorCount < 8 || (gIdx > 0 && rawEmptyCount > maxSaneArea)) {
        continue;
      }

      // Optional solid-base bridging of strictly interior lineart strokes (never touches outside!)
      if (bridgeInternalLines) {
        for (let y = 1; y < bh - 1; y++) {
          const row = y * bw;
          for (let x = 1; x < bw - 1; x++) {
            const idx = row + x;
            if (mask[idx] || !inLasso[idx] || outside[idx]) continue;
            if (clipMask && !clipMask[idx]) continue;
            const touchesOut =
              outside[idx - 1] ||
              outside[idx + 1] ||
              outside[idx - bw] ||
              outside[idx + bw] ||
              outside[idx - bw - 1] ||
              outside[idx - bw + 1] ||
              outside[idx + bw - 1] ||
              outside[idx + bw + 1];
            if (!touchesOut) {
              mask[idx] = 1;
              if (x < fMinX) fMinX = x;
              if (x > fMaxX) fMaxX = x;
              if (y < fMinY) fMinY = y;
              if (y > fMaxY) fMaxY = y;
            }
          }
        }
      }

      // Anti-halo edge expansion (at least 2px) clamped strictly to `!outside` so it tucks cleanly under lineart!
      const effectiveExpand = Math.max(2, expandPx);
      const exMinX = Math.max(0, fMinX - effectiveExpand);
      const exMinY = Math.max(0, fMinY - effectiveExpand);
      const exMaxX = Math.min(bw - 1, fMaxX + effectiveExpand);
      const exMaxY = Math.min(bh - 1, fMaxY + effectiveExpand);

      for (let pass = 0; pass < effectiveExpand; pass++) {
        const nextMask = new Uint8Array(mask);
        const yStart = Math.max(1, exMinY);
        const yEnd = Math.min(bh - 2, exMaxY);
        const xStart = Math.max(1, exMinX);
        const xEnd = Math.min(bw - 2, exMaxX);
        for (let y = yStart; y <= yEnd; y++) {
          const row = y * bw;
          for (let x = xStart; x <= xEnd; x++) {
            const i = row + x;
            if (!mask[i]) continue;
            if (!outside[i - 1] && inLasso[i - 1] && (!clipMask || clipMask[i - 1])) nextMask[i - 1] = 1;
            if (!outside[i + 1] && inLasso[i + 1] && (!clipMask || clipMask[i + 1])) nextMask[i + 1] = 1;
            if (!outside[i - bw] && inLasso[i - bw] && (!clipMask || clipMask[i - bw])) nextMask[i - bw] = 1;
            if (!outside[i + bw] && inLasso[i + bw] && (!clipMask || clipMask[i + bw])) nextMask[i + bw] = 1;
          }
        }
        mask = nextMask;
      }

      const exported = exportCroppedMaskPng(
        mask,
        bw,
        bh,
        bx0,
        by0,
        exMinX,
        exMinY,
        exMaxX,
        exMaxY,
        fillHex,
        tryGap,
        strat.tag
      );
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

  const total = width * height;
  const clipMask = buildClipMaskLocal(clipPolys, clipInverted, width, height, 0, 0, width, height);

  // Sample dense points every 4px along the brush path
  const seeds: Array<[number, number]> = [];
  const pushSeed = (px: number, py: number) => {
    const x = Math.max(0, Math.min(width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(height - 1, Math.round(py)));
    seeds.push([x, y]);
  };
  pushSeed(brushPoints[0].x, brushPoints[0].y);
  for (let i = 1; i < brushPoints.length; i++) {
    const a = brushPoints[i - 1];
    const b = brushPoints[i];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / 4));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      pushSeed(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    }
  }

  // Try reference strategy (specific layer ID, 'all', 'active', + smart fallbacks!)
  const strategies = buildSmartStrategies(reference, layers);

  for (const strat of strategies) {
    const srcData = renderReferencePixels(layers, activeLayerId, strat.ref, frame, width, height, 0, 0, width, height);
    if (!srcData) continue;

    const { rawBarrier, barrierCount } = buildBarrierMask(srcData, width, height, tolerance, strat.darkLines);
    if (barrierCount === 0) continue;

    const closedBarrier = closeGapPx > 0 ? chamferMorphClose(rawBarrier, width, height, closeGapPx) : rawBarrier;
    // Compute exterior background sea from 4 corners so swiping outside the character NEVER floods the background!
    const outside = floodOutsideSea(closedBarrier, null, width, height, true);

    let mask = new Uint8Array(total);
    let filledCount = 0;
    let fMinX = width;
    let fMinY = height;
    let fMaxX = -1;
    let fMaxY = -1;
    const stack: number[] = [];

    for (const [sx, sy] of seeds) {
      const sIdx = sy * width + sx;
      if (mask[sIdx] || outside[sIdx] || closedBarrier[sIdx] !== 0) continue;
      if (clipMask && !clipMask[sIdx]) continue;
      mask[sIdx] = 1;
      stack.push(sx, sy);

      while (stack.length > 0) {
        const y = stack.pop()!;
        const x = stack.pop()!;
        let lx = x;
        while (
          lx > 0 &&
          !mask[y * width + lx - 1] &&
          !outside[y * width + lx - 1] &&
          closedBarrier[y * width + lx - 1] === 0 &&
          (!clipMask || clipMask[y * width + lx - 1])
        ) {
          lx--;
          mask[y * width + lx] = 1;
        }
        let rx = x;
        while (
          rx < width - 1 &&
          !mask[y * width + rx + 1] &&
          !outside[y * width + rx + 1] &&
          closedBarrier[y * width + rx + 1] === 0 &&
          (!clipMask || clipMask[y * width + rx + 1])
        ) {
          rx++;
          mask[y * width + rx] = 1;
        }
        filledCount += rx - lx + 1;
        if (lx < fMinX) fMinX = lx;
        if (rx > fMaxX) fMaxX = rx;
        if (y < fMinY) fMinY = y;
        if (y > fMaxY) fMaxY = y;

        let spanUp = false;
        let spanDn = false;
        for (let cx = lx; cx <= rx; cx++) {
          if (y > 0) {
            const up = (y - 1) * width + cx;
            const ok = !mask[up] && !outside[up] && closedBarrier[up] === 0 && (!clipMask || clipMask[up]);
            if (!spanUp && ok) {
              mask[up] = 1;
              stack.push(cx, y - 1);
              spanUp = true;
            } else if (spanUp && !ok) {
              spanUp = false;
            }
          }
          if (y < height - 1) {
            const dn = (y + 1) * width + cx;
            const ok = !mask[dn] && !outside[dn] && closedBarrier[dn] === 0 && (!clipMask || clipMask[dn]);
            if (!spanDn && ok) {
              mask[dn] = 1;
              stack.push(cx, y + 1);
              spanDn = true;
            } else if (spanDn && !ok) {
              spanDn = false;
            }
          }
        }
      }
    }

    if (filledCount === 0 || fMaxX < fMinX || fMaxY < fMinY) continue;

    // Anti-halo edge expansion clamped strictly to `!outside` (tucks cleanly under anti-aliased lineart with ZERO bleed!)
    const effectiveExpand = Math.max(2, expandPx);
    const exMinX = Math.max(0, fMinX - effectiveExpand);
    const exMinY = Math.max(0, fMinY - effectiveExpand);
    const exMaxX = Math.min(width - 1, fMaxX + effectiveExpand);
    const exMaxY = Math.min(height - 1, fMaxY + effectiveExpand);

    for (let pass = 0; pass < effectiveExpand; pass++) {
      const nextMask = new Uint8Array(mask);
      const yStart = Math.max(1, exMinY);
      const yEnd = Math.min(height - 2, exMaxY);
      const xStart = Math.max(1, exMinX);
      const xEnd = Math.min(width - 2, exMaxX);
      for (let y = yStart; y <= yEnd; y++) {
        const row = y * width;
        for (let x = xStart; x <= xEnd; x++) {
          const i = row + x;
          if (!mask[i]) continue;
          if (!outside[i - 1] && (!clipMask || clipMask[i - 1])) nextMask[i - 1] = 1;
          if (!outside[i + 1] && (!clipMask || clipMask[i + 1])) nextMask[i + 1] = 1;
          if (!outside[i - width] && (!clipMask || clipMask[i - width])) nextMask[i - width] = 1;
          if (!outside[i + width] && (!clipMask || clipMask[i + width])) nextMask[i + width] = 1;
        }
      }
      mask = nextMask;
    }

    const exported = exportCroppedMaskPng(
      mask,
      width,
      height,
      0,
      0,
      exMinX,
      exMinY,
      exMaxX,
      exMaxY,
      fillHex,
      closeGapPx,
      strat.tag
    );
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
  const total = width * height;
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

      // Find nearest clear seed pixel within 8px of click (in case user clicked right on a line edge)
      let seedX = -1;
      let seedY = -1;
      if (closedBarrier[cy0 * width + cx0] === 0) {
        seedX = cx0;
        seedY = cy0;
      } else {
        outer: for (let r = 1; r <= 8; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const nx = cx0 + dx;
              const ny = cy0 + dy;
              if (nx >= 0 && ny >= 0 && nx < width && ny < height && closedBarrier[ny * width + nx] === 0) {
                seedX = nx;
                seedY = ny;
                break outer;
              }
            }
          }
        }
      }
      if (seedX < 0) continue;

      // Flood-fill starting directly from the user's click point!
      const reached = new Uint8Array(total);
      const stack: number[] = [seedX, seedY];
      reached[seedY * width + seedX] = 1;
      let reachedBorder = false;
      let reachedCount = 0;
      let rMinX = width;
      let rMinY = height;
      let rMaxX = -1;
      let rMaxY = -1;

      while (stack.length > 0) {
        const y = stack.pop()!;
        const x = stack.pop()!;
        let lx = x;
        while (lx > 0 && !reached[y * width + lx - 1] && closedBarrier[y * width + lx - 1] === 0) {
          lx--;
          reached[y * width + lx] = 1;
        }
        let rx = x;
        while (rx < width - 1 && !reached[y * width + rx + 1] && closedBarrier[y * width + rx + 1] === 0) {
          rx++;
          reached[y * width + rx] = 1;
        }
        reachedCount += rx - lx + 1;
        if (lx === 0 || rx === width - 1 || y === 0 || y === height - 1) {
          reachedBorder = true;
        }
        if (lx < rMinX) rMinX = lx;
        if (rx > rMaxX) rMaxX = rx;
        if (y < rMinY) rMinY = y;
        if (y > rMaxY) rMaxY = y;

        let spanUp = false;
        let spanDn = false;
        for (let cx = lx; cx <= rx; cx++) {
          if (y > 0) {
            const up = (y - 1) * width + cx;
            const ok = !reached[up] && closedBarrier[up] === 0;
            if (!spanUp && ok) {
              reached[up] = 1;
              stack.push(cx, y - 1);
              spanUp = true;
            } else if (spanUp && !ok) {
              spanUp = false;
            }
          }
          if (y < height - 1) {
            const dn = (y + 1) * width + cx;
            const ok = !reached[dn] && closedBarrier[dn] === 0;
            if (!spanDn && ok) {
              reached[dn] = 1;
              stack.push(cx, y + 1);
              spanDn = true;
            } else if (spanDn && !ok) {
              spanDn = false;
            }
          }
        }
      }

      if (reachedBorder) {
        // User clicked OUTSIDE the drawing -> INVERT `reached` to fill the ENTIRE character silhouette!
        const outside = reached;
        let mask = new Uint8Array(total);
        let rawEmptyCount = 0;
        let fMinX = width;
        let fMinY = height;
        let fMaxX = -1;
        let fMaxY = -1;

        for (let y = 0; y < height; y++) {
          const row = y * width;
          for (let x = 0; x < width; x++) {
            const idx = row + x;
            if (outside[idx] || rawBarrier[idx] !== 0) continue;
            if (clipMask && !clipMask[idx]) continue;
            mask[idx] = 1;
            rawEmptyCount++;
            if (x < fMinX) fMinX = x;
            if (x > fMaxX) fMaxX = x;
            if (y < fMinY) fMinY = y;
            if (y > fMaxY) fMaxY = y;
          }
        }

        // If outside flood leaked into the whole drawing (gap too wide for this tryGap), escalate to next tryGap!
        if (rawEmptyCount < 16 || (gIdx > 0 && rawEmptyCount > Math.floor(total * 0.92))) {
          continue;
        }

        // Solid silhouette: bridge internal lineart strokes that don't touch the outside background
        for (let y = 1; y < height - 1; y++) {
          const row = y * width;
          for (let x = 1; x < width - 1; x++) {
            const idx = row + x;
            if (mask[idx] || outside[idx]) continue;
            if (clipMask && !clipMask[idx]) continue;
            const touchesOut =
              outside[idx - 1] ||
              outside[idx + 1] ||
              outside[idx - width] ||
              outside[idx + width] ||
              outside[idx - width - 1] ||
              outside[idx - width + 1] ||
              outside[idx + width - 1] ||
              outside[idx + width + 1];
            if (!touchesOut) {
              mask[idx] = 1;
              if (x < fMinX) fMinX = x;
              if (x > fMaxX) fMaxX = x;
              if (y < fMinY) fMinY = y;
              if (y > fMaxY) fMaxY = y;
            }
          }
        }

        // Smart 2px anti-halo tuck strictly inside `!outside` (ZERO white halo inside, ZERO bleed outside!)
        const expandPx = 2;
        const exMinX = Math.max(0, fMinX - expandPx);
        const exMinY = Math.max(0, fMinY - expandPx);
        const exMaxX = Math.min(width - 1, fMaxX + expandPx);
        const exMaxY = Math.min(height - 1, fMaxY + expandPx);
        for (let pass = 0; pass < expandPx; pass++) {
          const nextMask = new Uint8Array(mask);
          const yStart = Math.max(1, exMinY);
          const yEnd = Math.min(height - 2, exMaxY);
          const xStart = Math.max(1, exMinX);
          const xEnd = Math.min(width - 2, exMaxX);
          for (let y = yStart; y <= yEnd; y++) {
            const row = y * width;
            for (let x = xStart; x <= xEnd; x++) {
              const i = row + x;
              if (!mask[i]) continue;
              if (!outside[i - 1] && (!clipMask || clipMask[i - 1])) nextMask[i - 1] = 1;
              if (!outside[i + 1] && (!clipMask || clipMask[i + 1])) nextMask[i + 1] = 1;
              if (!outside[i - width] && (!clipMask || clipMask[i - width])) nextMask[i - width] = 1;
              if (!outside[i + width] && (!clipMask || clipMask[i + width])) nextMask[i + width] = 1;
            }
          }
          mask = nextMask;
        }

        const exported = exportCroppedMaskPng(
          mask,
          width,
          height,
          0,
          0,
          exMinX,
          exMinY,
          exMaxX,
          exMaxY,
          fillHex,
          tryGap,
          strat.tag
        );
        if (exported) {
          const note = gIdx > 0 ? ` (lacunas fechadas: ${tryGap}px)` : '';
          return {
            fill: exported,
            message: `Silhueta preenchida${note}!`
          };
        }
      } else {
        // User clicked INSIDE an enclosed region -> fill that enclosed region cleanly!
        if (reachedCount < 4) continue;
        let mask = reached;
        if (clipMask) {
          for (let i = 0; i < total; i++) {
            if (mask[i] && !clipMask[i]) mask[i] = 0;
          }
        }
        const expandPx = 2;
        const exMinX = Math.max(0, rMinX - expandPx);
        const exMinY = Math.max(0, rMinY - expandPx);
        const exMaxX = Math.min(width - 1, rMaxX + expandPx);
        const exMaxY = Math.min(height - 1, rMaxY + expandPx);
        for (let pass = 0; pass < expandPx; pass++) {
          const nextMask = new Uint8Array(mask);
          const yStart = Math.max(1, exMinY);
          const yEnd = Math.min(height - 2, exMaxY);
          const xStart = Math.max(1, exMinX);
          const xEnd = Math.min(width - 2, exMaxX);
          for (let y = yStart; y <= yEnd; y++) {
            const row = y * width;
            for (let x = xStart; x <= xEnd; x++) {
              const i = row + x;
              if (!mask[i]) continue;
              if (!clipMask || clipMask[i - 1]) nextMask[i - 1] = 1;
              if (!clipMask || clipMask[i + 1]) nextMask[i + 1] = 1;
              if (!clipMask || clipMask[i - width]) nextMask[i - width] = 1;
              if (!clipMask || clipMask[i + width]) nextMask[i + width] = 1;
            }
          }
          mask = nextMask;
        }
        const exported = exportCroppedMaskPng(
          mask,
          width,
          height,
          0,
          0,
          exMinX,
          exMinY,
          exMaxX,
          exMaxY,
          fillHex,
          tryGap,
          strat.tag
        );
        if (exported) {
          return {
            fill: exported,
            message: 'Área preenchida!'
          };
        }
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

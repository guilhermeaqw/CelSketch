import type { DrawingLayer, Point } from '../types/harmony';
import { traceSelectionPath } from './selectionUtils';
import { getEffectiveFrameStrokes, getInterpolatedLayerTransform } from './layerResolver';
import { renderStroke } from './canvasRenderer';

export function renderSingleLayerToCtx(
  sctx: CanvasRenderingContext2D,
  layer: DrawingLayer | undefined,
  frame: number,
  width: number,
  height: number
): void {
  sctx.clearRect(0, 0, width, height);
  if (!layer) return;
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

export function buildClipMaskLocal(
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
  // Rasterize only the requested ROI: a small lasso on a huge canvas used
  // to allocate (and fill) a full-canvas clip canvas just to read back the
  // local window. Integer translation keeps rasterization identical.
  const mc = document.createElement('canvas');
  mc.width = bw;
  mc.height = bh;
  const mctx = mc.getContext('2d', { willReadFrequently: true });
  if (!mctx) return null;
  mctx.fillStyle = '#fff';
  traceSelectionPath(mctx, normalized, clipInverted, width, height, bx0, by0);
  mctx.fill('evenodd');
  const md = mctx.getImageData(0, 0, bw, bh).data;
  mc.width = mc.height = 0;
  const clipMask = new Uint8Array(bw * bh);
  for (let i = 0; i < clipMask.length; i++) {
    if (md[i * 4 + 3] > 127) clipMask[i] = 1;
  }
  return clipMask;
}

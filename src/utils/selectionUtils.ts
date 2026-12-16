import { Point } from '../types/harmony';
import { extractAllMaskContours } from './maskContours';

export interface SelectionResult {
  polys: Point[][];
  inverted: boolean;
}

/**
 * Even-odd point-in-polygon test for a single contour.
 */
export function isPointInSinglePoly(pt: Point, polygon: Point[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Even-odd hit test across multiple contours (supports islands + holes + inverted selections!).
 */
export function isPointInSelection(pt: Point, polys: Point[][], inverted = false): boolean {
  let inside = false;
  for (let k = 0; k < polys.length; k++) {
    if (isPointInSinglePoly(pt, polys[k])) {
      inside = !inside;
    }
  }
  return inverted ? !inside : inside;
}

/**
 * Traces all contours of a selection into a single Canvas 2D path (use with 'evenodd' fill/clip).
 */
export function traceSelectionPath(
  ctx: CanvasRenderingContext2D,
  polys: Point[][],
  inverted: boolean,
  canvasWidth: number,
  canvasHeight: number,
  offsetX = 0,
  offsetY = 0
): void {
  ctx.beginPath();
  if (inverted) {
    ctx.rect(-offsetX, -offsetY, canvasWidth, canvasHeight);
  }
  for (let k = 0; k < polys.length; k++) {
    const poly = polys[k];
    if (poly.length < 3) continue;
    ctx.moveTo(poly[0].x - offsetX, poly[0].y - offsetY);
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(poly[i].x - offsetX, poly[i].y - offsetY);
    }
    ctx.closePath();
  }
}

/**
 * Computes tight bounding box of a multi-contour selection.
 */
export function getSelectionBounds(
  polys: Point[][],
  inverted: boolean,
  canvasWidth: number,
  canvasHeight: number
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (polys.length === 0) return null;
  if (inverted) {
    return { minX: 0, minY: 0, maxX: canvasWidth, maxY: canvasHeight };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!isFinite(minX) || !isFinite(minY)) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Combines an existing selection with a new polygon using Boolean Replace, Add (Shift), or Subtract (Alt).
 * Supports multiple separate islands, holes, and inverted selections!
 */
export function combineSelections(
  existingPolys: Point[][],
  existingInverted: boolean,
  newPoly: Point[],
  newInverted: boolean,
  mode: 'replace' | 'add' | 'subtract',
  canvasWidth: number,
  canvasHeight: number
): SelectionResult {
  if (newPoly.length < 3) {
    return { polys: existingPolys, inverted: existingInverted };
  }
  if (mode === 'replace' || existingPolys.length === 0) {
    if (mode === 'subtract' && existingPolys.length === 0) {
      return { polys: [], inverted: false };
    }
    return { polys: [newPoly], inverted: newInverted };
  }

  // Downscale slightly only on huge >2200px canvases to keep boolean ops < 5ms
  const maxDim = Math.max(canvasWidth, canvasHeight);
  const scale = maxDim > 2200 ? 1600 / maxDim : 1;
  const invScale = 1 / scale;
  const mw = Math.max(2, Math.round(canvasWidth * scale));
  const mh = Math.max(2, Math.round(canvasHeight * scale));

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = mw;
  maskCanvas.height = mh;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!mctx) return { polys: [newPoly], inverted: newInverted };

  mctx.clearRect(0, 0, mw, mh);
  mctx.save();
  mctx.scale(scale, scale);

  // 1. Paint existing selection
  mctx.fillStyle = '#ffffff';
  mctx.globalCompositeOperation = 'source-over';
  traceSelectionPath(mctx, existingPolys, existingInverted, canvasWidth, canvasHeight);
  mctx.fill('evenodd');

  // 2. Apply boolean Add (Shift) or Subtract (Alt)
  mctx.globalCompositeOperation = mode === 'add' ? 'source-over' : 'destination-out';
  traceSelectionPath(mctx, [newPoly], newInverted, canvasWidth, canvasHeight);
  mctx.fill('evenodd');
  mctx.restore();

  const imgData = mctx.getImageData(0, 0, mw, mh).data;
  const mask = new Uint8Array(mw * mh);
  let count = 0;
  for (let i = 0; i < mask.length; i++) {
    if (imgData[i * 4 + 3] >= 128) {
      mask[i] = 1;
      count++;
    }
  }

  if (count < 4) {
    return { polys: [], inverted: false };
  }

  const loops = extractAllMaskContours(mask, mw, mh, invScale);
  return { polys: loops, inverted: false };
}

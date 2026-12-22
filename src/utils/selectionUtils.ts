import type { Point, SymmetrySettings, ToolId } from '../types/harmony';
import { symmetryCopies } from './symmetry';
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
 * Starts a context path or appends selection contours to a supplied Path2D (use with 'evenodd' fill/clip).
 */
export function traceSelectionPath(
  ctx: CanvasRenderingContext2D | Path2D,
  polys: Point[][],
  inverted: boolean,
  canvasWidth: number,
  canvasHeight: number,
  offsetX = 0,
  offsetY = 0
): void {
  if ('beginPath' in ctx) ctx.beginPath();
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

interface SelectionGesture {
  activeTool: ToolId;
  symmetryMode: 'none' | 'vertical';
  symmetrySettings: SymmetrySettings;
}

function gestureCopies(points: Point[], width: number, height: number, gesture?: SelectionGesture) {
  if (!gesture || gesture.symmetryMode === 'none' ||
      !['lasso', 'polylasso', 'rectselect', 'ellipseselect', 'magicwand'].includes(gesture.activeTool)) return [];

  // Ctrl+A also closes a polygon, even when a gesture tool is active.
  if (points.length === 4 && points[0].x === 0 && points[0].y === 0 &&
      points[1].x === width && points[1].y === 0 && points[2].x === width &&
      points[2].y === height && points[3].x === 0 && points[3].y === height) return [];

  // A polygon mask rotates every vertex, unlike a two-point shape stroke.
  return symmetryCopies({
    id: 'selection', tool: 'erase_poly', points, artLayer: 'LA',
    swatchId: '', color: '', size: 1, opacity: 1, smoothing: 0
  }, gesture.symmetrySettings, width, height).map(copy => copy.points);
}

// Disjoint islands already form a valid even-odd selection. Keep subpixel vertices.
function separateIslands(polys: Point[][], width: number, height: number) {
  const boxes = polys.map(poly => getSelectionBounds([poly], false, width, height));
  return boxes.every((a, i) => a && a.minX >= 0 && a.minY >= 0 && a.maxX <= width && a.maxY <= height &&
    boxes.every((b, j) => j >= i || (b && (a.maxX < b.minX || b.maxX < a.minX ||
      a.maxY < b.minY || b.maxY < a.minY))));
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
  canvasHeight: number,
  gesture?: SelectionGesture,
  parts?: Point[][]
): SelectionResult {
  if (newPoly.length < 3) {
    return { polys: existingPolys, inverted: existingInverted };
  }
  if (mode === 'subtract' && !existingPolys.length) return { polys: [], inverted: false };
  const copies = gestureCopies(newPoly, canvasWidth, canvasHeight, gesture);
  const keepExisting = mode !== 'replace' && existingPolys.length > 0;
  if (!keepExisting && !copies.length) return { polys: parts ?? [newPoly], inverted: newInverted };

  // Keep holes in the same even-odd path as their parent, one path per mirror.
  const groups = [newPoly, ...copies].map(poly => [poly]);
  for (const part of parts?.slice(1) ?? []) {
    groups[0].push(part);
    gestureCopies(part, canvasWidth, canvasHeight, gesture).forEach((copy, i) => groups[i+1].push(copy));
  }
  const contours = groups.flat();
  if (!keepExisting && (!parts || parts.length === 1) && separateIslands(contours, canvasWidth, canvasHeight)) {
    return { polys: contours, inverted: newInverted };
  }

  // Bound the raster work for overlapping contours on large canvases.
  // A replacement only needs its local bounds. Add/subtract against a
  // non-inverted base also stays inside the union of both bounds (for
  // subtract-exterior the result is even a subset of the base), so a small
  // lasso edit on a huge canvas no longer rasterizes the full frame.
  // An inverted base or an added exterior can reach every canvas edge,
  // so those keep the full-frame raster. Preserve small overlaps at 1:1.
  let bounds = keepExisting ? null : getSelectionBounds(contours, false, canvasWidth, canvasHeight);
  if (keepExisting && !existingInverted && (!newInverted || mode === 'subtract')) {
    const base = getSelectionBounds(existingPolys, false, canvasWidth, canvasHeight);
    const added = getSelectionBounds(contours, false, canvasWidth, canvasHeight);
    bounds = base && added
      ? {
          minX: Math.min(base.minX, added.minX),
          minY: Math.min(base.minY, added.minY),
          maxX: Math.max(base.maxX, added.maxX),
          maxY: Math.max(base.maxY, added.maxY)
        }
      : base || added;
  }
  const left = bounds ? Math.max(0, Math.floor(bounds.minX)) : 0;
  const top = bounds ? Math.max(0, Math.floor(bounds.minY)) : 0;
  const width = bounds ? Math.min(canvasWidth, Math.ceil(bounds.maxX)) - left : canvasWidth;
  const height = bounds ? Math.min(canvasHeight, Math.ceil(bounds.maxY)) - top : canvasHeight;
  if (width <= 0 || height <= 0) return { polys: [], inverted: false };
  const maxDim = Math.max(width, height);
  const scale = maxDim > 2200 ? 1600 / maxDim : 1;
  const invScale = 1 / scale;
  const mw = Math.max(2, Math.round(width * scale));
  const mh = Math.max(2, Math.round(height * scale));

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = mw;
  maskCanvas.height = mh;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!mctx) return { polys: existingPolys, inverted: existingInverted };

  mctx.save();
  mctx.scale(scale, scale);
  mctx.translate(-left, -top);
  if (keepExisting) {
    traceSelectionPath(mctx, existingPolys, existingInverted, canvasWidth, canvasHeight);
    mctx.fill('evenodd');
  }

  // An exterior is the complement of the entire union. Intersect the base
  // with the union for Alt, or add its complement for Shift.
  const exterior = newInverted && copies.length > 0;
  if (exterior && keepExisting) {
    const union = document.createElement('canvas');
    union.width = mw;
    union.height = mh;
    const ctx = union.getContext('2d');
    if (!ctx) return { polys: existingPolys, inverted: existingInverted };
    ctx.scale(scale, scale);
    ctx.translate(-left, -top);
    if (mode === 'add') {
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      ctx.globalCompositeOperation = 'destination-out';
    }
    for (const group of groups) {
      traceSelectionPath(ctx, group, false, canvasWidth, canvasHeight);
      ctx.fill('evenodd');
    }
    mctx.resetTransform();
    if (mode === 'subtract') mctx.globalCompositeOperation = 'destination-in';
    mctx.drawImage(union, 0, 0);
    union.width = 0;
  } else {
    // Separate fills avoid even-odd cancellation between overlapping copies.
    mctx.globalCompositeOperation = mode === 'subtract' ? 'destination-out' : 'source-over';
    for (const group of groups) {
      traceSelectionPath(mctx, group, newInverted && !exterior, canvasWidth, canvasHeight);
      mctx.fill('evenodd');
    }
  }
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

  if (count < (parts ? 1 : 4)) {
    return { polys: [], inverted: false };
  }

  const loops = extractAllMaskContours(mask, mw, mh, invScale, !!parts);
  if (left || top) {
    for (const loop of loops) {
      for (const point of loop) {
        point.x += left;
        point.y += top;
      }
    }
  }
  return { polys: loops, inverted: exterior && !keepExisting && loops.length > 0 };
}

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// Corner containment alone misses thin crossings and islands enclosed by the image.
export function selectionIntersectsImage(selection: SelectionResult, quad: Point[]): boolean {
  const { polys, inverted } = selection;
  if (quad.some(p => isPointInSelection(p, polys, inverted))) return true;
  for (const poly of polys) {
    let a = poly[poly.length - 1];
    for (const b of poly) {
      if (isPointInSinglePoly(b, quad)) return true;
      let c = quad[quad.length - 1];
      for (const d of quad) {
        if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
        c = d;
      }
      a = b;
    }
  }
  return false;
}

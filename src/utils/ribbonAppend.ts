import { clipRibbon, paintLongRibbon } from './longRibbon';
import type { Point, Stroke } from '../types/harmony';
import { canAppendRibbon, eraserFootprint, pointsBounds } from '../tiles/eligibility';
import { restoreDraftRect, tileRect } from '../tiles/draftRestore';
import { liveBrushPreview } from './kuroPreview';
import { makeRibbonRadius } from './paintBrush';
import {
  createRibbonInkField, paintRibbonInkField, resetRibbonInkField,
  type RibbonInkField
} from './pressureInk';
import { fillTwoCircleCapsule, forEachRibbonCapsule } from './variableRibbon';

// Small edits use exact spatial unions. Long interactive strokes keep a raster prefix.
type Session = {
  id: string;
  tool: Stroke['tool'];
  preset: Stroke['preset'];
  size: number;
  opacity: number;
  color: string;
  minRatio: number | undefined;
  smoothing: number;
  mapping: Stroke['pressureMapping'];
  alphaLock: boolean | undefined;
  clip?: Stroke['clipPolys']; inverted?: boolean;
  baseKey: string;
  rawRef: Point[];
  rawCount: number;
  curveCount: number;
  // Restore the previous tip to avoid ghosting.
  tailStart: number;
  tailPoints: Point[];
  sealed: number;
  grid: Map<number, number[]>;
  indexed: number;
};

const GRID_CELL = 64;
const gridKey = (x: number, y: number) =>
  (Math.floor(x / GRID_CELL) + 32768) * 65536 + (Math.floor(y / GRID_CELL) + 32768);

type Surface = {
  cpu:boolean;
  scratch: HTMLCanvasElement;
  patch?: HTMLCanvasElement;
  field: RibbonInkField;
  session?: Session;
  viewportOwner?: object;
};

// One scratch + ink field per stage surface, reused across strokes.
const surfaces = new WeakMap<HTMLCanvasElement, Surface>();
// A full-canvas scratch plus ink field is only worth it up to 4K-ish stages.
const MAX_SURFACE_PIXELS = 4096 * 4096;
const TAIL_SNAPSHOT = 96;

export function invalidateRibbonAppend(canvas: HTMLCanvasElement) {
  const surface = surfaces.get(canvas);
  if (surface) { surface.session = undefined; surface.viewportOwner=undefined; }
}

// Pen-up adoption swaps the live buffer with the committed bitmap. Move the
// ribbon scratch/ink field to the replacement buffer so the adopted canvas
// does not retain a second full-size scratch through the WeakMap, and the
// next stroke reuses the scratch instead of reallocating it.
export function transferRibbonAppend(from: HTMLCanvasElement, to: HTMLCanvasElement) {
  const surface = surfaces.get(from);
  surfaces.delete(from);
  if (surface) {
    surface.session = undefined;
    if (!surfaces.has(to)) surfaces.set(to, surface);
  }
}

function sameSession(session: Session, stroke: Stroke, baseKey: string) {
  return session.id === stroke.id &&
    session.tool === stroke.tool &&
    session.preset === stroke.preset &&
    session.size === stroke.size &&
    session.opacity === stroke.opacity &&
    session.color === stroke.color &&
    session.minRatio === stroke.minSizeRatio &&
    session.smoothing === (stroke.smoothing ?? 35) &&
    session.mapping === stroke.pressureMapping &&
    session.alphaLock === stroke.alphaLock && session.clip === stroke.clipPolys && session.inverted === stroke.clipInverted &&
    session.baseKey === baseKey &&
    session.rawRef === stroke.points &&
    session.rawCount <= stroke.points.length;
}

/**
 * Paint the live draft onto ctx, which must already contain the committed
 * base plus the previous frame of this draft (or anything, on the first
 * frame of a stroke, when the whole surface is restored). Returns false
 * without touching ctx when the stroke is not append-eligible.
 */
export function paintRibbonAppend(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  base: () => HTMLCanvasElement | null | 'opaque',
  baseKey: string,
  changed?: (rect: ReturnType<typeof tileRect> | undefined, reset: boolean) => void
): boolean {
  if (!canAppendRibbon(eraserFootprint(stroke))) return false;
  const canvas = ctx.canvas;
  const { width, height } = canvas;
  if (!width || !height || width * height > MAX_SURFACE_PIXELS) return false;
  if (typeof Path2D === 'undefined') return false;

  const owned=ribbonSurface(canvas,stroke.tool!=='eraser' && !stroke.pressureMapping && stroke.opacity<.99);
  if(!owned)return false;
  const {surface,scratch,sctx}=owned;
  surface.viewportOwner=undefined;
  const session = surface.session;
  const matched = !!session && sameSession(session, stroke, baseKey);
  const smoothing = stroke.smoothing ?? 35;
  const preview = liveBrushPreview(stroke, smoothing, matched ? session!.rawCount : undefined);
  const curve = preview.points;
  if (!curve.length) return false;
  const radius = preview.cacheRadius?.(makeRibbonRadius(stroke, curve)) ??
    makeRibbonRadius(stroke, curve);
  const tipColor = stroke.tool === 'eraser' ? '#000000' : stroke.color;

  // Ink alpha comes from the incremental field; resolve it before touching
  // the scratch so a failure can still fall back to the full redraw.
  let pattern: CanvasPattern | null = null;
  if (stroke.pressureMapping) {
    if (!matched) resetRibbonInkField(surface.field);
    pattern = paintRibbonInkField(surface.field, sctx, curve, stroke.size, tipColor, stroke.pressureMapping);
    if (!pattern) return false;
  }

  // First capsule that may have changed, with a small overlap so the joint
  // with the stable prefix is repainted as one union.
  const stable = Math.min(preview.stable, curve.length);
  const from = matched
    ? Math.max(1, Math.min(stable - 2, session!.curveCount - 32))
    : 1;
  // Changed segment rectangle: new tail plus the old tail it may vacate.
  const bounds = pointsBounds(curve, Math.max(0, from - 1), stroke.size);
  if (matched && session!.tailPoints.length) {
    const oldBounds = pointsBounds(
      session!.tailPoints, Math.max(0, from - 1 - session!.tailStart), stroke.size);
    if (bounds && oldBounds) {
      const right = Math.max(bounds.x + bounds.width, oldBounds.x + oldBounds.width);
      const bottom = Math.max(bounds.y + bounds.height, oldBounds.y + oldBounds.height);
      bounds.x = Math.min(bounds.x, oldBounds.x);
      bounds.y = Math.min(bounds.y, oldBounds.y);
      bounds.width = right - bounds.x;
      bounds.height = bottom - bounds.y;
    }
  }
  const rect = bounds ? tileRect(bounds, width, height) : undefined;

  // Switch from exact local path unions to a retained coverage mask before
  // retracing a dense region would force an ever larger Path2D on each move.
  let sealed = matched ? session!.sealed : 0;
  const long = !!sealed || (matched && from > 256 && curve.length - from < 256);
  const grid = matched ? session!.grid : new Map<number, number[]>();
  let indexed = matched ? session!.indexed : 0;
  if (long) {
    grid.clear();
    const next = paintLongRibbon(surface, ctx, sctx, stroke, curve, radius, from, sealed,
      rect, base, pattern ?? tipColor);
    if (!next) { surface.session = undefined; return false; }
    sealed = next;
  } else {
    const tail = new Path2D();
    if (curve.length === 1) {
      const point = curve[0];
      tail.arc(point.x, point.y, Math.fround(radius(point.pressure ?? 1, 0, 1)), 0, Math.PI * 2);
    } else {
      forEachRibbonCapsule(curve, from, radius, (x0, y0, r0, x1, y1, r1) =>
        fillTwoCircleCapsule(tail, x0, y0, r0, x1, y1, r1, true));
    }
    // Seal stable curve points into the spatial index (amortized O(segment)).
    for (; indexed < stable; indexed++) {
      const point = curve[indexed];
      const add = (x: number, y: number) => {
        const key = gridKey(x, y);
        const cell = grid.get(key);
        if (cell) cell.push(indexed); else grid.set(key, [indexed]);
      };
      add(point.x, point.y);
      if (indexed > 0) {
        const prev = curve[indexed - 1];
        const length = Math.hypot(point.x - prev.x, point.y - prev.y);
        for (let d = GRID_CELL / 2; d < length; d += GRID_CELL / 2) {
          add(prev.x + (point.x - prev.x) * d / length,
            prev.y + (point.y - prev.y) * d / length);
        }
      }
    }

    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalAlpha = 1;
    sctx.globalCompositeOperation = 'source-over';
    sctx.fillStyle = pattern ?? tipColor;
    if (!matched) {
      sctx.clearRect(0, 0, width, height);
      sctx.fill(tail);
    } else if (rect) {
      // Erase the changed rectangle and refill it as one union: the new tail
      // plus every earlier capsule crossing the rectangle. That reproduces
      // the single-path committed fill exactly inside the rectangle, with no
      // antialias seam where segments join or cross.
      const expand = stroke.size + 2;
      const cellX0 = Math.floor((rect.x - expand) / GRID_CELL);
      const cellX1 = Math.floor((rect.x + rect.width + expand) / GRID_CELL);
      const cellY0 = Math.floor((rect.y - expand) / GRID_CELL);
      const cellY1 = Math.floor((rect.y + rect.height + expand) / GRID_CELL);
      const seen = new Set<number>();
      for (let cy = cellY0; cy <= cellY1; cy++) {
        for (let cx = cellX0; cx <= cellX1; cx++) {
          const cell = grid.get((cx + 32768) * 65536 + (cy + 32768));
          if (!cell) continue;
          for (const i of cell) {
            for (const capsule of [i, i + 1]) {
              if (capsule < 1 || capsule >= from || capsule >= curve.length || seen.has(capsule)) continue;
              seen.add(capsule);
              const a = curve[capsule - 1], b = curve[capsule];
              fillTwoCircleCapsule(tail, a.x, a.y,
                Math.fround(radius(a.pressure ?? 1, capsule - 1, curve.length)),
                b.x, b.y, Math.fround(radius(b.pressure ?? 1, capsule, curve.length)), true);
            }
          }
        }
      }
      sctx.save();
      sctx.beginPath();
      sctx.rect(rect.x, rect.y, rect.width, rect.height);
      sctx.clip();
      sctx.clearRect(rect.x, rect.y, rect.width, rect.height);
      sctx.fill(tail);
      sctx.restore();
    }
    if (!matched) {
      restoreDraftRect(ctx, { x:0, y:0, width, height }, base());
    }
    if (rect) {
      if (matched) restoreDraftRect(ctx, rect, base());
      ctx.save();
      clipRibbon(ctx, stroke);
      ctx.globalAlpha = stroke.opacity;
      ctx.globalCompositeOperation = stroke.tool === 'eraser'
        ? 'destination-out'
        : stroke.alphaLock ? 'source-atop' : 'source-over';
      ctx.drawImage(scratch, rect.x, rect.y, rect.width, rect.height,
        rect.x, rect.y, rect.width, rect.height);
      ctx.restore();
    }
  }
  changed?.(rect, !matched);
  const tailStart = Math.max(0, curve.length - TAIL_SNAPSHOT);
  const tailPoints = curve.slice(tailStart);
  surface.session = {
    id: stroke.id,
    tool: stroke.tool,
    preset: stroke.preset,
    size: stroke.size,
    opacity: stroke.opacity,
    color: stroke.color,
    minRatio: stroke.minSizeRatio,
    smoothing,
    mapping: stroke.pressureMapping,
    alphaLock: stroke.alphaLock, clip:stroke.clipPolys, inverted:stroke.clipInverted,
    baseKey,
    rawRef: stroke.points,
    rawCount: stroke.points.length,
    curveCount: curve.length,
    tailStart,
    tailPoints,
    sealed,
    grid,
    indexed
  };
  return true;
}

export function ribbonSurface(canvas:HTMLCanvasElement,cpu=false){
  const {width,height}=canvas;
  if(!width || !height || width*height>MAX_SURFACE_PIXELS)return;
  let surface = surfaces.get(canvas);
  if (!surface || surface.cpu!==cpu) {
    if(surface) surface.scratch.width=0;
    surface = { cpu,scratch: document.createElement('canvas'), field: createRibbonInkField() };
    surfaces.set(canvas, surface);
  }
  const scratch = surface.scratch;
  if (scratch.width !== width || scratch.height !== height) {
    surface.viewportOwner=undefined;
    scratch.width = width;
    scratch.height = height;
    surface.session = undefined;
  }
  const sctx = scratch.getContext('2d',cpu?{willReadFrequently:true}:undefined);
  if (!sctx || sctx.isContextLost?.()) return;

  return {surface,scratch,sctx};
}

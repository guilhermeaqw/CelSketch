import type { Point, Stroke } from '../types/harmony';
import { canAppendRibbon, pointsBounds } from '../tiles/eligibility';
import { restoreDraftRect, tileRect } from '../tiles/draftRestore';
import { liveBrushPreview } from './kuroPreview';
import { makeRibbonRadius } from './paintBrush';
import {
  createRibbonInkField, paintRibbonInkField, resetRibbonInkField,
  type RibbonInkField
} from './pressureInk';
import { fillTwoCircleCapsule, forEachRibbonCapsule } from './variableRibbon';

// Append-only live painter for ribbon brushes (G-Pen, ink, sumi, kuro, round
// eraser). The stroke shape lives on a scratch surface at single opacity, so
// overlapping capsules never darken; each frame only the capsules from the
// stable curve prefix on are erased and repainted on the scratch, and only
// that segment's tile rectangle is restored from the base and recomposited.
// Frame cost is O(new segment), independent of stroke length. Anything the
// scratch cannot reproduce exactly (dab/stamp/smudge presets, selection
// clips, symmetry, viewport transforms) stays on the full redraw path; the
// caller decides those and this module rechecks stroke eligibility.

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
  baseKey: string;
  rawRef: Point[];
  rawCount: number;
  curveCount: number;
  // Snapshot of the previous curve tail, so capsules the moving tip no
  // longer covers can be erased from the scratch instead of ghosting.
  tailStart: number;
  tailPoints: Point[];
  tailRadii: number[];
};

type Surface = {
  scratch: HTMLCanvasElement;
  field: RibbonInkField;
  session?: Session;
};

// One scratch + ink field per stage surface, reused across strokes.
const surfaces = new WeakMap<HTMLCanvasElement, Surface>();
// A full-canvas scratch plus ink field is only worth it up to 4K-ish stages.
const MAX_SURFACE_PIXELS = 4096 * 4096;
const TAIL_SNAPSHOT = 96;

export function invalidateRibbonAppend(canvas: HTMLCanvasElement) {
  const surface = surfaces.get(canvas);
  if (surface) surface.session = undefined;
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
    session.alphaLock === stroke.alphaLock &&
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
  base: () => HTMLCanvasElement | null,
  baseKey: string
): boolean {
  if (!canAppendRibbon(stroke)) return false;
  const canvas = ctx.canvas;
  const { width, height } = canvas;
  if (!width || !height || width * height > MAX_SURFACE_PIXELS) return false;
  if (typeof Path2D === 'undefined') return false;

  let surface = surfaces.get(canvas);
  if (!surface) {
    surface = { scratch: document.createElement('canvas'), field: createRibbonInkField() };
    surfaces.set(canvas, surface);
  }
  const scratch = surface.scratch;
  if (scratch.width !== width || scratch.height !== height) {
    scratch.width = width;
    scratch.height = height;
    surface.session = undefined;
  }
  const sctx = scratch.getContext('2d');
  if (!sctx || sctx.isContextLost?.()) return false;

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
  // Also keep an overlap window before the previous tip, in case the shared
  // preview cache was used by another stroke between frames.
  const from = matched
    ? Math.max(1, Math.min(stable - 2, session!.curveCount - 32))
    : 1;
  const tail = new Path2D();
  if (curve.length === 1) {
    const point = curve[0];
    tail.arc(point.x, point.y, Math.fround(radius(point.pressure ?? 1, 0, 1)), 0, Math.PI * 2);
  } else {
    forEachRibbonCapsule(curve, from, radius, (x0, y0, r0, x1, y1, r1) =>
      fillTwoCircleCapsule(tail, x0, y0, r0, x1, y1, r1, true));
  }

  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalAlpha = 1;
  if (!matched) {
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, width, height);
  } else {
    // Erase the old and new tail unions, then fill the new one once. Earlier
    // parts of the stroke crossing the tail keep their scratch pixels
    // outside the union, and inside it the fill reproduces the same color
    // and ink alpha the full render would produce there.
    sctx.globalCompositeOperation = 'destination-out';
    sctx.fillStyle = '#000';
    sctx.fill(tail);
    if (session!.tailPoints.length > 1) {
      const oldTail = new Path2D();
      const localFrom = Math.max(1, from - session!.tailStart);
      forEachRibbonCapsule(session!.tailPoints, localFrom,
        (_pressure, index) => session!.tailRadii[index],
        (x0, y0, r0, x1, y1, r1) => fillTwoCircleCapsule(oldTail, x0, y0, r0, x1, y1, r1, true));
      sctx.fill(oldTail);
    }
  }
  sctx.globalCompositeOperation = 'source-over';
  sctx.fillStyle = pattern ?? tipColor;
  sctx.fill(tail);

  // Composite only the changed segment: restore its tile rectangle from the
  // base, then draw the scratch rectangle over it at stroke opacity once.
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
  if (!matched) {
    ctx.clearRect(0, 0, width, height);
    const baseCanvas = base();
    if (baseCanvas) ctx.drawImage(baseCanvas, 0, 0);
  }
  if (rect) {
    if (matched) restoreDraftRect(ctx, rect, base());
    ctx.save();
    ctx.globalAlpha = stroke.opacity;
    ctx.globalCompositeOperation = stroke.tool === 'eraser'
      ? 'destination-out'
      : stroke.alphaLock ? 'source-atop' : 'source-over';
    ctx.drawImage(scratch, rect.x, rect.y, rect.width, rect.height,
      rect.x, rect.y, rect.width, rect.height);
    ctx.restore();
  }

  const tailStart = Math.max(0, curve.length - TAIL_SNAPSHOT);
  const tailPoints = curve.slice(tailStart).map(point => ({ ...point }));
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
    alphaLock: stroke.alphaLock,
    baseKey,
    rawRef: stroke.points,
    rawCount: stroke.points.length,
    curveCount: curve.length,
    tailStart,
    tailPoints,
    tailRadii: tailPoints.map((point, index) =>
      Math.fround(radius(point.pressure ?? 1, tailStart + index, curve.length)))
  };
  return true;
}

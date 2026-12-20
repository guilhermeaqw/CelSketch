import type { Point, Stroke } from '../types/harmony';
import { inkPressure } from './pressureInk';
import { traceSelectionPath } from './selectionUtils';
import { getCachedImage } from './layerResolver';
import {
  createStampDabPainter, createStampWalker, stepStampWalker,
  type StampDabVisit, type StampWalker
} from './stampGeometry';

// Append-only live painter for stamp brushes (pressureMapping.stamp).
// Stamp dabs are independent, placed at fixed arc-length intervals from the
// stroke start, and composited in dab order, so the live buffer can keep
// every dab already stamped and only stamp the new segment each frame:
// O(new dabs) instead of re-stamping the whole stroke (previously a clipped
// or full redraw that still iterated every dab, O(n^2) over a long stroke).
// The emitted sequence is exactly the committed visitStamp sequence minus
// the trailing endpoint dab, which follows the cursor; pen-up does not
// adopt this buffer, so the committed replay adds that endpoint exactly as
// before. Anything that would break the prefix property stays on the full
// redraw path: overlays (committed order is all main dabs, then all overlay
// dabs, which appends cannot reproduce where a late main dab crosses an
// early overlay dab), mirrored symmetry copies, unloaded stamp images (the
// one-shot replay skips them until they decode), and strokes so long that
// resampleByDistance would retroactively widen its step.

type Session = {
  id: string;
  tool: Stroke['tool'];
  size: number;
  opacity: number;
  color: string;
  minRatio: number | undefined;
  mapping: Stroke['pressureMapping'];
  alphaLock: boolean | undefined;
  clipPolys: Stroke['clipPolys'];
  clipInverted: boolean | undefined;
  baseKey: string;
  rawRef: Point[];
  rawCount: number;
  head: Point;
  tail: Point;
  walker: StampWalker;
  paintDab: ReturnType<typeof createStampDabPainter>;
};

type Surface = {
  session?: Session;
  // A stroke that proved unappendable (image still decoding, resample cap)
  // must not restart appends on the next frame and churn against the
  // fallback redraw; it stays on the fallback until pen-up.
  poisonId?: string;
};

const surfaces = new WeakMap<HTMLCanvasElement, Surface>();

export function invalidateStampAppend(canvas: HTMLCanvasElement) {
  const surface = surfaces.get(canvas);
  if (surface) surface.session = undefined;
}

export function canAppendStamp(stroke: Stroke): boolean {
  const stamp = stroke.pressureMapping?.stamp;
  if (!stamp?.frames.length || stamp.overlays?.length) return false;
  if (stroke.tool !== 'brush' && stroke.tool !== 'pencil' && stroke.tool !== 'eraser') return false;
  if (stroke.mirroredStampWidth !== undefined || stroke.extraPolys?.length) return false;
  if (!Number.isFinite(stroke.size) || stroke.size <= 0) return false;
  if (!Number.isFinite(stroke.opacity)) return false;
  return !!stroke.points?.length;
}

function samePoint(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y &&
    a.pressure === b.pressure && a.elapsedMs === b.elapsedMs;
}

function sameSession(session: Session, stroke: Stroke, baseKey: string) {
  return session.id === stroke.id &&
    session.tool === stroke.tool &&
    session.size === stroke.size &&
    session.opacity === stroke.opacity &&
    session.color === stroke.color &&
    session.minRatio === stroke.minSizeRatio &&
    session.mapping === stroke.pressureMapping &&
    session.alphaLock === stroke.alphaLock &&
    session.clipPolys === stroke.clipPolys &&
    session.clipInverted === stroke.clipInverted &&
    session.baseKey === baseKey &&
    session.rawRef === stroke.points &&
    session.rawCount <= stroke.points.length &&
    samePoint(session.head, stroke.points[0]) &&
    samePoint(session.tail, stroke.points[session.rawCount - 1]);
}

/**
 * Paint the live draft onto ctx, which must already contain the committed
 * base plus the previous frame of this draft (or anything, on the first
 * frame of a stroke, when the whole surface is restored from base).
 * Returns false without touching ctx when the stroke is not append-eligible
 * or stopped being appendable; the caller then does the full redraw.
 */
export function paintStampAppend(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  base: () => HTMLCanvasElement | null,
  baseKey: string
): boolean {
  if (!canAppendStamp(stroke)) return false;
  const stamp = stroke.pressureMapping!.stamp!;
  const canvas = ctx.canvas;
  const { width, height } = canvas;
  if (!width || !height) return false;

  let surface = surfaces.get(canvas);
  if (!surface) {
    surface = {};
    surfaces.set(canvas, surface);
  }
  if (surface.poisonId === stroke.id) return false;

  // Every frame image must be decoded before the first dab lands: the
  // one-shot replay skips unloaded frames and paints them once decoded,
  // which an append-only buffer cannot retroactively do.
  for (const frame of stamp.frames) {
    const img = getCachedImage(frame);
    if (!img.complete || !img.naturalWidth) {
      surface.poisonId = stroke.id;
      surface.session = undefined;
      return false;
    }
  }

  const session = surface.session;
  const matched = !!session && sameSession(session, stroke, baseKey);
  const walker = matched ? session!.walker : createStampWalker();
  const paintDab = matched ? session!.paintDab : createStampDabPainter(stamp);
  const spacing = Math.max(1, stroke.size * stamp.spacing / 100);

  // Collect this frame's dabs first: a walker refusal (non-finite point,
  // resample cap) must leave ctx untouched for the fallback redraw.
  const dabs: Point[] = [];
  if (!stepStampWalker(walker, stroke.points, spacing, dab => dabs.push(dab))) {
    surface.poisonId = stroke.id;
    surface.session = undefined;
    return false;
  }

  if (!matched) {
    ctx.clearRect(0, 0, width, height);
    const baseCanvas = base();
    if (baseCanvas) ctx.drawImage(baseCanvas, 0, 0);
  }

  const baseOp = stroke.opacity;
  const visit: StampDabVisit = (img, pt, x, y, w, h, angle, weight) => {
    if (!img.complete || !img.naturalWidth) return;
    ctx.globalAlpha = baseOp * weight * inkPressure(stroke, pt.pressure ?? 1, 1, pt);
    if (!angle) {
      ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  };

  ctx.save();
  try {
    if (stroke.clipPolys && stroke.clipPolys.length > 0) {
      traceSelectionPath(ctx, stroke.clipPolys, Boolean(stroke.clipInverted), width, height);
      ctx.clip('evenodd');
    }
    ctx.globalCompositeOperation = stroke.tool === 'eraser'
      ? 'destination-out'
      : stroke.alphaLock ? 'source-atop' : 'source-over';
    for (const dab of dabs) paintDab(stroke, dab, visit);
  } finally {
    ctx.restore();
  }

  surface.poisonId = undefined;
  surface.session = {
    id: stroke.id,
    tool: stroke.tool,
    size: stroke.size,
    opacity: stroke.opacity,
    color: stroke.color,
    minRatio: stroke.minSizeRatio,
    mapping: stroke.pressureMapping,
    alphaLock: stroke.alphaLock,
    clipPolys: stroke.clipPolys,
    clipInverted: stroke.clipInverted,
    baseKey,
    rawRef: stroke.points,
    rawCount: stroke.points.length,
    head: { ...stroke.points[0] },
    tail: { ...stroke.points[stroke.points.length - 1] },
    walker,
    paintDab
  };
  return true;
}

import type { Point, Stroke } from '../types/harmony';
import { smoothingPasses } from '../utils/brushGeometry';
import { liveBrushPreview } from '../utils/kuroPreview';

// Document-space bounds of what one live ribbon frame can change on screen:
// the new curve tail from the preview's stable prefix on, the same span of
// the previous frame's curve (the old tail the moving tip may have vacated),
// and the stabilizer guide, old and new. Everything before the stable
// prefix is pixel-identical to the previous frame, so presenting only this
// rectangle never leaves stale ink, however long the stroke gets. This is
// the same span ribbonAppend repaints on the layer scratch, computed before
// painting so the screen clip can use it; the preview cache hands the same
// stable prefix to ribbonAppend later in the frame.

export type DocRect = { left: number; top: number; right: number; bottom: number };

type Cursor = { x: number; y: number } | null;

// Previous curve tail kept for the old-tail bounds. A frame whose changed
// span reaches further back than this (a huge coalesced batch after jank)
// refuses the clip for one full frame instead of guessing.
const TAIL_SNAPSHOT = 512;

export type SegmentFrame = {
  rawRef: Point[];
  rawCount: number;
  tailPoint?: Point;
  size: number;
  smoothing: number;
  color: string;
  opacity: number;
  minRatio: number | undefined;
  mapping: Stroke['pressureMapping'];
  tool: Stroke['tool'];
  preset: Stroke['preset'];
  tailStart: number;
  tailPoints: { x: number; y: number }[];
  // Running bounds of the whole curve, grown by each segment. A replaced
  // or truncated path must repaint everywhere the old stroke was, which
  // only this remembers without rescanning the stroke.
  bounds: DocRect | null;
};

export function ribbonSegment(
  stroke: Stroke,
  cursor: Cursor,
  prior: SegmentFrame | undefined,
  priorCursor: Cursor
): { rect: DocRect | null; padSize: number; frame: SegmentFrame } {
  const smoothing = stroke.smoothing ?? 35;
  const points = stroke.points;
  // Append-only growth with unchanged ink settings: only the tail can have
  // changed. Anything else bounds the whole stroke for this frame.
  const appended = !!prior && prior.rawRef === points &&
    prior.rawCount <= points.length &&
    (prior.rawCount === 0 || points[prior.rawCount - 1] === prior.tailPoint) &&
    prior.size === stroke.size && prior.smoothing === smoothing &&
    prior.color === stroke.color && prior.opacity === stroke.opacity &&
    prior.minRatio === stroke.minSizeRatio &&
    prior.mapping === stroke.pressureMapping &&
    prior.tool === stroke.tool && prior.preset === stroke.preset;

  const preview = liveBrushPreview(stroke, smoothing,
    appended ? prior!.rawCount : undefined);
  const curve = preview.points;
  // Capsules are emitted from stable - 2, each joining the point before it.
  // Cap the span at the previous frame's tail: if another paint (a snapshot
  // mid-stroke) advanced the shared preview cache past the presented frame,
  // stable is relative to that paint, not to what is on screen, and trusting
  // it would skip ink the screen never received. The overlap covers the
  // smoothing reach into the old tail (two samples, subdivided).
  const priorCurve = appended ? prior!.tailStart + prior!.tailPoints.length : 0;
  const overlap = (smoothingPasses(smoothing) + 2) * 12;
  const from = appended
    ? Math.min(
        Math.max(0, Math.min(preview.stable, curve.length) - 3),
        preview.resumed ? Infinity : Math.max(0, priorCurve - overlap))
    : 0;

  const finite = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y);
  // New raw points were not covered by the first frame's eligibility scan.
  let valid = curve.length > 0;
  for (let i = appended ? prior!.rawCount : 0; valid && i < points.length; i++)
    valid = !!points[i] && finite(points[i].x, points[i].y);

  // Bounds of the curve span this frame (re)paints, before guides.
  let span: DocRect | null = null;
  if (valid) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const include = (x: number, y: number) => {
      if (!finite(x, y)) { valid = false; return; }
      if (x < left) left = x;
      if (y < top) top = y;
      if (x > right) right = x;
      if (y > bottom) bottom = y;
    };
    for (let i = from; i < curve.length; i++) include(curve[i].x, curve[i].y);
    if (valid && left <= right) span = { left, top, right, bottom };
  }
  const union = (a: DocRect | null, b: DocRect | null): DocRect | null =>
    !a ? b : !b ? a : {
      left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
      right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom)
    };
  const bounds = valid
    ? union(appended ? prior!.bounds : null, span)
    : null;

  let rect: DocRect | null = null;
  // Refuse rather than guess when the old tail was not snapshotted, or a
  // replaced path's old extent is unknown.
  if (valid && span && !(appended && from < prior!.tailStart) &&
      (appended || !prior || prior.bounds)) {
    rect = span;
    if (appended) {
      const tail = prior!.tailPoints;
      for (let i = Math.max(0, from - prior!.tailStart); i < tail.length; i++)
        rect = union(rect, {
          left: tail[i].x, top: tail[i].y, right: tail[i].x, bottom: tail[i].y
        });
    } else if (prior) {
      rect = union(rect, prior.bounds);
    }
    for (const guide of [cursor, priorCursor])
      if (guide && finite(guide.x, guide.y))
        rect = union(rect, {
          left: guide.x, top: guide.y, right: guide.x, bottom: guide.y
        });
  }

  const tailStart = Math.max(0, curve.length - TAIL_SNAPSHOT);
  return {
    rect,
    // A shrunken nib still has to erase the old, wider ink.
    padSize: Math.max(stroke.size, prior?.size ?? stroke.size),
    frame: {
      rawRef: points,
      rawCount: points.length,
      tailPoint: points[points.length - 1],
      size: stroke.size,
      smoothing,
      color: stroke.color,
      opacity: stroke.opacity,
      minRatio: stroke.minSizeRatio,
      mapping: stroke.pressureMapping,
      tool: stroke.tool,
      preset: stroke.preset,
      tailStart,
      tailPoints: curve.slice(tailStart).map(point => ({ x: point.x, y: point.y })),
      bounds
    }
  };
}

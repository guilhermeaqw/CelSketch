import { evaluate } from './brushProgram';
import type { Stroke, Point } from '../types/harmony';
import type { Stamp } from './stampLibrary';
import { stampTransform } from './stampTransform';
import {
  interpolateElapsedMs, MAX_RESAMPLED_INTERVALS, MAX_SEGMENT_DABS, resampleByDistance
} from './brushGeometry';
import { sizePressure } from './pressureInk';
import { frameAt } from './stampTiming';
import { getCachedImage } from './layerResolver';

export type StampDabVisit = (
  img: HTMLImageElement, pt: Point, x: number, y: number,
  w: number, h: number, angle: number, weight: number
) => void;

// One stamp layer's per-dab computation (weight program, animation frame,
// diameter, modulation), shared by the one-shot visitStamp replay and the
// append-only live painter so both place identical dabs. The image cache
// refreshes once per frame change, as in the original loop.
export function createStampDabPainter(stamp: Stamp) {
  let img: HTMLImageElement | undefined;
  let previousFrame = -1;
  return (stroke: Stroke, dab: Point, visit: StampDabVisit) => {
    if (!stamp.frames.length || stamp.weight === 0) return;
    const min = stroke.minSizeRatio ?? .05;
    const mirror = stroke.mirroredStampWidth;
    const seed = stroke.pressureMapping?.seed ?? 0;
    const pt = mirror ? { ...dab, x: mirror - dab.x } : dab;
    const ms = pt.elapsedMs ?? 0;

    const p = pt.pressure ?? 1;
    const signal = stamp.weightCode?.length ? evaluate(stamp.weightCode, p, pt.x, pt.y, seed, ms) : 1;
    const weight = Math.min(1, (stamp.weight ?? 1) * signal);
    if (!(weight > 0)) return;
    // A cache hit updates the global LRU. Do it once per frame change.
    const frame = frameAt(stamp, ms);
    if (!img || frame !== previousFrame) {
      img = getCachedImage(stamp.frames[frame]);
      previousFrame = frame;
    }
    const diameter = Math.max(1, stroke.size * (min + (1 - min) * sizePressure(stroke, p, pt)));
    const scale = diameter / Math.max(1, img.naturalWidth, img.naturalHeight);
    const w = img.naturalWidth * scale || diameter, h = img.naturalHeight * scale || diameter;
    if (!stamp.modulation) {
      visit(img, pt, dab.x, pt.y, w, h, 0, weight);
      return;
    }
    const t = stampTransform(stamp, p, pt.x, pt.y, seed, ms, diameter);
    visit(img, pt, dab.x + (mirror ? -t.dx : t.dx), pt.y + t.dy, w * t.sx, h * t.sy, mirror ? -t.angle : t.angle, weight);
  };
}

// Selection and drawing must evaluate identical samples, including the stroke seed.
export function visitStamp(stroke: Stroke, stamp: Stamp, visit: StampDabVisit) {
  // Overlays frequently share spacing. Keep just the last path for this visit,
  // never across edits to the live point array.
  let spacing: number | undefined;
  let samples: ReturnType<typeof resampleByDistance> | undefined;
  draw(stamp);
  for (const layer of stamp.overlays ?? []) draw(layer);

  function draw(stamp: Stamp) {
    if (!stamp.frames.length || stamp.weight === 0) return;
    const step = Math.max(1, stroke.size * stamp.spacing / 100);
    if (!samples || spacing !== step) {
      samples = resampleByDistance(stroke.points, step);
      spacing = step;
    }
    const paintDab = createStampDabPainter(stamp);
    for (const dab of samples) paintDab(stroke, dab, visit);
  }
}

// Append-only twin of resampleByDistance for stamp dabs. Feeding the same
// point array in growing prefixes emits exactly the resampleByDistance
// sequence minus its trailing endpoint dab (which moves with the cursor, so
// the live painter holds it back and the pen-up replay adds it): dab #0 at
// points[0], then one dab per spacing of arc length, with the same carry
// arithmetic, pressure/elapsed interpolation and MAX_SEGMENT_DABS spreading
// of extreme jumps. The smoothed tangent angle and normalized t of
// resampleByDistance are not reproduced because stamp placement never reads
// them (modulation derives its own transform from x/y/pressure/time).
export interface StampWalker {
  started: boolean;
  carry: number;
  lastPtIdx: number;
  totalDist: number;
}

export function createStampWalker(): StampWalker {
  return { started: false, carry: 0, lastPtIdx: 0, totalDist: 0 };
}

/**
 * Emit the dabs for the points appended since the last call. Returns false
 * without emitting when the prefix can no longer match resampleByDistance:
 * a non-finite coordinate (the one-shot resample yields no dabs at all) or a
 * total length past MAX_RESAMPLED_INTERVALS * step, where the one-shot
 * resample retroactively widens the step for the whole stroke. The caller
 * then falls back to the full redraw for this stroke.
 */
export function stepStampWalker(
  walker: StampWalker, points: Point[], spacing: number, emit: (dab: Point) => void
): boolean {
  if (!points.length || walker.lastPtIdx >= points.length) return points.length > 0;
  const step = Math.max(0.65, Number.isFinite(spacing) ? spacing : 0.65);
  // Validate and measure the new segments before emitting anything, so a
  // refusal leaves the surface untouched for the fallback redraw.
  let added = 0;
  for (let i = Math.max(1, walker.lastPtIdx + 1); i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) ||
        !Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
    added += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (!walker.started &&
      (!Number.isFinite(points[0].x) || !Number.isFinite(points[0].y))) return false;
  if (walker.totalDist + added > MAX_RESAMPLED_INTERVALS * step) return false;
  walker.totalDist += added;

  if (!walker.started) {
    walker.started = true;
    emit({ ...points[0] });
  }
  for (let i = Math.max(1, walker.lastPtIdx + 1); i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    walker.lastPtIdx = i;
    if (segLen < 0.0001) continue;
    const limited = segLen / step > MAX_SEGMENT_DABS;
    let d = step - walker.carry;
    const pa = a.pressure ?? 1;
    const pb = b.pressure ?? 1;
    // Spread extreme jumps over the whole segment, including its endpoint.
    for (let n = 1; n <= MAX_SEGMENT_DABS && (limited || d <= segLen); n++) {
      const f = limited ? n / MAX_SEGMENT_DABS : d / segLen;
      const point: Point = {
        x: a.x + dx * f,
        y: a.y + dy * f,
        pressure: pa + (pb - pa) * f
      };
      const time = interpolateElapsedMs(a, b, f);
      if (time !== undefined) point.elapsedMs = time;
      emit(point);
      d += step;
    }
    walker.carry = limited ? 0 : segLen - (d - step);
  }
  return true;
}

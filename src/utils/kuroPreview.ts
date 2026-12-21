import type { Point, Stroke } from '../types/harmony';
import { appendCurveSegments, smoothingPasses, smoothSpaced, subdivideCurve } from './brushGeometry';

type Radius = (pressure: number, index: number, total: number) => number;
type SizeCode = NonNullable<Stroke['pressureMapping']>['sizeCode'];
// Where spacing selection can resume on an append-only stroke: selections up
// to rawIndex are final, so only the tail after it needs rescanning.
type Resume = { rawIndex: number; spacedCount: number; spacing: boolean };
type Preview = {
  samples: Point[];
  smoothing: number;
  controls: Point[];
  points: Point[];
  ends: number[];
  preset: Stroke['preset'];
  code: SizeCode;
  seed?: number;
  size: number;
  minimum?: number;
  pressures: number[];
  radii: number[];
  rawRef: Point[];
  rawCount: number;
  resume?: Resume;
  stable: number;
  appendFrom?: number;
  cacheRadius: (calculate: Radius) => Radius;
};

// One bounded preview, independent of the layer, canvas and committed stroke cache.
// Geometry arrays are reused in place and truncated to the stable prefix, so a
// long stroke costs O(new segment) per frame instead of copying every array.
// Only the procedural radius cache keeps its old bound; past it radii are
// recomputed for the indices actually painted.
const MAX_CACHED_CONTROLS = 8192;
let previous: Preview | undefined;

function same(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y && a.pressure === b.pressure && a.elapsedMs === b.elapsedMs;
}

// Endpoint hook trimming, mirroring brushGeometry.trimEndpointHooks indices.
function trimRange(pts: Point[]): [number, number] {
  let start = 0;
  let end = pts.length;
  if (end - start >= 4) {
    const pLast = pts[end - 1], pPrev = pts[end - 2], pPrev2 = pts[end - 3];
    const d1x = pPrev.x - pPrev2.x, d1y = pPrev.y - pPrev2.y;
    const d2x = pLast.x - pPrev.x, d2y = pLast.y - pPrev.y;
    const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
    if (l2 < 3.5 && l1 > 0.5 && (d1x * d2x + d1y * d2y) / (l1 * Math.max(0.001, l2)) < -0.15) end -= 1;
  }
  if (end - start >= 4) {
    const p0 = pts[start], p1 = pts[start + 1], p2 = pts[start + 2];
    const d1x = p1.x - p0.x, d1y = p1.y - p0.y;
    const d2x = p2.x - p1.x, d2y = p2.y - p1.y;
    const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
    if (l1 < 3.0 && l2 > 0.5 && (d1x * d2x + d1y * d2y) / (Math.max(0.001, l1) * l2) < -0.15) start += 1;
  }
  return [start, end];
}

// Radius reuse is keyed by preset as pressure exponents vary.
// appendFrom is the raw point count of the previous frame when the caller
// guarantees the prefix was only appended to (live drag); it lets spacing
// resume at the tail instead of rescanning the whole stroke.
export function liveBrushPreview(stroke: Stroke, smoothing: number, appendFrom?: number) {
  const preview = kuroPreview(stroke, smoothing, appendFrom);
  return stroke.pressureMapping?.sizeCode
    ? preview : { points: preview.points, cacheRadius: undefined, stable: preview.stable, resumed: preview.resumed };
}

export function kuroPreview(stroke: Stroke, smoothing: number, appendFrom?: number) {
  const pts = stroke.points;
  const old = previous;
  // The stage clip and the ribbon painter ask for the same frame's preview
  // in turn. Hand back the identical stable prefix instead of rescanning:
  // recomputing against the just-built cache would report nearly the whole
  // curve as stable and the painter would skip capsules it never painted.
  // Only a caller whose append point is at or after the one this preview
  // was built from may reuse it; an earlier append point repaints more.
  if (old && appendFrom !== undefined && old.appendFrom !== undefined &&
      appendFrom >= old.appendFrom && appendFrom < old.rawCount &&
      old.rawRef === pts && old.rawCount === pts.length &&
      old.smoothing === smoothing && old.preset === stroke.preset &&
      old.size === stroke.size && old.minimum === stroke.minSizeRatio &&
      old.code === stroke.pressureMapping?.sizeCode &&
      old.seed === stroke.pressureMapping?.seed)
    return { points: old.points, cacheRadius: old.cacheRadius, stable: old.stable, resumed: true };
  previous = undefined;
  const [start, end] = trimRange(pts);
  const spacing = smoothing > 0 && end - start >= 3;
  const samples = old ? old.samples : [];
  const oldSampleCount = samples.length;
  const oldControlCount = old ? old.controls.length : 0;
  let shared = 0;
  let resume: Resume | undefined;

  const canResume = old && appendFrom !== undefined && appendFrom >= 8 &&
    old.rawRef === pts && old.rawCount === appendFrom && pts.length >= appendFrom &&
    old.smoothing === smoothing && old.resume && old.resume.spacing === spacing &&
    old.resume.spacedCount <= oldSampleCount;
  if (canResume) {
    // The tablet can edit the tip in place, but the caller guarantees the
    // prefix before appendFrom is untouched; selections up to the resume
    // point are final, everything after it is rebuilt below.
    samples.length = old.resume!.spacedCount;
    shared = samples.length;
    resume = old.resume;
    let acc = 0;
    for (let i = old.resume!.rawIndex + 1; i < end; i++) {
      if (!spacing) {
        samples.push({ ...pts[i] });
        continue;
      }
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (d < 0.001) continue;
      acc += d;
      if (acc >= 2.6 || i === end - 1) {
        samples.push({ ...pts[i] });
        if (acc >= 2.6 && i < end - 1) resume = { rawIndex: i, spacedCount: samples.length, spacing };
        acc = 0;
      }
    }
  } else {
    // Full spacing scan (brushGeometry.spaceControls semantics), writing into
    // the reused samples array and noting the first changed selection.
    let count = 0;
    let diverged = !old || old.smoothing !== smoothing;
    const select = (rawIndex: number, bySpacing: boolean) => {
      const point = pts[rawIndex];
      if (!diverged && !(count < oldSampleCount && same(point, samples[count]))) {
        diverged = true;
        shared = count;
      }
      if (!(count < samples.length && same(point, samples[count]))) samples[count] = { ...point };
      count++;
      if (spacing && bySpacing && rawIndex < end - 1)
        resume = { rawIndex, spacedCount: count, spacing };
    };
    if (spacing) {
      select(start, false);
      let acc = 0;
      for (let i = start + 1; i < end; i++) {
        const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        if (d < 0.001) continue;
        acc += d;
        if (acc >= 2.6 || i === end - 1) {
          select(i, acc >= 2.6);
          acc = 0;
        }
      }
      if (!resume) resume = { rawIndex: start, spacedCount: 1, spacing };
    } else {
      for (let i = start; i < end; i++) select(i, false);
    }
    samples.length = count;
    if (!diverged) shared = Math.min(count, oldSampleCount);
  }
  if (!spacing && end > start) {
    const rawIndex = Math.max(start, end - 2);
    resume = { rawIndex, spacedCount: rawIndex - start + 1, spacing };
  }

  if (samples.length < 3) {
    const controls = smoothSpaced(samples, smoothing);
    return { points: subdivideCurve(controls), cacheRadius: (calculate: Radius) => calculate, stable: 0, resumed: false };
  }

  // Recompute affected outputs with enough left neighbours for every pass.
  const reach = smoothingPasses(smoothing);
  const stable = Math.max(0, shared - reach);
  // Keep at least three inputs so smoothSpaced normalizes endpoint pressure.
  const from = Math.max(0, Math.min(stable - reach, samples.length - 3));
  let controls: Point[];
  let common = stable;
  if (smoothing <= 0) {
    controls = samples;
    common = shared;
  } else if (old && stable > 0 && old.controls !== old.samples) {
    const tail = smoothSpaced(samples.slice(from), smoothing);
    while (common < Math.min(oldControlCount, samples.length) &&
      same(tail[common - from], old.controls[common])) common++;
    controls = old.controls;
    controls.length = stable;
    for (let i = stable - from; i < tail.length; i++) controls.push(tail[i]);
  } else {
    controls = smoothSpaced(samples, smoothing);
    // When the previous controls aliased the samples array it has already
    // been overwritten, so no prefix comparison is trustworthy.
    if (old && old.controls !== old.samples) {
      common = 0;
      while (common < Math.min(oldControlCount, controls.length) &&
        same(controls[common], old.controls[common])) common++;
    } else common = 0;
  }

  // Smoothing can move earlier samples. Compare the actual controls, even on
  // equal-length edits. The last segment ends at the tip instead of a midpoint,
  // so it must be rebuilt on either extension or truncation.
  const startSegment = old
    ? Math.max(1, Math.min(common - 1, oldControlCount - 2, controls.length - 2))
    : 1;
  const prefix = old && startSegment > 1 ? old.ends[startSegment - 1] : 0;
  const points = old ? old.points : [];
  points.length = prefix;
  if (!prefix) points.push({ ...controls[0] });
  const ends = old ? old.ends : [];
  ends.length = startSegment;
  appendCurveSegments(controls, points, startSegment, ends);

  const code = stroke.pressureMapping?.sizeCode;
  const seed = stroke.pressureMapping?.seed;
  const size = stroke.size;
  const minimum = stroke.minSizeRatio;
  const reusable = prefix && code && old && old.preset === stroke.preset && old.code === code && old.seed === seed &&
    old.size === size && old.minimum === minimum && samples.length <= MAX_CACHED_CONTROLS;
  const radii = reusable ? old.radii : [];
  const pressures = reusable ? old.pressures : [];
  if (reusable) {
    radii.length = Math.min(prefix, radii.length);
    pressures.length = Math.min(prefix, pressures.length);
  }
  function cacheRadius(calculate: Radius): Radius {
    if (!code || samples.length > MAX_CACHED_CONTROLS) return calculate;
    // Ribbon deduplication can change the pressure at a given curve index.
    // Kuro's immutable size program depends on position, time and pressure.
    return (pressure, index, total) => {
      if (pressures[index] === pressure) return radii[index];
      const radius = calculate(pressure, index, total);
      radii[index] = radius;
      pressures[index] = pressure;
      return radius;
    };
  }
  previous = {
    samples, smoothing, controls,
    points, ends, preset: stroke.preset, code, seed, size, minimum, pressures, radii,
    rawRef: pts, rawCount: pts.length, resume,
    stable: prefix, appendFrom, cacheRadius
  };
  // Points before `stable` are identical to the previous preview, so an
  // append-only painter only has to repaint capsules from there on.
  // `resumed` says stable is relative to the caller's appendFrom frame;
  // without it, stable is only relative to whatever preview ran last,
  // which may be a paint the screen never presented.
  return { points, cacheRadius, stable: prefix, resumed: !!canResume };
}

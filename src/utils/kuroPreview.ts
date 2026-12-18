import type { Point, Stroke } from '../types/harmony';
import { appendCurveSegments, spaceControls, smoothingPasses, smoothSpaced, subdivideCurve } from './brushGeometry';

type Radius = (pressure: number, index: number, total: number) => number;
type SizeCode = NonNullable<Stroke['pressureMapping']>['sizeCode'];
type Preview = {
  samples: Point[];
  smoothing: number;
  controls: Point[];
  points: Point[];
  ends: number[];
  code: SizeCode;
  seed?: number;
  size: number;
  minimum?: number;
  pressures: number[];
  radii: number[];
};

// One bounded preview, independent of the layer, canvas and committed stroke cache.
// Subdivision emits at most twelve points per control.
const MAX_CONTROLS = 8192;
let previous: Preview | undefined;

function same(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y && a.pressure === b.pressure && a.elapsedMs === b.elapsedMs;
}

// All live brushes share geometry. Only Kuro can reuse its radius function:
// other presets can use different pressure exponents with the same size code.
export function liveBrushPreview(stroke: Stroke, smoothing: number) {
  const preview = kuroPreview(stroke, smoothing);
  return stroke.preset === 'node_kuro' && stroke.pressureMapping
    ? preview : { points: preview.points, cacheRadius: undefined };
}

export function kuroPreview(stroke: Stroke, smoothing: number) {
  const spaced = spaceControls(stroke.points, smoothing);
  const old = previous;
  previous = undefined;
  if (spaced.length < 3 || spaced.length > MAX_CONTROLS) {
    const controls = smoothSpaced(spaced, smoothing);
    return { points: subdivideCurve(controls), cacheRadius: (calculate: Radius) => calculate };
  }

  let shared = 0;
  if (old && old.smoothing === smoothing) {
    const limit = Math.min(spaced.length, old.samples.length);
    while (shared < limit && same(spaced[shared], old.samples[shared])) shared++;
  }
  // The tablet can edit input objects in place between frames.
  const samples = old && shared ? old.samples.slice(0, shared) : [];
  for (let i = shared; i < spaced.length; i++) samples.push({ ...spaced[i] });
  // Recompute affected outputs with enough left neighbours for every pass.
  const reach = smoothingPasses(smoothing);
  const stable = Math.max(0, shared - reach);
  // Keep at least three inputs so smoothSpaced normalizes endpoint pressure.
  const from = Math.max(0, Math.min(stable - reach, samples.length - 3));
  const controls = smoothing <= 0 ? samples : old && stable
    ? old.controls.slice(0, stable).concat(smoothSpaced(samples.slice(from), smoothing).slice(stable - from))
    : smoothSpaced(samples, smoothing);

  // Smoothing can move earlier samples. Compare the actual controls, even on
  // equal-length edits. The last segment ends at the tip instead of a midpoint,
  // so it must be rebuilt on either extension or truncation.
  let common = stable;
  if (old) {
    const limit = Math.min(controls.length, old.controls.length);
    while (common < limit && same(controls[common], old.controls[common])) common++;
  }
  const start = old
    ? Math.max(1, Math.min(common - 1, old.controls.length - 2, controls.length - 2))
    : 1;
  const prefix = old && start > 1 ? old.ends[start - 1] : 0;
  const points = old && prefix ? old.points.slice(0, prefix) : [{ ...controls[0] }];
  const ends = old && prefix ? old.ends.slice(0, start) : [];
  appendCurveSegments(controls, points, start, ends);

  const code = stroke.pressureMapping?.sizeCode;
  const seed = stroke.pressureMapping?.seed;
  const size = stroke.size;
  const minimum = stroke.minSizeRatio;
  const reusable = prefix && code && old && old.code === code && old.seed === seed &&
    old.size === size && old.minimum === minimum;
  const radii = reusable ? old.radii : [];
  const pressures = reusable ? old.pressures : [];
  if (reusable) {
    radii.length = Math.min(prefix, radii.length);
    pressures.length = Math.min(prefix, pressures.length);
  }
  previous = {
    samples, smoothing, controls,
    points, ends, code, seed, size, minimum, pressures, radii
  };

  function cacheRadius(calculate: Radius): Radius {
    if (!code) return calculate;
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
  return { points, cacheRadius };
}

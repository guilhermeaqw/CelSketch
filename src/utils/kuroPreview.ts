import type { Point, Stroke } from '../types/harmony';
import { appendCurveSegments, smoothPoints, subdivideCurve } from './brushGeometry';

type Radius = (pressure: number, index: number, total: number) => number;
type SizeCode = NonNullable<Stroke['pressureMapping']>['sizeCode'];
type Preview = {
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
let previous: Preview | undefined;

function same(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y && a.pressure === b.pressure && a.elapsedMs === b.elapsedMs;
}

export function kuroPreview(stroke: Stroke, smoothing: number) {
  const controls = smoothPoints(stroke.points, smoothing);
  const old = previous;
  previous = undefined;
  if (controls.length < 3 || controls.length > 2048) {
    return { points: subdivideCurve(controls), cacheRadius: (calculate: Radius) => calculate };
  }

  // Smoothing can move earlier samples. Compare the actual controls, even on
  // equal-length edits. The last segment ends at the tip instead of a midpoint,
  // so it must be rebuilt on either extension or truncation.
  let common = 0;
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
  if(prefix){points.length=prefix;ends.length=start;}
  appendCurveSegments(controls, points, start, ends);

  // Zero smoothing can return the mutable input itself. Snapshot its values.
  const code = stroke.pressureMapping?.sizeCode;
  const seed = stroke.pressureMapping?.seed;
  const size = stroke.size;
  const minimum = stroke.minSizeRatio;
  const reusable = prefix && code && old && old.code === code && old.seed === seed &&
    old.size === size && old.minimum === minimum;
  const radii = reusable ? old.radii : [];
  const pressures = reusable ? old.pressures : [];
  if(reusable){radii.length=prefix;pressures.length=prefix;}
  previous = {
    controls: smoothing > 0 ? controls : controls.map(p => ({ ...p })),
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

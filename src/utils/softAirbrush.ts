import type { Point, Stroke } from '../types/harmony';
import { hexToRgbTuple } from './brushColor';
import { BrushTipCache } from './brushTipCache';
import { type LiveDabState, stepDabsIncremental } from './dabSpacing';
import { inkPressure, sizePressure } from './pressureInk';

const tips = new BrushTipCache(8);
const radius = 96;
const side = radius * 2 + 1;

// (1 - r²)³ has zero slope at the centre and fades to zero with two
// continuous derivatives at the rim. Compute the mask once per colour.
function softTip(color: string) {
  const cached = tips.get(color);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(side, side);
  const [red, green, blue] = hexToRgbTuple(color);
  let i = 0;
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const k = Math.max(0, 1 - (x * x + y * y) / (radius * radius));
      image.data[i++] = red;
      image.data[i++] = green;
      image.data[i++] = blue;
      image.data[i++] = 255 * k * k * k;
    }
  }
  ctx.putImageData(image, 0, 0);
  tips.set(color, canvas);
  return canvas;
}

type Slice = () => boolean;
export const deferredAirbrush = new WeakMap<CanvasRenderingContext2D, Slice[]>();

// Read the native DOMMatrix getters once per batch, including under zoom.
function projection({ a, b, c, d, e, f }: DOMMatrix) {
  return {
    a, b, c, d, e, f,
    extentX: Math.abs(a) + Math.abs(c),
    extentY: Math.abs(b) + Math.abs(d)
  };
}

export function paintSoftAirbrush(
  ctx: CanvasRenderingContext2D, stroke: Stroke, points: Point[], state: LiveDabState,
  color: string, opacity: number, spacing: number, finalize: boolean, end = points.length
) {
  const queue = deferredAirbrush.get(ctx);
  if (queue && finalize && points.length > 0) {
    const matrix = ctx.getTransform();
    const mode = ctx.globalCompositeOperation;
    let cursor = 0;
    queue.push(() => {
      cursor = Math.min(points.length, cursor + 12);
      ctx.save();
      try {
        ctx.setTransform(matrix);
        ctx.globalCompositeOperation = mode;
        ctx.globalAlpha = opacity;
        paintSoftAirbrush(ctx, stroke, points, state, color, opacity, spacing, cursor===points.length, cursor);
      } finally { ctx.restore(); }
      return cursor===points.length;
    });
    return;
  }
  let tip: HTMLCanvasElement | undefined;
  // Filters and shadows can extend the footprint. Some composite modes
  // also affect destination pixels outside the source rectangle.
  const transform = ctx.canvas && (!ctx.filter || ctx.filter === 'none') &&
    !ctx.shadowBlur && !ctx.shadowOffsetX && !ctx.shadowOffsetY &&
    (ctx.globalCompositeOperation === 'source-over' ||
     ctx.globalCompositeOperation === 'destination-out')
    ? ctx.getTransform?.() : undefined;
  const m = transform && projection(transform);
  const right = m && ctx.canvas.width + 1;
  const bottom = m && ctx.canvas.height + 1;
  const min = stroke.minSizeRatio ?? .25;
  const size = Math.max(2, stroke.size);
  const mapping = stroke.pressureMapping;
  const fixedWidth = min === 1 && !mapping?.sizeCode;
  // Node programs can vary with position or time even at steady pressure.
  const dynamicInk = mapping?.inkCode && !mapping.originalInk;
  let lastPressure = -1;
  let r = fixedWidth ? Math.max(1.2, size * (.28 + .42)) : 0;
  let flow = 0;
  let lastDose = NaN;
  let lastAlpha = -1;
  ctx.imageSmoothingEnabled = true;
  stepDabsIncremental(points, spacing, state, pt => {
    const p = Math.max(0, Math.min(1, pt.pressure));
    const changed = p !== lastPressure;
    if (!fixedWidth && (changed || mapping?.sizeCode)) {
      const width = min + (1 - min) * sizePressure(stroke, p, pt);
      // Keep enough overlap even at very low pressure.
      r = Math.max(1.2, size * (.28 + .42 * width));
    }
    if (changed || dynamicInk) flow = opacity * inkPressure(stroke, p, p, pt);
    lastPressure = p;
    if (!(flow > 0)) return;
    // Integrate optical density over arc length. A tap gets one standard
    // dose even in eco mode. A partial final step gets only its share.
    const distance = pt.distance ?? Math.max(.65, size * .12);
    // Compare the exact exponent so procedural changes and short steps count.
    const dose = -.58 * flow * Math.min(.65, distance / r);
    if (dose !== lastDose) {
      lastDose = dose;
      const alpha = -Math.expm1(dose);
      if (alpha !== lastAlpha) {
        ctx.globalAlpha = alpha;
        lastAlpha = alpha;
      }
    }
    // Advance spacing and alpha even for skipped marks. Project the full
    // square onto both device axes, allowing one pixel for edge coverage.
    if (m && right && bottom) {
      const x = m.a * pt.x + m.c * pt.y + m.e;
      const y = m.b * pt.x + m.d * pt.y + m.f;
      const dx = r * m.extentX;
      const dy = r * m.extentY;
      if (x + dx < -1 || x - dx > right || y + dy < -1 || y - dy > bottom) return;
    }
    tip ??= softTip(color);
    ctx.drawImage(tip, pt.x - r, pt.y - r, 2 * r, 2 * r);
  }, finalize, false, end);
}

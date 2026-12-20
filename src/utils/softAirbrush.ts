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

export function paintSoftAirbrush(
  ctx: CanvasRenderingContext2D, stroke: Stroke, points: Point[], state: LiveDabState,
  color: string, opacity: number, spacing: number, finalize: boolean
) {
  const tip = softTip(color);
  const min = stroke.minSizeRatio ?? .25;
  const size = Math.max(2, stroke.size);
  let lastAlpha = -1;
  ctx.imageSmoothingEnabled = true;
  stepDabsIncremental(points, spacing, state, pt => {
    const p = Math.max(0, Math.min(1, pt.pressure));
    const width = min + (1 - min) * sizePressure(stroke, p, pt);
    // Keep enough overlap even at very low pressure.
    const r = Math.max(1.2, size * (.28 + .42 * width));
    const flow = opacity * inkPressure(stroke, p, p, pt);
    if (!(flow > 0)) return;
    // Integrate optical density over arc length. A tap gets one standard
    // dose even in eco mode. A partial final step gets only its share.
    const distance = pt.distance ?? Math.max(.65, size * .12);
    const alpha = -Math.expm1(-.58 * flow * Math.min(.65, distance / r));
    if (alpha !== lastAlpha) {
      ctx.globalAlpha = alpha;
      lastAlpha = alpha;
    }
    ctx.drawImage(tip, pt.x - r, pt.y - r, 2 * r, 2 * r);
  }, finalize);
}

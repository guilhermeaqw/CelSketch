import type { Point, Stroke } from '../types/harmony';
import { createQuadProjection, quadCoefficients } from '../components/canvas/perspectiveTransform';

type Quad = NonNullable<Stroke['imageQuad']>;
let scratch: CanvasRenderingContext2D | null = null;

// Rasterize into a transparent layer first. Apply opacity, selection and
// alpha lock once, when compositing the completed image onto the artwork.
export function paintPerspectiveImage(
  target: CanvasRenderingContext2D, source: CanvasImageSource, sw: number, sh: number, quad: Quad
) {
  if (!Number.isSafeInteger(sw) || !Number.isSafeInteger(sh) || sw <= 0 || sh <= 0) return;
  const matrix = target.getTransform();
  const corners = [quad.tl, quad.tr, quad.br, quad.bl].map(p => matrix.transformPoint(p));
  if (corners.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return;
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
  const x = Math.max(0, Math.floor(Math.min(...xs))), y = Math.max(0, Math.floor(Math.min(...ys)));
  const width = Math.min(target.canvas.width, Math.ceil(Math.max(...xs))) - x;
  const height = Math.min(target.canvas.height, Math.ceil(Math.max(...ys))) - y;
  if (!(width > 0 && height > 0)) return;
  scratch ??= document.createElement('canvas').getContext('2d');
  if (!scratch) return;
  const ctx = scratch;
  const canvas = ctx.canvas;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = target.imageSmoothingEnabled;
  ctx.imageSmoothingQuality = target.imageSmoothingQuality;
  const [tl, tr, br, bl] = corners.map(p => ({ x: p.x - x, y: p.y - y }));
  const error = Math.hypot(tl.x + br.x - tr.x - bl.x, tl.y + br.y - tr.y - bl.y);
  const local = { tl, tr, br, bl };
  if (!inverseWarp(ctx, source, sw, sh, local)) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(bl.x, bl.y);
    ctx.closePath();
    ctx.clip();
    drawMesh(ctx, source, sw, sh, local, error);
    ctx.restore();
  }
  target.save();
  target.resetTransform();
  target.drawImage(canvas, x, y);
  target.restore();
}

// Only the last immutable image is retained while the user drags the corners.
// Filtered and tinted canvases may change in place and must always be reread.
let lastSource: { image: HTMLImageElement; pixels: ImageData } | undefined;
function readSource(source: CanvasImageSource, sw: number, sh: number) {
  if (lastSource?.image === source && lastSource.pixels.width === sw && lastSource.pixels.height === sh) return lastSource.pixels;
  const buffer = document.createElement('canvas');
  buffer.width = sw;
  buffer.height = sh;
  const ctx = buffer.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  try {
    ctx.drawImage(source, 0, 0, sw, sh);
    const pixels = ctx.getImageData(0, 0, sw, sh);
    if (source instanceof HTMLImageElement) lastSource = { image: source, pixels };
    return pixels;
  } catch {
    // Canvas can draw a cross-origin image even when readback is unavailable.
    return;
  } finally {
    buffer.width = buffer.height = 0;
  }
}

function inverseWarp(ctx: CanvasRenderingContext2D, source: CanvasImageSource,
  sw: number, sh: number, quad: Quad) {
  const { valid, g, h } = quadCoefficients(quad);
  const { tl, tr, bl } = quad;
  const ax = tr.x - tl.x, ay = tr.y - tl.y, bx = bl.x - tl.x, by = bl.y - tl.y;
  const det = ax * by - ay * bx;
  if (!valid || Math.abs(det) < 1e-8 || sw * sh > 16777216) return false;
  const input = readSource(source, sw, sh);
  if (!input) return false;
  const src = input.data;
  const { width, height } = ctx.canvas;
  // Invert the two projected basis vectors, then undo the perspective divide.
  const ux = by / (det * (1 + g)), uy = -bx / (det * (1 + g));
  const vx = -ay / (det * (1 + h)), vy = ax / (det * (1 + h));
  const band = ctx.createImageData(width, Math.min(height, 256));
  const dst = band.data;
  const smooth = ctx.imageSmoothingEnabled;
  for (let y0 = 0; y0 < height; y0 += band.height) {
    dst.fill(0);
    let i = 0;
    for (let y = y0; y < Math.min(height, y0 + band.height); y++) {
      const dy = y + 0.5 - tl.y;
      let a = (0.5 - tl.x) * ux + dy * uy, b = (0.5 - tl.x) * vx + dy * vy;
      for (let x = 0; x < width; x++, a += ux, b += vx, i += 4) {
        const w = 1 - g * a - h * b;
        if (a < 0 || b < 0 || a >= w || b >= w) continue;
        const u = a * sw / w, v = b * sh / w;
        if (!smooth) {
          const j = 4 * (Math.floor(v) * sw + Math.floor(u));
          dst[i] = src[j]; dst[i+1] = src[j+1]; dst[i+2] = src[j+2]; dst[i+3] = src[j+3];
          continue;
        }
        // Bilinear filtering in premultiplied alpha prevents dark transparent edges.
        const sx = Math.max(0, u - 0.5), sy = Math.max(0, v - 0.5);
        const left = Math.floor(sx), top = Math.floor(sy);
        const fx = sx - left, fy = sy - top;
        const p = (top * sw + left) * 4;
        const q = left + 1 < sw ? p + 4 : p;
        const r = top + 1 < sh ? p + 4 * sw : p;
        const t = r + q - p;
        const ap = (1-fx)*(1-fy)*src[p+3], aq = fx*(1-fy)*src[q+3];
        const ar = (1-fx)*fy*src[r+3], at = fx*fy*src[t+3];
        const alpha = ap + aq + ar + at;
        if (!alpha) continue;
        dst[i+3] = alpha;
        for (let k = 0; k < 3; k++) {
          dst[i+k] = (ap*src[p+k] + aq*src[q+k] + ar*src[r+k] + at*src[t+k]) / alpha;
        }
      }
    }
    ctx.putImageData(band, 0, y0);
  }
  return true;
}

function drawMesh(ctx: CanvasRenderingContext2D, drawSource: CanvasImageSource,
  sw: number, sh: number, quad: Quad, affineErr: number) {
  // Project mesh vertices with the same homography as vector strokes.
  // More subdivisions for stronger distortion, capped during live drags.
  const project = createQuadProjection(quad);
  const N = Math.min(16, Math.max(4, 2 * Math.ceil(Math.sqrt(affineErr / 8))));
  const drawTri = (
    u0: number, v0: number, u1: number, v1: number, u2: number, v2: number,
    p0: Point, p1: Point, p2: Point
  ) => {
    const x0 = u0 * sw, y0 = v0 * sh;
    const x1 = u1 * sw, y1 = v1 * sh;
    const x2 = u2 * sw, y2 = v2 * sh;
    const denom = x0 * (y1 - y2) - y0 * (x1 - x2) + (x1 * y2 - x2 * y1);
    if (Math.abs(denom) < 1e-4) return;
    const a = (p0.x * (y1 - y2) - y0 * (p1.x - p2.x) + (p1.x * y2 - p2.x * y1)) / denom;
    const b = (p0.y * (y1 - y2) - y0 * (p1.y - p2.y) + (p1.y * y2 - p2.y * y1)) / denom;
    const c = (x0 * (p1.x - p2.x) - p0.x * (x1 - x2) + (x1 * p2.x - x2 * p1.x)) / denom;
    const d = (x0 * (p1.y - p2.y) - p0.y * (x1 - x2) + (x1 * p2.y - x2 * p1.y)) / denom;
    const e = (x0 * (y1 * p2.x - y2 * p1.x) - y0 * (x1 * p2.x - x2 * p1.x) + p0.x * (x1 * y2 - x2 * y1)) / denom;
    const f = (x0 * (y1 * p2.y - y2 * p1.y) - y0 * (x1 * p2.y - x2 * p1.y) + p0.y * (x1 * y2 - x2 * y1)) / denom;

    const mcx = (p0.x + p1.x + p2.x) / 3;
    const mcy = (p0.y + p1.y + p2.y) / 3;
    // Extend the fallback mesh clips to cover antialiased seams.
    const longest = Math.max(Math.hypot(p1.x-p0.x,p1.y-p0.y),
      Math.hypot(p2.x-p1.x,p2.y-p1.y), Math.hypot(p0.x-p2.x,p0.y-p2.y));
    const area2 = Math.abs((p1.x-p0.x)*(p2.y-p0.y)-(p2.x-p0.x)*(p1.y-p0.y));
    if (area2 < 1e-8) return;
    const grow = Math.min(1, 3 * longest / area2);
    const expand = (p: Point) => ({ x: p.x + grow*(p.x-mcx), y: p.y + grow*(p.y-mcy) });
    const ep0 = expand(p0), ep1 = expand(p1), ep2 = expand(p2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ep0.x, ep0.y);
    ctx.lineTo(ep1.x, ep1.y);
    ctx.lineTo(ep2.x, ep2.y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(drawSource, 0, 0, sw, sh);
    ctx.restore();
  };
  const row = (v: number) => Array.from({ length: N + 1 }, (_, i) => project(i / N, v));
  let top = row(0);
  for (let gy = 0; gy < N; gy++) {
    const v0 = gy / N, v1 = (gy + 1) / N;
    const bottom = row(v1);
    for (let gx = 0; gx < N; gx++) {
      const u0 = gx / N, u1 = (gx + 1) / N;
      drawTri(u0, v0, u1, v0, u1, v1, top[gx], top[gx + 1], bottom[gx + 1]);
      drawTri(u0, v0, u1, v1, u0, v1, top[gx], bottom[gx + 1], bottom[gx]);
    }
    top = bottom;
  }
}

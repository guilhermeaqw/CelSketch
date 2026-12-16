import { hexToRgbTuple } from './brushColor';

/**
 * Deterministic hash for procedural brush grain (zero flicker across re-renders)
 */
export function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Smooth 2D value noise for organic pencil/watercolor paper-tooth grain (zero blocky 2x2 squares!)
 */
function smoothNoise2d(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi);
  const b = hash2d(xi + 1, yi);
  const c = hash2d(xi, yi + 1);
  const d = hash2d(xi + 1, yi + 1);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}

/**
 * Cached procedural tinted brush tip canvases (Graphite Grain, 2B Pencil, Bristle Tufts, True Gaussian Soft, Organic Watercolor)
 */
const tipCache = new Map<string, HTMLCanvasElement>();

export function getProceduralTip(kind: 'graphite' | 'pencil' | 'bristle' | 'soft' | 'water', color: string): HTMLCanvasElement {
  const key = `${kind}:${color}`;
  const cached = tipCache.get(key);
  if (cached) return cached;

  if (tipCache.size > 180) {
    const firstKey = tipCache.keys().next().value;
    if (firstKey) tipCache.delete(firstKey);
  }

  const S = kind === 'graphite' || kind === 'pencil' || kind === 'water' ? 96 : 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const half = S / 2;
  const [cr, cg, cb] = hexToRgbTuple(color);

  if (kind === 'soft') {
    // True Gaussian bell-curve falloff using same-RGB zero-alpha outer stop (ZERO gray halo on light colors!)
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},1)`);
    g.addColorStop(0.22, `rgba(${cr},${cg},${cb},0.82)`);
    g.addColorStop(0.48, `rgba(${cr},${cg},${cb},0.42)`);
    g.addColorStop(0.74, `rgba(${cr},${cg},${cb},0.13)`);
    g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'water') {
    // Organic feathered wet watercolor dab (ZERO hard wireframe rings, ZERO stacked-coin caterpillar!)
    const imgData = ctx.createImageData(S, S);
    const data = imgData.data;
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const dx = (px - half) / half;
        const dy = (py - half) / half;
        const r = Math.hypot(dx, dy);
        if (r >= 0.98) continue;
        // Organic edge wobble + subtle cold-press paper granulation
        const edgeWarp = (smoothNoise2d(px * 0.08 + 3.1, py * 0.08 + 7.4) - 0.5) * 0.16;
        const nr = Math.min(1, Math.max(0, r + edgeWarp));
        if (nr >= 0.96) continue;
        // Soft smoothstep fade at outer edge + subtle pigment texture inside
        const edgeFade = 1 - Math.pow(nr / 0.96, 2.4);
        const paper = 0.78 + 0.22 * smoothNoise2d(px * 0.24, py * 0.24);
        const alpha = Math.max(0, Math.min(1, edgeFade * paper * 0.72));
        const idx = (py * S + px) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } else if (kind === 'bristle') {
    // Organic painterly multi-bristle tuft (tapered soft fibers, zero hard blocky stamps)
    ctx.fillStyle = color;
    for (let i = 0; i < 24; i++) {
      const a = hash2d(i, 1.7) * Math.PI * 2;
      const dist = Math.sqrt(hash2d(i, 3.1)) * (half * 0.72);
      const bx = half + Math.cos(a) * dist;
      const by = half + Math.sin(a) * dist;
      const rx = 2.8 + hash2d(i, 5.3) * 4.8;
      const ry = 1.4 + hash2d(i, 7.9) * 2.6;
      const radialAtten = 1 - (dist / half) * 0.45;
      ctx.globalAlpha = (0.28 + hash2d(i, 9.2) * 0.52) * radialAtten;
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, (hash2d(i, 11.4) - 0.5) * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // High-res 96x96 authentic 2B Pencil / Graphite tip: crisp fine paper-tooth grain (distinct dry-media texture, ZERO blocky 2x2 confetti!)
    const imgData = ctx.createImageData(S, S);
    const data = imgData.data;
    const isGraphite = kind === 'graphite';
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const dx = (px - half) / half;
        const dy = (py - half) / half;
        const r = Math.hypot(dx, dy);
        if (r >= 0.96) continue;
        // Organic toothy edge + crisp graphite paper grain
        const edgeWobble = (smoothNoise2d(px * 0.14 + 2.1, py * 0.14 + 8.3) - 0.5) * 0.14;
        const nr = Math.min(1, Math.max(0, r + edgeWobble));
        if (nr >= 0.94) continue;
        const core = Math.pow(Math.max(0, 1 - nr / 0.94), isGraphite ? 0.85 : 0.72);
        const toothMed = smoothNoise2d(px * 0.42 + 1.3, py * 0.42 + 5.7);
        const toothFine = hash2d(px * 0.95 + 11.1, py * 0.95 + 3.9);
        const tooth = toothMed * 0.52 + toothFine * 0.48;
        const threshold = isGraphite ? 0.44 : 0.36;
        const grain = Math.max(0, (tooth - threshold) / (1 - threshold));
        // Strong visible paper tooth throughout, slightly denser in the center lead core
        const alpha = Math.max(0, Math.min(1, core * (0.18 + 0.95 * grain) + core * core * 0.22));
        const idx = (py * S + px) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  tipCache.set(key, c);
  return c;
}

/**
 * Cached crisp aliased pixel-circle stamps for Binary Pen (uniform width at all angles, round pixel tips!)
 */
const binaryCircleCache = new Map<string, HTMLCanvasElement>();

export function getBinaryCircleStamp(diameter: number, color: string): HTMLCanvasElement {
  const sz = Math.max(1, Math.min(256, Math.round(diameter)));
  const key = `${sz}:${color}`;
  const hit = binaryCircleCache.get(key);
  if (hit) return hit;

  if (binaryCircleCache.size > 200) {
    const first = binaryCircleCache.keys().next().value;
    if (first) binaryCircleCache.delete(first);
  }

  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  const [cr, cg, cb] = hexToRgbTuple(color);
  const img = ctx.createImageData(sz, sz);
  const data = img.data;
  const center = (sz - 1) / 2;
  const radSq = (sz / 2) * (sz / 2);

  for (let y = 0; y < sz; y++) {
    const dy = y - center;
    for (let x = 0; x < sz; x++) {
      const dx = x - center;
      if (dx * dx + dy * dy <= radSq + 0.01) {
        const idx = (y * sz + x) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  binaryCircleCache.set(key, c);
  return c;
}

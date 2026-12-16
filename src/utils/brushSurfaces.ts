import { LINE_SUT_TIP_URL, SKETCH_SUT_TIP_URL, SKETCH_SUT_PAPER_URL } from './customBrushAssets';

// Preload extracted .sut brush tip & paper texture images
function preloadBrushImg(url: string): HTMLImageElement {
  const img = new Image();
  img.onload = () => {
    window.dispatchEvent(new Event('celsketch:image-loaded'));
  };
  img.src = url;
  return img;
}

export const lineSutImg = preloadBrushImg(LINE_SUT_TIP_URL);
export const sketchSutImg = preloadBrushImg(SKETCH_SUT_TIP_URL);
export const sketchPaperImg = preloadBrushImg(SKETCH_SUT_PAPER_URL);

const tintedSutCache = new Map<string, HTMLCanvasElement>();

export function hexToRgbaZero(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r},${g},${b},0)`;
    }
  }
  return 'rgba(0,0,0,0)';
}

// Reusable zero-allocation scratch canvas + cached paper pattern for Sketch.sut & brush compositing
let sketchScratchCanvas: HTMLCanvasElement | null = null;
let sketchScratchCtx: CanvasRenderingContext2D | null = null;
let sketchPaperPattern: CanvasPattern | null = null;
let blurScratchA: HTMLCanvasElement | null = null;
let blurScratchB: HTMLCanvasElement | null = null;

export function getReusableCanvas(slot: 'A' | 'B', w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const cw = Math.min(3072, Math.max(1, Math.ceil(w)));
  const ch = Math.min(3072, Math.max(1, Math.ceil(h)));
  let c = slot === 'A' ? blurScratchA : blurScratchB;
  if (!c) {
    c = document.createElement('canvas');
    if (slot === 'A') blurScratchA = c;
    else blurScratchB = c;
  }
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, cw, ch);
  return { canvas: c, ctx };
}

export function getSketchScratch(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; pattern: CanvasPattern | null } {
  const cw = Math.min(3072, Math.max(256, Math.ceil(Number.isFinite(w) ? w : 256)));
  const ch = Math.min(3072, Math.max(256, Math.ceil(Number.isFinite(h) ? h : 256)));
  if (!sketchScratchCanvas) {
    sketchScratchCanvas = document.createElement('canvas');
    sketchScratchCanvas.width = cw;
    sketchScratchCanvas.height = ch;
    sketchScratchCtx = sketchScratchCanvas.getContext('2d', { willReadFrequently:true })!;
  } else if (sketchScratchCanvas.width < cw || sketchScratchCanvas.height < ch) {
    sketchScratchCanvas.width = Math.min(3072, Math.max(sketchScratchCanvas.width, cw));
    sketchScratchCanvas.height = Math.min(3072, Math.max(sketchScratchCanvas.height, ch));
    sketchPaperPattern = null; // re-create pattern after resize
  }
  const ctx = sketchScratchCtx!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.filter = 'none';
  if (!sketchPaperPattern && sketchPaperImg.complete && sketchPaperImg.naturalWidth > 0) {
    sketchPaperPattern = ctx.createPattern(sketchPaperImg, 'repeat');
  }
  return { canvas: sketchScratchCanvas, ctx, pattern: sketchPaperPattern };
}

let onionTintCanvas: HTMLCanvasElement | null = null;
let onionTintCtx: CanvasRenderingContext2D | null = null;

export function getOnionTintCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const tw = Math.max(1, Math.round(w));
  const th = Math.max(1, Math.round(h));
  if (!onionTintCanvas) {
    onionTintCanvas = document.createElement('canvas');
    onionTintCanvas.width = tw;
    onionTintCanvas.height = th;
    onionTintCtx = onionTintCanvas.getContext('2d');
  } else if (onionTintCanvas.width !== tw || onionTintCanvas.height !== th) {
    onionTintCanvas.width = tw;
    onionTintCanvas.height = th;
  }
  if (!onionTintCtx) return null;
  onionTintCtx.setTransform(1, 0, 0, 1, 0, 0);
  onionTintCtx.globalAlpha = 1;
  onionTintCtx.globalCompositeOperation = 'source-over';
  onionTintCtx.clearRect(0, 0, tw, th);
  return { canvas: onionTintCanvas, ctx: onionTintCtx };
}

export function getTintedSutTip(kind: 'line' | 'sketch', color: string): HTMLCanvasElement | null {
  const src = kind === 'line' ? lineSutImg : sketchSutImg;
  if (!src.complete || src.naturalWidth === 0) return null;
  const key = `sut:${kind}:${color}`;
  const cached = tintedSutCache.get(key);
  if (cached) return cached;
  if (tintedSutCache.size > 120) {
    const first = tintedSutCache.keys().next().value;
    if (first) tintedSutCache.delete(first);
  }
  const c = document.createElement('canvas');
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const cctx = c.getContext('2d')!;
  cctx.drawImage(src, 0, 0);
  cctx.globalCompositeOperation = 'source-in';
  cctx.fillStyle = color;
  cctx.fillRect(0, 0, c.width, c.height);

  // Softly round/taper the raw PNG borders so square cut-off ends NEVER appear on stroke tips or corners!
  cctx.globalCompositeOperation = 'destination-in';
  if (kind === 'line') {
    // Preserve 100% of the organic textured sides while rounding the flat top/bottom of the 23x91 nib
    const cx = c.width / 2;
    const cy = c.height / 2;
    cctx.save();
    cctx.translate(cx, cy);
    cctx.scale(cx, cy);
    const rg = cctx.createRadialGradient(0, 0, 0.42, 0, 0, 1.0);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.74, 'rgba(0,0,0,0.96)');
    rg.addColorStop(0.92, 'rgba(0,0,0,0.45)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = rg;
    cctx.beginPath();
    cctx.arc(0, 0, 1.0, 0, Math.PI * 2);
    cctx.fill();
    cctx.restore();
  } else {
    // Subtle outer vignette on Sketch.sut so the bottom edge of the triangular chalk stamp doesn't leave sharp cuts
    const cx = c.width / 2;
    const cy = c.height / 2;
    const maxR = Math.max(cx, cy);
    const rg = cctx.createRadialGradient(cx, cy, maxR * 0.45, cx, cy, maxR * 0.98);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.8, 'rgba(0,0,0,0.92)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = rg;
    cctx.fillRect(0, 0, c.width, c.height);
  }
  cctx.globalCompositeOperation = 'source-over';
  tintedSutCache.set(key, c);
  return c;
}

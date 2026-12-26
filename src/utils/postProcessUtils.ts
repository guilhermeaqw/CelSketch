import {applyCreative,creativeReach} from './creativePost';
import {paintGlitch} from './paintGlitch';
import {thresholdBloom} from './thresholdBloom';
import type { PostUpdate } from '../tiles/postRegion';
import { expandRect, type Rect } from '../tiles/postHalo';
import type { PostProcessSettings } from '../types/harmony';
import { applyPostProcessWebGL } from './webglPostProcess';
export { DEFAULT_POST_PROCESS, POST_PROCESS_PRESETS, type PostProcessPreset } from './postPresets';
export function hasActivePostProcess(pp?: PostProcessSettings | null): boolean {
  if (!pp || !pp.enabled) return false;
  return (
    pp.bloomIntensity > 0 ||
    pp.chromaticAberration > 0 ||
    pp.vignette > 0 ||
    (pp.focusBlur??0)>0 || pp.motionBlur > 0 ||
    (!!pp.creativeStyle && (pp.creativeAmount??100)>0) || (pp.glitchShift??0)>0 || pp.filmGrain > 0
  );
}

// Reusable scratch buffers to minimize GC during live playback & drawing
let ppScratchA: HTMLCanvasElement | null = null;
let ppScratchB: HTMLCanvasElement | null = null;
let grainTileCanvas: HTMLCanvasElement | null = null;

function ensureScratch(slot: 'A' | 'B', w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  let c = slot === 'A' ? ppScratchA : ppScratchB;
  if (!c) {
    c = document.createElement('canvas');
    if (slot === 'A') ppScratchA = c;
    else ppScratchB = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, w, h);
  return { canvas: c, ctx };
}

function getGrainTile(): HTMLCanvasElement {
  if (grainTileCanvas) return grainTileCanvas;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const d = img.data;
  let seed = 1337;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = seed & 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  grainTileCanvas = c;
  return c;
}

/**
 * Applies real-time Anime Post-Production filters in-place on `canvas`:
 * 1. Directional Motion Blur
 * 2. Chromatic Aberration (RGB Split)
 * 3. Anime Bloom / Highlights Glow (thresholded half-res screen composite)
 * 4. Cinematic Vignette
 * 5. Subtle Analog Film Grain
 *
 * With update.write, only that rectangle is written: the source must be
 * valid one postHalo beyond it, and pixels outside it are untouched.
 * Each spatial step writes write plus the halo of the steps after it, so
 * the next step still samples processed neighbours. This is the pen-up
 * path when the GPU pass is unavailable; no full-canvas scan happens.
 */
export function applyPostProcessToCanvas(
  canvas: HTMLCanvasElement,
  pp?: PostProcessSettings | null, update?:PostUpdate
): void {
  if (!hasActivePostProcess(pp) || !pp) return;
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return;

  const write = update?.write && update.write.width > 0 && update.write.height > 0
    ? expandRect(update.write, 0, w, h) : undefined;
  const regional = write && write.width * write.height < w * h ? write : undefined;

  if(pp.creativeStyle && (pp.creativeAmount??100)>0){
    if(!update?.cpuOnly && applyPostProcessWebGL(canvas,pp,update))return;
    const rect=regional??{x:0,y:0,width:w,height:h};
    const base={...pp,creativeStyle:0};
    if(hasActivePostProcess(base))applyPostProcessToCanvas(canvas,base,regional
      ? {revision:{},cpuOnly:true,write:expandRect(rect,creativeReach(pp),w,h)}
      : {revision:{},cpuOnly:update?.cpuOnly});
    const context=canvas.getContext('2d');
    if(context)applyCreative(context,pp,rect);
    return;
  }
  // GPU Fast-Path (WebGL2 multi-pass shaders: < 1ms at 1080p!). Seamlessly falls back to Canvas 2D if unavailable.
  const focus=Math.max(0,Math.min(32,pp.focusBlur||0));
  if (!focus && !update?.cpuOnly && applyPostProcessWebGL(canvas, pp, update)) {
    return;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  // Per-step reach; a step writes the output rect grown by the reach of
  // every later spatial step. Full-canvas mode is the same code with the
  // whole canvas as the output rect.
  const radius = Math.max(2, Math.min(36, (pp.bloomRadius || 14) * 0.5));
  const bloomHalo = pp.bloomIntensity > 0 ? Math.ceil(6 * radius) + 16 : 0;
  const chromaHalo = pp.chromaticAberration >= 0.5
    ? Math.max(1, Math.min(24, Math.round(pp.chromaticAberration))) : 0;
  const motionHalo = pp.motionBlur > 0.5 ? Math.ceil(Math.min(28, pp.motionBlur)) : 0;
  const out: Rect = regional ?? { x: 0, y: 0, width: w, height: h };
  const stepRect = (suffix: number) => regional ? expandRect(out, suffix, w, h) : out;
  const clipTo = (r: Rect) => {
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.width, r.height);
    ctx.clip();
  };

  if((pp.glitchShift??0)>0)paintGlitch(ctx,pp,stepRect(motionHalo+chromaHalo+bloomHalo+Math.ceil(focus*4)));
  if(focus){
    const reach=motionHalo+chromaHalo+bloomHalo;
    const target=stepRect(reach), src=stepRect(reach+Math.ceil(focus*4));
    const buf=ensureScratch('A',src.width,src.height);
    if(buf){
      const {x,y,width,height}=src;
      const cx=w*(pp.focusX??50)/100-x, cy=h*(pp.focusY??50)/100-y;
      const unit=Math.min(w,h), inner=unit*Math.max(0,Math.min(100,pp.focusRadius??18))/100;
      const mask=buf.ctx.createRadialGradient(cx,cy,inner,cx,cy,inner+unit*.28);
      mask.addColorStop(0,'transparent');mask.addColorStop(1,'black');
      buf.ctx.filter='blur('+focus+'px)';
      buf.ctx.drawImage(canvas,x,y,width,height,0,0,width,height);
      buf.ctx.filter='none';buf.ctx.globalCompositeOperation='destination-in';
      buf.ctx.fillStyle=mask;buf.ctx.fillRect(0,0,width,height);
      ctx.save();clipTo(target);ctx.translate(x,y);
      ctx.globalCompositeOperation='destination-out';ctx.fillStyle=mask;ctx.fillRect(0,0,width,height);
      ctx.globalCompositeOperation='lighter';ctx.drawImage(buf.canvas,0,0);ctx.restore();
    }
  }

  // 1. Directional Motion Blur (multi-tap smooth velocity trail)
  if (pp.motionBlur > 0.5) {
    const target = stepRect(chromaHalo + bloomHalo);
    const source = stepRect(chromaHalo + bloomHalo + motionHalo);
    const copy = ensureScratch('A', source.width, source.height);
    if (copy) {
      copy.ctx.drawImage(canvas, source.x, source.y, source.width, source.height,
        0, 0, source.width, source.height);
      const dist = Math.min(28, pp.motionBlur);
      const rad = ((pp.motionBlurAngle || 0) * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const taps = 6;
      ctx.save();
      if (regional) clipTo(target);
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 1; i <= taps; i++) {
        const frac = i / taps;
        const step = frac * dist;
        ctx.globalAlpha = 0.22 * (1 - frac * 0.65);
        ctx.drawImage(copy.canvas, source.x + dx * step, source.y + dy * step);
        ctx.drawImage(copy.canvas, source.x - dx * step, source.y - dy * step);
      }
      ctx.restore();
    }
  }

  // 2. Chromatic Aberration (crisp horizontal RGB channel split)
  if (pp.chromaticAberration >= 0.5) {
    const shift = chromaHalo;
    const target = stepRect(bloomHalo);
    const source = stepRect(bloomHalo + shift);
    const img = ctx.getImageData(source.x, source.y, source.width, source.height);
    const d = img.data;
    const row = source.width * 4;
    // Read each channel before overwriting it. Red travels right, blue
    // travels left. Keep the neighbouring ring out of the writeback.
    const x0 = target.x - source.x;
    const y0 = target.y - source.y;
    const delta = shift * 4;
    for (let y = y0; y < y0 + target.height; y++) {
      const start = y * row;
      const end = start + row - 4;
      const first = start + x0 * 4;
      const last = first + (target.width - 1) * 4;
      for (let i = last; i >= first; i -= 4) {
        if (d[i + 3]) d[i] = d[Math.max(start, i - delta)];
      }
      for (let i = first; i <= last; i += 4) {
        if (d[i + 3]) d[i + 2] = d[Math.min(end, i + delta) + 2];
      }
    }
    ctx.putImageData(img, source.x, source.y, x0, y0, target.width, target.height);
  }

  // 3. Anime Bloom / Luminous Highlights Glow (half-res threshold + gaussian blur + 'screen' blend)
  if (pp.bloomIntensity > 0) {
    // Even-align the source so the half-resolution sampling phase matches
    // the full pass; the halo already covers the extra pixel.
    let source = stepRect(bloomHalo);
    if (regional) {
      const x = source.x - (source.x % 2), y = source.y - (source.y % 2);
      source = {
        x, y,
        width: Math.min(w, Math.ceil((source.x + source.width) / 2) * 2) - x,
        height: Math.min(h, Math.ceil((source.y + source.height) / 2) * 2) - y
      };
    }
    const bw = Math.max(2, Math.round(source.width * 0.5));
    const bh = Math.max(2, Math.round(source.height * 0.5));
    const hiBuf = ensureScratch('A', bw, bh);
    if (hiBuf) {
      hiBuf.ctx.drawImage(canvas, source.x, source.y, source.width, source.height, 0, 0, bw, bh);
      const hiImg = hiBuf.ctx.getImageData(0, 0, bw, bh);
      const thresh = Math.max(60, Math.min(250, pp.bloomThreshold ?? 175));
      const hasHighlights = thresholdBloom(hiImg.data, thresh);
      if (hasHighlights || !regional) {
        const blurBuf = ensureScratch('B', bw, bh);
        if (blurBuf) {
          hiBuf.ctx.putImageData(hiImg, 0, 0);

          blurBuf.ctx.save();
          if (regional) {
            // Clip only the blur output. Keep the entire input halo and
            // two extra texels for interpolation when scaling back up.
            const sx = bw / source.width, sy = bh / source.height;
            blurBuf.ctx.beginPath();
            blurBuf.ctx.rect(Math.floor((out.x - source.x) * sx) - 2,
              Math.floor((out.y - source.y) * sy) - 2,
              Math.ceil(out.width * sx) + 5, Math.ceil(out.height * sy) + 5);
            blurBuf.ctx.clip();
          }
          blurBuf.ctx.filter = `blur(${radius.toFixed(1)}px)`;
          blurBuf.ctx.drawImage(hiBuf.canvas, 0, 0);
          blurBuf.ctx.restore();

          ctx.save();
          if (regional) clipTo(out);
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = Math.max(0, Math.min(1, pp.bloomIntensity / 100));
          ctx.drawImage(blurBuf.canvas, 0, 0, bw, bh, source.x, source.y, source.width, source.height);
          ctx.restore();
        }
      }
    }
  }

  // 4. Cinematic Vignette (per-pixel: absolute gradient, regional fill)
  if (pp.vignette > 0) {
    const strength = Math.max(0, Math.min(0.92, (pp.vignette / 100) * 0.85));
    const cx = w / 2;
    const cy = h / 2;
    const outerR = Math.hypot(cx, cy);
    const innerR = outerR * 0.42;
    const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.65, `rgba(0,0,0,${(strength * 0.35).toFixed(3)})`);
    grad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = grad;
    ctx.fillRect(out.x, out.y, out.width, out.height);
    ctx.restore();
  }

  // 5. Analog Film Grain (per-pixel; pattern phase stays absolute)
  if (pp.filmGrain > 0) {
    // Overlay changes coverage. Blend at full strength offscreen, then
    // mix the result into the existing artwork without changing its alpha.
    const grain = ensureScratch('A', out.width, out.height);
    const pat = grain?.ctx.createPattern(getGrainTile(), 'repeat');
    if (grain && pat) {
      grain.ctx.drawImage(canvas, out.x, out.y, out.width, out.height, 0, 0, out.width, out.height);
      grain.ctx.save();
      grain.ctx.translate(-out.x, -out.y);
      grain.ctx.globalCompositeOperation = 'overlay';
      grain.ctx.fillStyle = pat;
      grain.ctx.fillRect(out.x, out.y, out.width, out.height);
      grain.ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = Math.max(0, Math.min(0.45, (pp.filmGrain / 100) * 0.55));
      ctx.drawImage(grain.canvas, out.x, out.y);
      ctx.restore();
    }
  }
}

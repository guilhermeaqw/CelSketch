import type { PostProcessSettings } from '../types/harmony';

// Same normalized ellipse and smoothstep as COMPOSITE_FRAG. The destination
// already holds the painting, so no readback or extra image is needed.
export function softwareVignette(canvas: HTMLCanvasElement, pp: PostProcessSettings) {
  if (!(pp.vignette > 0) || pp.glitchShift || pp.filmGrain || pp.focusBlur || pp.motionBlur ||
      pp.chromaticAberration || pp.bloomIntensity) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const strength = Math.min(.92, pp.vignette * .0085);
  const {width, height} = canvas;
  ctx.save();
  try {
    ctx.setTransform(width/2, 0, 0, height/2, width/2, height/2);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-atop';
    const gradient = ctx.createRadialGradient(0,0,.42*Math.SQRT2,0,0,Math.SQRT2);
    for (let i=0; i<=48; i++) {
      const t=i/48;
      gradient.addColorStop(t,'rgba(0,0,0,' + strength*t*t*(3-2*t) + ')');
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(-1,-1,2,2);
    return true;
  } finally {
    ctx.restore();
  }
}

// Per-pixel pass clipped to the output rect, so a regional pen-up does
// not repaint the full canvas for a vignette.
export function softwareVignetteRegion(canvas: HTMLCanvasElement, pp: PostProcessSettings,
  write?: { x: number; y: number; width: number; height: number }) {
  const ctx = write ? canvas.getContext('2d') : null;
  if (!write || !ctx) return softwareVignette(canvas, pp);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(write.x, write.y, write.width, write.height);
  ctx.clip();
  const done = softwareVignette(canvas, pp);
  ctx.restore();
  return done;
}

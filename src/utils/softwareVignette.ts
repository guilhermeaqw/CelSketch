import type { PostProcessSettings } from '../types/harmony';

// Same normalized ellipse and smoothstep as COMPOSITE_FRAG. The destination
// already holds the painting, so no readback or extra image is needed.
export function softwareVignette(canvas: HTMLCanvasElement, pp: PostProcessSettings) {
  if (!(pp.vignette > 0) || pp.filmGrain || pp.motionBlur ||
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

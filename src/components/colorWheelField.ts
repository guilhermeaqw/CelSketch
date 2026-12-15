export type FieldMode = 'triangle' | 'square' | 'sphere';
type Point = { x: number; y: number };
const radius = 65;
const half = 48;
const altitude = 1.5 * radius;
const sideHalf = Math.sqrt(3) * radius / 2;
const clamp = (t: number) => Math.min(1, Math.max(0, t));

// Local coordinates. The triangle is rotated with the hue ring by the caller.
export function marker(mode: FieldMode, s: number, v: number): Point {
  if (mode === 'triangle') {
    const chroma = s * v;
    return { x: altitude * chroma - radius / 2, y: sideHalf * (1 - 2 * v + chroma) };
  }
  const u = 2 * s - 1, w = 1 - 2 * v;
  if (mode === 'square') return { x: half * u, y: half * w };
  // Elliptical grid projection keeps all four SV corners on the sphere.
  return { x: radius * u * Math.sqrt(1 - w*w/2), y: radius * w * Math.sqrt(1 - u*u/2) };
}

function trianglePoint(x: number, y: number): Point {
  if (x >= -radius/2 && Math.abs(y) <= (radius-x)/Math.sqrt(3)) return { x, y };
  // Nearest point on the base or the sloping edge on this side.
  const baseY = Math.max(-sideHalf, Math.min(sideHalf, y));
  const t = clamp(((radius-x)*altitude + Math.abs(y)*sideHalf)/(3*radius*radius));
  const edgeX = radius - t*altitude, edgeY = Math.sign(y)*t*sideHalf;
  return (x+radius/2)**2 + (y-baseY)**2 <= (x-edgeX)**2 + (y-edgeY)**2
    ? { x: -radius/2, y: baseY } : { x: edgeX, y: edgeY };
}

export function pickSV(mode: FieldMode, x: number, y: number) {
  if (mode === 'triangle') {
    const p = trianglePoint(x, y);
    const chroma = clamp((p.x + radius/2) / altitude);
    const v = clamp((1 + chroma - p.y/sideHalf) / 2);
    return { s: v > 0 ? clamp(chroma/v) : 0, v };
  }
  if (mode === 'square') return { s: clamp(.5 + x/(2*half)), v: clamp(.5 - y/(2*half)) };
  const length = Math.max(radius, Math.hypot(x,y));
  const a = x/length, b = y/length;
  function inverse(i: number, j: number) {
    const d = 2 + i*i - j*j, k = 2*Math.SQRT2*i;
    return (Math.sqrt(Math.max(0,d+k)) - Math.sqrt(Math.max(0,d-k))) / 2;
  }
  return { s: clamp((1+inverse(a,b))/2), v: clamp((1-inverse(b,a))/2) };
}

function outline(ctx: CanvasRenderingContext2D, mode: FieldMode) {
  ctx.beginPath();
  if (mode === 'triangle') {
    ctx.moveTo(radius, 0);
    ctx.lineTo(-radius/2, -sideHalf);
    ctx.lineTo(-radius/2, sideHalf);
    ctx.closePath();
  } else if (mode === 'square') ctx.rect(-half, -half, 2*half, 2*half);
  else ctx.arc(0, 0, radius, 0, Math.PI*2);
}

// Cache the two contributions to each pixel. Changing hue only recolors the field.
const size = 2 * (radius+2);
const pixels = size*2;
let cache: { mode: FieldMode; canvas: HTMLCanvasElement; image: ImageData;
  white: Float32Array; chroma: Float32Array; hue?: string } | undefined;

function texture(mode: FieldMode, hue: string) {
  if (cache?.mode !== mode) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = pixels;
    const image = new ImageData(pixels, pixels);
    const white = new Float32Array(pixels*pixels), chroma = new Float32Array(pixels*pixels);
    for (let i=0; i<white.length; i++) {
      const x = ((i%pixels)+.5)/2-size/2, y = (Math.floor(i/pixels)+.5)/2-size/2;
      const { s, v } = pickSV(mode, x, y);
      white[i] = 255*v*(1-s);
      chroma[i] = v*s;
      image.data[4*i+3] = 255;
    }
    cache = { mode, canvas, image, white, chroma };
  }
  const { canvas, image, white, chroma } = cache;
  if (cache.hue !== hue) {
    const rgb = parseInt(hue.slice(1),16);
    const r = rgb>>16, g = (rgb>>8)&255, b = rgb&255;
    for (let i=0; i<white.length; i++) {
      image.data[4*i] = white[i]+r*chroma[i];
      image.data[4*i+1] = white[i]+g*chroma[i];
      image.data[4*i+2] = white[i]+b*chroma[i];
    }
    canvas.getContext('2d')!.putImageData(image,0,0);
    cache.hue = hue;
  }
  return canvas;
}

export function drawField(ctx: CanvasRenderingContext2D, mode: FieldMode, hue: string) {
  ctx.save();
  outline(ctx, mode);
  ctx.clip();
  ctx.drawImage(texture(mode,hue), -size/2, -size/2, size, size);
  if (mode === 'sphere') {
    ctx.beginPath();
    for (const t of [.125,.25,.375,.5,.625,.75,.875]) {
      for (const vertical of [true,false]) {
        for (let i=0; i<=48; i++) {
          const p = vertical ? marker(mode,t,i/48) : marker(mode,i/48,t);
          if (i===0) ctx.moveTo(p.x,p.y);
          else ctx.lineTo(p.x,p.y);
        }
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,.2)';
    ctx.lineWidth = .65;
    ctx.stroke();
  }
  ctx.restore();
  outline(ctx, mode);
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 1;
  ctx.stroke();
}

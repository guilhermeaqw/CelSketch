export const modes = ['HSL', 'RGB', 'HSV', 'Lab'] as const;
export type ColorMode = typeof modes[number];
export type Channels = [number, number, number];

function byte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
}

// CIELAB with the sRGB D65 reference white.
const delta = 6 / 29;
const labF = (t: number) => t > delta ** 3 ? Math.cbrt(t) : t / (3 * delta ** 2) + 4 / 29;
const labInverse = (t: number) => t > delta ? t ** 3 : 3 * delta ** 2 * (t - 4 / 29);
const linear = (t: number) => t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4;
const gamma = (t: number) => t <= 0.0031308 ? 12.92 * t : 1.055 * t ** (1 / 2.4) - 0.055;

export function fromHex(hex: string, mode: ColorMode, fallbackHue = 210): Channels {
  const raw = hex.trim().replace(/^#/, '');
  const full = raw.length === 3 ? raw.replace(/./g, '$&$&') : raw;
  const n = /^[\da-f]{6}$/i.test(full) ? parseInt(full, 16) : 0x141414;
  const rgb: Channels = [n >> 16, (n >> 8) & 255, n & 255];
  if (mode === 'RGB') return rgb;
  if (mode === 'Lab') {
    const [r, g, b] = rgb.map(c => linear(c / 255));
    const x = labF((0.4124564*r + 0.3575761*g + 0.1804375*b) / 0.95047);
    const y = labF(0.2126729*r + 0.7151522*g + 0.0721750*b);
    const z = labF((0.0193339*r + 0.1191920*g + 0.9503041*b) / 1.08883);
    return [Math.min(100, 116*y - 16), 500*(x-y), 200*(y-z)];
  }
  const [r, g, b] = rgb.map(c => c / 255);
  const high = Math.max(r,g,b), low = Math.min(r,g,b), span = high - low;
  const sector = high === r ? g-b : high === g ? b-r : r-g;
  const offset = high === r ? 0 : high === g ? 2 : 4;
  const hue = span ? ((sector / span + offset) * 60 + 360) % 360 : fallbackHue;
  if (mode === 'HSV') return [hue, high ? 100 * span / high : 0, high * 100];
  const light = (high + low) / 2;
  return [hue, span ? 100 * span / (1 - Math.abs(2*light - 1)) : 0, light * 100];
}

export function toHex(values: Channels, mode: ColorMode): string {
  if (mode === 'RGB') return '#' + values.map(byte).join('');
  if (mode === 'Lab') {
    const [l, a, b] = values;
    const f = (l + 16) / 116;
    const x = 0.95047 * labInverse(f + a/500);
    const y = labInverse(f);
    const z = 1.08883 * labInverse(f - b/200);
    return '#' + [
      3.2404542*x - 1.5371385*y - 0.4985314*z,
      -0.969266*x + 1.8760108*y + 0.041556*z,
      0.0556434*x - 0.2040259*y + 1.0572252*z
    ].map(c => byte(255 * gamma(c))).join('');
  }
  const [h, sat, level] = values;
  const v = level / 100;
  const chroma = sat / 100 * (mode === 'HSV' ? v : 1 - Math.abs(2*v - 1));
  const peak = mode === 'HSV' ? v : v + chroma / 2;
  return '#' + [5, 3, 1].map(offset => {
    const k = (offset + h/60) % 6;
    return byte(255 * (peak - chroma * Math.max(0, Math.min(k, 4-k, 1))));
  }).join('');
}

import type { BlurSettings } from './blurUtils';

export const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// Exact Photoshop/CSP HSL + Colorize shader matching hsvUtils.ts
export const HSL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform int uCount;
uniform vec4 uSteps[8]; // (hDelta, sDelta, lDelta, colorize01)

vec3 rgbToHsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float l = 0.5 * (mx + mn);
  if (d <= 0.00001) return vec3(0.0, 0.0, l);
  float s = d / max(0.00001, 1.0 - abs(2.0 * l - 1.0));
  float h = 0.0;
  if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  h *= 60.0;
  if (h < 0.0) h += 360.0;
  return vec3(h, s, l);
}

vec3 hslToRgb(vec3 hsl) {
  float c = (1.0 - abs(2.0 * hsl.z - 1.0)) * hsl.y;
  float hp = hsl.x / 60.0;
  float x = c * (1.0 - abs(mod(hp, 2.0) - 1.0));
  float m = hsl.z - 0.5 * c;
  vec3 rgb;
  if (hp < 1.0) rgb = vec3(c, x, 0.0);
  else if (hp < 2.0) rgb = vec3(x, c, 0.0);
  else if (hp < 3.0) rgb = vec3(0.0, c, x);
  else if (hp < 4.0) rgb = vec3(0.0, x, c);
  else if (hp < 5.0) rgb = vec3(x, 0.0, c);
  else rgb = vec3(c, 0.0, x);
  return clamp(rgb + m, 0.0, 1.0);
}

void main() {
  vec4 tex = texture(uSrc, vUv);
  if (tex.a <= 0.002) {
    outColor = vec4(0.0);
    return;
  }
  vec3 rgb = tex.rgb;
  for (int i = 0; i < 8; i++) {
    if (i >= uCount) break;
    vec4 st = uSteps[i];
    vec3 hsl = rgbToHsl(rgb);
    if (st.w > 0.5) {
      hsl.x = mod(mod(st.x, 360.0) + 360.0, 360.0);
      hsl.y = clamp(0.5 + st.y / 200.0, 0.0, 1.0);
    } else {
      hsl.x = mod(mod(hsl.x + st.x, 360.0) + 360.0, 360.0);
      if (st.y < 0.0) hsl.y = max(0.0, hsl.y * (1.0 + st.y / 100.0));
      else if (st.y > 0.0 && hsl.y > 0.001) hsl.y = min(1.0, hsl.y + (1.0 - hsl.y) * (st.y / 100.0));
    }
    if (st.z < 0.0) hsl.z = max(0.0, hsl.z * (1.0 + st.z / 100.0));
    else if (st.z > 0.0) hsl.z = min(1.0, hsl.z + (1.0 - hsl.z) * (st.z / 100.0));
    rgb = hslToRgb(hsl);
  }
  outColor = vec4(rgb, tex.a);
}
`;

// 256-entry 1D LUT shader for Levels / Brightness / Contrast
export const LEVELS_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform sampler2D uLut;

void main() {
  vec4 tex = texture(uSrc, vUv);
  if (tex.a <= 0.002) {
    outColor = vec4(0.0);
    return;
  }
  float r = texture(uLut, vec2((tex.r * 255.0 + 0.5) / 256.0, 0.5)).r;
  float g = texture(uLut, vec2((tex.g * 255.0 + 0.5) / 256.0, 0.5)).r;
  float b = texture(uLut, vec2((tex.b * 255.0 + 0.5) / 256.0, 0.5)).r;
  outColor = vec4(r, g, b, tex.a);
}
`;

// Offsets are in top-left canvas coordinates, matching blurUtils.
export const BLUR_FRAG = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
uniform highp sampler2D uSrc;
uniform int uTaps;
uniform vec2 uCenter;
uniform vec3 uSamples[35];
uniform float uWeightSum;
uniform bool uMotion;

void main() {
  ivec2 size = textureSize(uSrc, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  p.y = size.y - 1 - p.y;
  vec2 rel = vec2(p) - uCenter;
  vec3 rgb = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 35; ++i) {
    if (i >= uTaps) break;
    vec3 tap = uSamples[i];
    // Round the displacement before adding the integer pixel to retain precision.
    vec2 offset = uMotion ? tap.xy : mat2(tap.x, tap.y, -tap.y, tap.x) * rel;
    ivec2 q = p + ivec2(floor(offset + 0.5));
    if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size))) continue;
    q.y = size.y - 1 - q.y;
    vec4 pixel = floor(texelFetch(uSrc, q, 0) * 255.0 + 0.5);
    float weight = pixel.a * tap.z;
    rgb += pixel.rgb * weight;
    alpha += weight;
  }
  // Off-canvas samples are transparent and still count in the denominator.
  float a = floor(alpha / uWeightSum + 0.5);
  outColor = a > 0.0 ? vec4(floor(rgb / alpha + 0.5), a) / 255.0 : vec4(0.0);
}
`;

// The renderer name is optional and may be masked by the browser.
export function isSoftwareRenderer(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  return /swiftshader|llvmpipe|softpipe|swrast|software|basic render driver|\bwarp\b/i.test(String(name));
}

export function blurTaps(cfg: BlurSettings): number {
  return cfg.mode === 'motion'
    ? Math.max(9, Math.min(35, Math.round(cfg.radius * 0.9) | 1))
    : Math.max(9, Math.min(25, Math.round(cfg.radius * 0.5) | 1));
}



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

// Pass 1: Directional Motion Blur + Chromatic Aberration (RGB Split)
export const PASS1_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uMotionDist;
uniform vec2 uMotionDir;
uniform float uChromaticPx;

vec4 sampleMotion(vec2 uv) {
  vec4 base = texture(uSrc, uv);
  if (uMotionDist <= 0.5) return base;
  vec4 acc = base;
  float wSum = 1.0;
  for (int i = 1; i <= 6; i++) {
    float frac = float(i) / 6.0;
    float w = 0.22 * (1.0 - frac * 0.65);
    vec2 off = uMotionDir * (frac * uMotionDist) * uTexel;
    acc += texture(uSrc, clamp(uv + off, vec2(0.0), vec2(1.0))) * w;
    acc += texture(uSrc, clamp(uv - off, vec2(0.0), vec2(1.0))) * w;
    wSum += 2.0 * w;
  }
  return acc / wSum;
}

void main() {
  vec4 c = sampleMotion(vUv);
  if (uChromaticPx >= 0.5 && c.a > 0.004) {
    float dx = uChromaticPx * uTexel.x;
    float r = sampleMotion(vec2(clamp(vUv.x - dx, 0.0, 1.0), vUv.y)).r;
    float b = sampleMotion(vec2(clamp(vUv.x + dx, 0.0, 1.0), vUv.y)).b;
    outColor = vec4(r, c.g, b, c.a);
  } else {
    outColor = c;
  }
}
`;

// Pass 2: Half-res bright-pass highlight extraction for Anime Bloom
export const BLOOM_EXTRACT_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform float uThreshold;

void main() {
  vec4 c = texture(uSrc, vUv);
  if (c.a <= 0.004) {
    outColor = vec4(0.0);
    return;
  }
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  if (lum <= uThreshold) {
    outColor = vec4(0.0);
  } else {
    float factor = clamp((lum - uThreshold) / max(0.004, 1.0 - uThreshold), 0.0, 1.0);
    outColor = vec4(c.rgb * factor, c.a);
  }
}
`;

// Pass 3 & 4: Separable 9-tap Gaussian Blur
export const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uStep;

void main() {
  const float W0 = 0.227027;
  const float W1 = 0.1945946;
  const float W2 = 0.1216216;
  const float W3 = 0.054054;
  const float W4 = 0.016216;
  vec4 acc = texture(uSrc, vUv) * W0;
  acc += texture(uSrc, clamp(vUv + uStep * 1.0, vec2(0.0), vec2(1.0))) * W1;
  acc += texture(uSrc, clamp(vUv - uStep * 1.0, vec2(0.0), vec2(1.0))) * W1;
  acc += texture(uSrc, clamp(vUv + uStep * 2.0, vec2(0.0), vec2(1.0))) * W2;
  acc += texture(uSrc, clamp(vUv - uStep * 2.0, vec2(0.0), vec2(1.0))) * W2;
  acc += texture(uSrc, clamp(vUv + uStep * 3.0, vec2(0.0), vec2(1.0))) * W3;
  acc += texture(uSrc, clamp(vUv - uStep * 3.0, vec2(0.0), vec2(1.0))) * W3;
  acc += texture(uSrc, clamp(vUv + uStep * 4.0, vec2(0.0), vec2(1.0))) * W4;
  acc += texture(uSrc, clamp(vUv - uStep * 4.0, vec2(0.0), vec2(1.0))) * W4;
  outColor = acc;
}
`;

// Pass 5: Final composite (Screen Bloom + Radial Vignette + Procedural Film Grain)
export const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uBase;
uniform sampler2D uBloom;
uniform float uBloomAlpha;
uniform float uVignette;
uniform float uGrain;
uniform vec2 uResolution;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 base = texture(uBase, vUv);
  vec3 col = base.rgb;

  // Screen-blend anime bloom
  if (uBloomAlpha > 0.001) {
    vec3 b = texture(uBloom, vUv).rgb * uBloomAlpha;
    col = 1.0 - (1.0 - col) * (1.0 - b);
  }

  // Cinematic radial vignette
  if (uVignette > 0.001) {
    vec2 centered = (vUv - 0.5) * 2.0;
    float d = length(centered) / 1.41421356;
    float vig = smoothstep(0.42, 1.0, d) * uVignette;
    col *= (1.0 - vig);
  }

  // Subtle overlay film grain
  if (uGrain > 0.001) {
    float n = hash12(floor(vUv * uResolution));
    vec3 overlayCol = mix(2.0 * col * n, 1.0 - 2.0 * (1.0 - col) * (1.0 - n), step(0.5, col));
    col = mix(col, overlayCol, uGrain);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), base.a);
}
`;

export interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

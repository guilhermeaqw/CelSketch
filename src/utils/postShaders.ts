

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

#ifdef GLITCH
precision highp int;
uniform vec4 uGlitch;
float cellNoise(int i,int seed){
  uint v=(uint(i+1)*0x9e3779b1u)^(uint(seed)*0x85ebca6bu);
  v=(v^(v>>16u))*0x7feb352du;
  v=(v^(v>>15u))*0x846ca68bu;
  return float(v^(v>>16u))/4294967296.0;
}
vec2 displace(vec2 uv){
  int mode=int(uGlitch.x), seed=int(uGlitch.w);
  bool vertical=mode==4;
  vec2 size=vec2(textureSize(uSrc,0));
  vec2 pos=clamp(vec2(uv.x,1.-uv.y)*size,vec2(.5),size-.5);
  float span=max(1.,floor(uGlitch.z/(mode==3?6.:mode==5?4.:1.)+.5));
  int i=int(floor((vertical?pos.x:pos.y)/span));
  float extent=vertical?size.y:size.x;
  float shift=min(extent-1.,floor(uGlitch.y+.5)),t=cellNoise(i,seed),d=0.;
  if(mode==2){
    float v=cellNoise(int(floor(pos.x/(span*3.)))+i*65537,seed);
    if(v<.23)d=shift*(v<.115?1.:-1.)*(.3+.7*t);
  }else if(mode==3)d=((i+seed)%2==1?1.:-1.)*shift*(.5+t*.5);
  else if(mode==4){
    if(t<.4)d=shift*(.15+.85*cellNoise(i,seed+23));
  }else if(mode==5)d=shift*(.75*sin(float(i)*.41+float(seed))+.25*sin(float(i)*.13+float(seed)*3.));
  else if(t<.28)d=shift*(t<.14?-1.:1.)*(.2+.8*cellNoise(i,seed+17));
  d=floor(d+.5);
  float src=(vertical?pos.y:pos.x)-d;
  if(src>=0. && src<extent)pos-=vertical?vec2(0.,d):vec2(d,0.);
  return vec2(pos.x/size.x,1.-pos.y/size.y);
}
#endif

vec4 sampleMotion(vec2 uv) {
#ifdef GLITCH
  uv=displace(uv);
#endif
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

import { getGraphicsPreference } from './graphicsPreference';
import type { HsvAdjustment } from './hsvUtils';
import type { BlurSettings } from './blurUtils';
import { VERT_SRC, HSL_FRAG, LEVELS_FRAG, BLUR_FRAG, isSoftwareRenderer, blurTaps } from './filterShaders';

class WebGLFilterEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private contextLost = false;
  private vao: WebGLVertexArrayObject | null = null;
  private srcTex: WebGLTexture | null = null;
  private srcSize: { width:number; height:number } | null = null;
  private lutTex: WebGLTexture | null = null;
  private progHsl: WebGLProgram | null = null;
  private progLevels: WebGLProgram | null = null;
  private progBlur: WebGLProgram | null = null;
  private ready = false;

  private maxSize = 0;
  private needsInit = true;
  private strictContext = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.ready = false;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.needsInit = true;
    });
  }

  private compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('WebGLFilterEngine shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private link(gl: WebGL2RenderingContext, frag: string): WebGLProgram | null {
    const vs = this.compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, frag);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    if (!p) return null;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('WebGLFilterEngine link error:', gl.getProgramInfoLog(p));
      gl.deleteProgram(p);
      return null;
    }
    return p;
  }

  private makeTex(gl: WebGL2RenderingContext, linear: boolean): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const filt = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    return tex;
  }

  private init(strict: boolean) {
    this.ready = false;
    this.gl = null;
    this.needsInit = false;
    this.strictContext = strict;
    try {
      const gl = this.canvas.getContext('webgl2', {
        failIfMajorPerformanceCaveat: strict,
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true
      });
      if (!gl) return;
      this.gl = gl;
      if (isSoftwareRenderer(gl)) return;
      this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      this.vao = gl.createVertexArray();
      this.srcTex = this.makeTex(gl, true);
      this.srcSize = null;
      this.lutTex = this.makeTex(gl, false);
      this.progHsl = this.link(gl, HSL_FRAG);
      this.progLevels = this.link(gl, LEVELS_FRAG);
      this.progBlur = this.link(gl, BLUR_FRAG);
      this.ready = Boolean(
        this.vao && this.srcTex && this.lutTex && this.progHsl && this.progLevels && this.progBlur
      );
    } catch {
      this.ready = false;
    }
  }

  public isAvailable(): boolean {
    const mode = getGraphicsPreference();
    if (mode === 'cpu' || this.contextLost) return false;
    // Try the browser's strict check first, including explicit GPU requests.
    if (this.needsInit) this.init(true);
    if (mode === 'gpu' && this.strictContext && !this.gl) this.init(false);
    if (mode !== 'gpu' && !this.strictContext) return false;
    return this.ready && !!this.gl && !this.gl.isContextLost();
  }

  private uploadSource(src: HTMLCanvasElement | HTMLImageElement, w: number, h: number) {
    const gl = this.gl!;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    if (this.srcSize?.width === w && this.srcSize?.height === h) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      this.srcSize = { width: w, height: h };
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private blitToDst(dst: HTMLCanvasElement, w: number, h: number): boolean {
    // Keep the destination intact for the existing CPU path on failed draws.
    const gl = this.gl!;
    if (gl.isContextLost() || gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h ||
        gl.getError() !== gl.NO_ERROR) return false;
    if (dst.width !== w || dst.height !== h) {
      dst.width = w;
      dst.height = h;
    }
    const ctx = dst.getContext('2d');
    if (!ctx) return false;
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(this.canvas, 0, 0);
    } finally {
      ctx.restore();
    }
    return true;
  }

  public applyHsl(src: HTMLCanvasElement | HTMLImageElement, dst: HTMLCanvasElement, steps: HsvAdjustment[]): boolean {
    if (!this.isAvailable()) return false;
    const w = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
    const h = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
    if (w <= 0 || h <= 0 || w > this.maxSize || h > this.maxSize) return false;
    const gl = this.gl!;
    this.uploadSource(src, w, h);
    gl.useProgram(this.progHsl!);
    gl.uniform1i(gl.getUniformLocation(this.progHsl!, 'uSrc'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progHsl!, 'uCount'), steps.length);
    const flat = new Float32Array(8 * 4);
    for (let i = 0; i < steps.length; i++) {
      flat[i * 4] = steps[i].h;
      flat[i * 4 + 1] = steps[i].s;
      flat[i * 4 + 2] = steps[i].v;
      flat[i * 4 + 3] = steps[i].colorize ? 1 : 0;
    }
    gl.uniform4fv(gl.getUniformLocation(this.progHsl!, 'uSteps'), flat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.blitToDst(dst, w, h);
  }

  public applyLevels(src: HTMLCanvasElement | HTMLImageElement, dst: HTMLCanvasElement, lut: Uint8Array): boolean {
    if (!this.isAvailable()) return false;
    const w = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
    const h = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
    if (w <= 0 || h <= 0 || w > this.maxSize || h > this.maxSize) return false;
    const gl = this.gl!;
    this.uploadSource(src, w, h);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 1, 0, gl.RED, gl.UNSIGNED_BYTE, lut);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    gl.useProgram(this.progLevels!);
    gl.uniform1i(gl.getUniformLocation(this.progLevels!, 'uSrc'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progLevels!, 'uLut'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.blitToDst(dst, w, h);
  }

  public applyBlur(src: HTMLCanvasElement, dst: HTMLCanvasElement, cfg: BlurSettings): boolean {
    if (!this.isAvailable()) return false;
    const w = src.width;
    const h = src.height;
    if (w <= 0 || h <= 0 || w > this.maxSize || h > this.maxSize) return false;
    const gl = this.gl!;
    this.uploadSource(src, w, h);

    const motion = cfg.mode === 'motion';
    const taps = blurTaps(cfg);
    const samples = new Float32Array(taps * 3);
    const radius = Math.max(1, Math.min(motion ? 100 : 80, cfg.radius));
    const rad = ((cfg.angle || 0) * Math.PI) / 180;
    const dx = Math.cos(rad), dy = Math.sin(rad);
    const spin = radius / 100 * 0.42;
    const zoom = radius / 100 * 0.24;
    let weightSum = 0;
    // Match the CPU's Float32 tables once per draw, not per fragment.
    for (let i = 0; i < taps; i++) {
      const u = i / (taps - 1);
      let weight = 1;
      if (motion) {
        const both = cfg.direction !== 'forward' && cfg.direction !== 'backward';
        const t = both ? (u - 0.5) * 2 : cfg.direction === 'forward' ? u : -u;
        weight = 1 - Math.abs(t) * (both ? 0.55 : 0.65);
        samples[i * 3] = Math.round(Math.fround(-dx * (t * radius)));
        samples[i * 3 + 1] = Math.round(Math.fround(-dy * (t * radius)));
      } else if (cfg.radialStyle === 'spin') {
        const angle = (u - 0.5) * spin;
        samples[i * 3] = Math.fround(Math.cos(angle)) - 1;
        samples[i * 3 + 1] = Math.sin(angle);
      } else {
        samples[i * 3] = Math.fround(1 - u * zoom) - 1;
      }
      samples[i * 3 + 2] = weight;
      weightSum += weight;
    }
    const program = this.progBlur!;
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, 'uSrc'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uMotion'), Number(motion));
    gl.uniform2f(gl.getUniformLocation(program, 'uCenter'), (cfg.centerX ?? 0.5) * w, (cfg.centerY ?? 0.5) * h);
    gl.uniform1i(gl.getUniformLocation(program, 'uTaps'), taps);
    gl.uniform3fv(gl.getUniformLocation(program, 'uSamples[0]'), samples);
    gl.uniform1f(gl.getUniformLocation(program, 'uWeightSum'), weightSum);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.blitToDst(dst, w, h);
  }
}

let sharedEngine: WebGLFilterEngine | undefined;

// Heuristic work units: one LUT lookup per pixel, weighted for HSL steps
// and blur samples. Each invocation runs on one path only.
const HYBRID_THRESHOLD = 512 * 512;

function tryFilter(
  src: HTMLCanvasElement | HTMLImageElement,
  workPerPixel: number,
  apply: (engine: WebGLFilterEngine) => boolean
): boolean {
  if (getGraphicsPreference() === 'cpu' || typeof document === 'undefined') return false;
  try {
    if (getGraphicsPreference() === 'hybrid') {
      const pixels = src instanceof HTMLImageElement
        ? src.naturalWidth * src.naturalHeight
        : src.width * src.height;
      if (pixels * workPerPixel < HYBRID_THRESHOLD) return false;
    }
    return apply(sharedEngine ??= new WebGLFilterEngine());
  } catch {
    // Uploads and canvas copies can also throw instead of setting a GL error.
    return false;
  }
}

export function applyHslWebGL(src: HTMLCanvasElement | HTMLImageElement, dst: HTMLCanvasElement, steps: HsvAdjustment[]): boolean {
  if (!steps.length || steps.length > 8) return false;
  return tryFilter(src, 4 * steps.length, engine => engine.applyHsl(src, dst, steps));
}

export function applyLevelsWebGL(src: HTMLCanvasElement | HTMLImageElement, dst: HTMLCanvasElement, lut: Uint8Array): boolean {
  return tryFilter(src, 1, engine => engine.applyLevels(src, dst, lut));
}

export function applyBlurWebGL(src: HTMLCanvasElement, dst: HTMLCanvasElement, cfg: BlurSettings): boolean {
  if (cfg.mode === 'gaussian') return false;
  return tryFilter(src, blurTaps(cfg), engine => engine.applyBlur(src, dst, cfg));
}

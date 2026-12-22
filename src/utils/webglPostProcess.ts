import { softwareVignetteRegion } from './softwareVignette';
import { copyBackRegion } from './regionPreserve';
import { isSoftwareRenderer } from './filterShaders';
import { uploadSource } from './uploadSource';
import { PostRegion, type PostUpdate } from '../tiles/postRegion';
import type { PostProcessSettings } from '../types/harmony';
import { VERT_SRC, PASS1_FRAG, BLOOM_EXTRACT_FRAG, BLUR_FRAG, COMPOSITE_FRAG, type FboTarget } from './postShaders';
class WebGLPostProcessor {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private contextLost = false;
  public software = false;
  private vao: WebGLVertexArrayObject | null = null;
  private srcTex: WebGLTexture | null = null;
  private progPass1: WebGLProgram | null = null;
  private progExtract: WebGLProgram | null = null;
  private progBlur: WebGLProgram | null = null;
  private progComposite: WebGLProgram | null = null;
  private fboBase: FboTarget | null = null;
  private fboHalfA: FboTarget | null = null;
  private fboHalfB: FboTarget | null = null;
  private region = new PostRegion();
  private locations = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private uniform(program: WebGLProgram, name: string) {
    let cache = this.locations.get(program);
    if (!cache) this.locations.set(program, cache = new Map());
    if (!cache.has(name)) cache.set(name, this.gl!.getUniformLocation(program, name));
    return cache.get(name) ?? null;
  }
  private ready = false;
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.region.reset();
      this.contextLost = true;
      this.ready = false;
      this.fboBase = null;
      this.fboHalfA = null;
      this.fboHalfB = null;
      this.srcTex = null;
      this.vao = null;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.init();
    });
    this.init();
  }
  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('WebGL2 shader compile error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }
  private createProgram(gl: WebGL2RenderingContext, fragSrc: string): WebGLProgram | null {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('WebGL2 program link error:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }
  private createTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }
  private ensureFbo(slot: 'base' | 'halfA' | 'halfB', w: number, h: number): FboTarget | null {
    const gl = this.gl;
    if (!gl) return null;
    const key = slot === 'base' ? 'fboBase' : slot === 'halfA' ? 'fboHalfA' : 'fboHalfB';
    const existing = this[key];
    if (existing && existing.w === w && existing.h === h) return existing;
    if (existing) {
      this[key] = null;
      gl.deleteFramebuffer(existing.fbo);
      gl.deleteTexture(existing.tex);
    }
    const tex = this.createTexture(gl);
    if (!tex) return null;
    const fbo = gl.createFramebuffer();
    try {
      if (!fbo) return null;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
      return this[key] = { fbo, tex, w, h };
    } catch {
      return null;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!this[key]) {
        if (fbo) gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
      }
    }
  }
  private init() {
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true
      });
      if (!gl) return;
      this.gl = gl;
      this.software = !!gl.getExtension && isSoftwareRenderer(gl);
      this.fboBase = null;
      this.fboHalfA = null;
      this.fboHalfB = null;
      this.vao = gl.createVertexArray();
      this.srcTex = this.createTexture(gl);
      this.progPass1 = this.createProgram(gl, PASS1_FRAG);
      this.progExtract = this.createProgram(gl, BLOOM_EXTRACT_FRAG);
      this.progBlur = this.createProgram(gl, BLUR_FRAG);
      this.progComposite = this.createProgram(gl, COMPOSITE_FRAG);
      // Linked samplers default to unit 0. Only bloom needs a different unit.
      // init runs again after context restoration, before any draw.
      if (this.progComposite) {
        gl.useProgram(this.progComposite);
        gl.uniform1i(this.uniform(this.progComposite, 'uBloom'), 1);
      }
      this.ready = Boolean(
        this.vao &&
          this.srcTex &&
          this.progPass1 &&
          this.progExtract &&
          this.progBlur &&
          this.progComposite
      );
    } catch {
      this.ready = false;
    }
  }
  private release(slot: 'fboBase'|'fboHalfA'|'fboHalfB') {
    const old = this[slot];
    if (!old || !this.gl) return;
    this.gl.deleteFramebuffer(old.fbo);
    this.gl.deleteTexture(old.tex);
    this[slot] = null;
  }
  public isAvailable(): boolean {
    return this.ready && !this.contextLost && Boolean(this.gl);
  }
  public apply(targetCanvas: HTMLCanvasElement, pp: PostProcessSettings, update?:PostUpdate): boolean {
    if (!this.isAvailable() || !this.gl || this.gl.isContextLost() || !this.srcTex || !this.vao) return false;
    const gl = this.gl;
    const w = targetCanvas.width;
    const h = targetCanvas.height;
    if (w <= 0 || h <= 0) return false;
    if (this.software && softwareVignetteRegion(targetCanvas, pp, update?.write)) {
      this.region.reset();
      return true;
    }
    if (this.canvas.width !== w || this.canvas.height !== h) this.region.reset();
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    const motion = Math.min(28, pp.motionBlur || 0);
    const chromatic = Math.min(24, pp.chromaticAberration || 0);
    // Identity pass can sample the upload directly, saving one full-size RGBA target.
    const offsets = motion > 0.5 || chromatic >= 0.5;
    if (!offsets) this.release('fboBase');
    if (!(pp.bloomIntensity > 0.1)) {
      this.release('fboHalfA');
      this.release('fboHalfB');
    }
    const baseFbo = offsets ? this.ensureFbo('base', w, h) : null;
    if (offsets && !baseFbo) return false;
    const baseTex = baseFbo?.tex ?? this.srcTex;
    // Upload 2D canvas directly to GPU texture (flipped vertically for WebGL convention)
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    const dirty = this.region.begin(gl,w,h,pp,update);
    try {
      uploadSource(gl,targetCanvas,dirty,this.srcTex);
      if (baseFbo) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, baseFbo.fbo);
        gl.viewport(0, 0, w, h);
        gl.useProgram(this.progPass1!);
        gl.uniform1f(this.uniform(this.progPass1!, 'uMotionDist'), motion);
        gl.uniform1f(this.uniform(this.progPass1!, 'uChromaticPx'), chromatic);
        gl.uniform2f(this.uniform(this.progPass1!, 'uTexel'), 1 / w, 1 / h);
        if (motion > 0.5) {
          const rad = ((pp.motionBlurAngle || 0) * Math.PI) / 180;
          gl.uniform2f(this.uniform(this.progPass1!, 'uMotionDir'), Math.cos(rad), -Math.sin(rad));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      const bloomAlpha = Math.max(0, Math.min(1, (pp.bloomIntensity || 0) / 100));
      let bloomTex: WebGLTexture = baseTex;
      if (bloomAlpha > 0.001) {
        const bw = Math.max(2, Math.round(w * 0.5));
        const bh = Math.max(2, Math.round(h * 0.5));
        const halfA = this.ensureFbo('halfA', bw, bh);
        const halfB = this.ensureFbo('halfB', bw, bh);
        if (!halfA || !halfB) return false;
        {
          // Extract highlights
          gl.bindFramebuffer(gl.FRAMEBUFFER, halfA.fbo);
          gl.viewport(0, 0, bw, bh);
          this.region.set(gl,w,h,true);
          gl.useProgram(this.progExtract!);
          gl.bindTexture(gl.TEXTURE_2D, baseTex);
          gl.uniform1f(
            this.uniform(this.progExtract!, 'uThreshold'),
            Math.max(60, Math.min(250, pp.bloomThreshold ?? 175)) / 255
          );
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          // Two separable passes for smooth wide glow
          const radius = Math.max(2, Math.min(36, (pp.bloomRadius || 14) * 0.5));
          const stepScale = radius / 4.0;
          gl.useProgram(this.progBlur!);
          const uStep = this.uniform(this.progBlur!, 'uStep');
          for (let pass = 0; pass < 2; pass++) {
            const mul = pass === 0 ? stepScale : stepScale * 0.65;
            // Horizontal: halfA -> halfB
            gl.bindFramebuffer(gl.FRAMEBUFFER, halfB.fbo);
            gl.bindTexture(gl.TEXTURE_2D, halfA.tex);
            gl.uniform2f(uStep, mul / bw, 0);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            // Vertical: halfB -> halfA
            gl.bindFramebuffer(gl.FRAMEBUFFER, halfA.fbo);
            gl.bindTexture(gl.TEXTURE_2D, halfB.tex);
            gl.uniform2f(uStep, 0, mul / bh);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
          bloomTex = halfA.tex;
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      this.region.set(gl,w,h,false,true);
      gl.useProgram(this.progComposite!);
      gl.bindTexture(gl.TEXTURE_2D, baseTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomTex);
      gl.uniform1f(this.uniform(this.progComposite!, 'uBloomAlpha'), bloomAlpha);
      gl.uniform1f(
        this.uniform(this.progComposite!, 'uVignette'),
        Math.max(0, Math.min(0.92, ((pp.vignette || 0) / 100) * 0.85))
      );
      gl.uniform1f(
        this.uniform(this.progComposite!, 'uGrain'),
        Math.max(0, Math.min(0.45, ((pp.filmGrain || 0) / 100) * 0.55))
      );
      gl.uniform2f(this.uniform(this.progComposite!, 'uResolution'), w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) return false;
      // Regional pass copies only its output rect: inside the scissor
      // it is the new result, in the ring the preserved framebuffer
      // still holds the previous processed pixels.
      if (!copyBackRegion(targetCanvas, this.canvas,
        this.region.output && update?.write ? update.write : undefined)) return false;
      this.region.commit(update);
      return true;
    } finally { this.region.end(gl); }
  }
}
let shared: WebGLPostProcessor | undefined;
function processor() {
  if (typeof document !== 'undefined') return shared ??= new WebGLPostProcessor();
}
export function applyPostProcessWebGL(canvas: HTMLCanvasElement, pp: PostProcessSettings, update?:PostUpdate) {
  if(pp.focusBlur)return false;
  return processor()?.apply(canvas, pp, update) ?? false;
}
export function isWebGLPostProcessAvailable() {
  return processor()?.isAvailable() ?? false;
}
export function softwarePostActive() { return shared?.software === true && shared.isAvailable(); }

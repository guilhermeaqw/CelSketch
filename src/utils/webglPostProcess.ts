import {createSort} from './sortShader';
import {canShade,createCreative} from './creativeShader';
import {createProgram} from './postProgram';
import { softwareVignetteRegion } from './softwareVignette';
import { copyBackRegion } from './regionPreserve';
import { isSoftwareRenderer } from './filterShaders';
import { uploadSource } from './uploadSource';
import { PostRegion, type PostUpdate } from '../tiles/postRegion';
import type { PostProcessSettings } from '../types/harmony';
import { PASS1_FRAG, BLOOM_EXTRACT_FRAG, BLUR_FRAG, COMPOSITE_FRAG, type FboTarget } from './postShaders';
class WebGLPostProcessor {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private contextLost = false;
  public software = false;
  private vao: WebGLVertexArrayObject | null = null;
  private srcTex: WebGLTexture | null = null;
  private sort?:ReturnType<typeof createSort>;
  private creative?:ReturnType<typeof createCreative>;
  private glitchProgram?: WebGLProgram|null;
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
      this.sort=this.creative=this.glitchProgram=undefined;
      this.progPass1 = createProgram(gl, PASS1_FRAG);
      this.progExtract = createProgram(gl, BLOOM_EXTRACT_FRAG);
      this.progBlur = createProgram(gl, BLUR_FRAG);
      this.progComposite = createProgram(gl, COMPOSITE_FRAG);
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
  public apply(targetCanvas: HTMLCanvasElement, pp: PostProcessSettings, update?:PostUpdate, step?:{reuse:boolean; intermediate:boolean}): boolean {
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
    const glitch=(pp.glitchShift??0)>0;
    if(glitch && this.glitchProgram===undefined)
      this.glitchProgram=createProgram(gl,PASS1_FRAG.replace('#version 300 es','#version 300 es\n#define GLITCH'));
    const pass=glitch?this.glitchProgram:this.progPass1;
    if(!pass)return false;
    const offsets = glitch || motion > 0.5 || chromatic >= 0.5;
    if (!offsets && !step) this.release('fboBase');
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
      if(!step?.reuse)uploadSource(gl,targetCanvas,dirty,this.srcTex);
      if (baseFbo) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, baseFbo.fbo);
        gl.viewport(0, 0, w, h);
        gl.useProgram(pass);
        if(glitch)gl.uniform4f(this.uniform(pass,'uGlitch'),pp.glitchPattern??1,pp.glitchShift!,pp.glitchSize??32,pp.glitchSeed??1);
        gl.uniform1f(this.uniform(pass, 'uMotionDist'), motion);
        gl.uniform1f(this.uniform(pass, 'uChromaticPx'), chromatic);
        gl.uniform2f(this.uniform(pass, 'uTexel'), 1 / w, 1 / h);
        if (motion > 0.5) {
          const rad = ((pp.motionBlurAngle || 0) * Math.PI) / 180;
          gl.uniform2f(this.uniform(pass, 'uMotionDir'), Math.cos(rad), -Math.sin(rad));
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
      gl.bindTexture(gl.TEXTURE_2D, baseTex);
      if(pp.creativeStyle===4){
        if(this.sort===undefined)this.sort=createSort(gl);
        if(!this.sort)return false;
        this.sort(pp,w,h,this.region.output);
      }else if(pp.creativeStyle){
        if(this.creative===undefined)this.creative=createCreative(gl);
        if(!this.creative)return false;
        this.creative(pp);
      }else{
      gl.useProgram(this.progComposite!);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomTex);
      gl.uniform1f(this.uniform(this.progComposite!, 'uBloomAlpha'), bloomAlpha);
      gl.uniform1f(this.uniform(this.progComposite!, 'uVignette'),Math.max(0, Math.min(0.92, ((pp.vignette || 0) / 100) * 0.85)));
      gl.uniform1f(this.uniform(this.progComposite!, 'uGrain'),Math.max(0, Math.min(0.45, ((pp.filmGrain || 0) / 100) * 0.55)));
      gl.uniform2f(this.uniform(this.progComposite!, 'uResolution'), w, h);
      }
      if(pp.creativeStyle!==4)gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) return false;
      if(step?.intermediate){
        // Opaque stack only. Preserve the exact RGBA8 output of each shader.
        const r=this.region.output??{x:0,y:0,width:w,height:h};
        const y=h-r.y-r.height;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D,this.srcTex);
        gl.copyTexSubImage2D(gl.TEXTURE_2D,0,r.x,y,r.x,y,r.width,r.height);
        return gl.getError()===gl.NO_ERROR && !gl.isContextLost();
      }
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
  if((pp.creativeStyle && !canShade(pp)) || pp.focusBlur || (pp.glitchShift && pp.motionBlur>.5) || (update?.isolated && processor()?.software))return false;
  return processor()?.apply(canvas, pp, update) ?? false;
}
export function isWebGLPostProcessAvailable() {
  return processor()?.isAvailable() ?? false;
}
export function softwarePostActive() { return shared?.software === true && shared.isAvailable(); }
export function postChain(canvas:HTMLCanvasElement,passes:{post:PostProcessSettings;write?:PostUpdate['write']}[]){
  const gpu=processor();
  if(!gpu?.isAvailable()||gpu.software)return false;
  return passes.every(({post,write},i)=>gpu.apply(canvas,post,{isolated:true,write,revision:{}},
    {reuse:i>0,intermediate:i+1<passes.length}));
}

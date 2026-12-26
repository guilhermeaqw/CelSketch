import {creativeReach} from '../utils/creativePost';
import type { PostProcessSettings } from '../types/harmony';
import type { Rect } from './grid';

// dirty: changed source pixels (GPU upload + scissor bounds expand it by
// the sampling halo). write: exact output rectangle for the CPU regional
// pass, whose source must be valid one halo beyond it. cpuOnly skips the
// GPU pass, whose preserved framebuffer belongs to a different surface.
export type PostUpdate = {
  // Isolated adjustment pass. Upload a fresh sampling ring and copy back
  // only the requested output, independent of any previous framebuffer.
  isolated?: boolean;
  previous?: object; revision: object; dirty?: Rect; write?: Rect; cpuOnly?: boolean;
};

// The preserved default framebuffer belongs to exactly one successful GPU pass.
// Intermediate bloom buffers are scratch. Refresh the entire sampling halo
// around the output region even if a different area changed last time.
export class PostRegion {
  private revision?: object;
  private bounds?: Rect;
  private work?: Rect;

  reset() {
    this.revision = this.bounds = this.work = undefined;
  }

  // Scissored output rectangle of the current pass, if regional.
  get output(): Rect | undefined {
    return this.bounds;
  }

  begin(gl: WebGL2RenderingContext, w:number, h:number, pp: PostProcessSettings, update?:PostUpdate) {
    const valid = this.revision && this.revision === update?.previous;
    this.reset();
    const dirty = update?.dirty;
    const isolated=update?.isolated && update.write;
    if (!isolated && (!valid || !dirty || !gl.getContextAttributes()?.preserveDrawingBuffer)) return;
    const radius = Math.max(2,Math.min(36,(pp.bloomRadius || 14)*0.5));
    const spread = pp.bloomIntensity > 0 ? Math.ceil(3.3*radius)+14 : 0;
    const margin = (pp.creativeStyle?creativeReach(pp):0) + Math.ceil(pp.glitchShift||0) + spread + Math.ceil(Math.min(28,Math.abs(pp.motionBlur || 0)) +
      Math.min(24,Math.abs(pp.chromaticAberration || 0))) + 4;
    const expand = (r:Rect, pad:number) => {
      const x = Math.max(0,r.x-pad), y = Math.max(0,r.y-pad);
      return { x,y,width:Math.min(w,r.x+r.width+pad)-x,height:Math.min(h,r.y+r.height+pad)-y };
    };
    if(isolated){
      this.bounds=isolated;
      this.work=expand(isolated,margin);
      gl.enable(gl.SCISSOR_TEST);
      this.set(gl,w,h);
      return this.work;
    }
    const out = expand(dirty!,margin);
    if (!(out.width*out.height < w*h*.75)) return;
    this.bounds = out;
    this.work = expand(out,margin);
    gl.enable(gl.SCISSOR_TEST);
    this.set(gl,w,h);
    return dirty;
  }

  set(gl: WebGL2RenderingContext, w:number, h:number, half=false, final=false) {
    const r = final ? this.bounds : this.work;
    if (!r) return;
    const scale = half ? .5 : 1;
    const pad = half ? 2 : 0;
    const x = Math.floor(r.x*scale)-pad, y = Math.floor((h-r.y-r.height)*scale)-pad;
    gl.scissor(x,y,Math.ceil((r.x+r.width)*scale)+pad-x,Math.ceil((h-r.y)*scale)+pad-y);
  }

  end(gl:WebGL2RenderingContext) {
    if (this.bounds) gl.disable(gl.SCISSOR_TEST);
    this.bounds = this.work = undefined;
  }

  commit(update?:PostUpdate) {
    this.revision = update?.revision;
  }
}

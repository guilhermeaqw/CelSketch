import type { DrawingLayer } from '../src/types/harmony';
import { createGpuComposition, drawCanvasRegion } from '../src/tiles/gpuComposition';
import { renderStroke } from '../src/utils/strokePainter';
import { getEffectiveFrameStrokes } from '../src/utils/frameIndex';

// Only ordinary drawing rows from the same subset as the tile oracle.
export function compareGpu(stack: DrawingLayer[], frame: number, w: number, h: number) {
  function surface() {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }
  const output = surface();
  const gl = output.getContext('webgl2', { premultipliedAlpha:true, antialias:false,
    depth:false, stencil:false, preserveDrawingBuffer:true });
  if (!gl) throw Error('WebGL unavailable');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const engine = createGpuComposition(gl);
  const direct = surface().getContext('2d')!;
  const dest = surface().getContext('2d')!;
  const selected = stack.filter(l => l.visible && l.opacity && getEffectiveFrameStrokes(l,frame).length)
    .slice(0, Math.max(1,Math.floor(32_000_000/(w*h)))).reverse();
  const layers = selected.map(l => {
    const ctx = surface().getContext('2d')!;
    for (const stroke of getEffectiveFrameStrokes(l,frame)) renderStroke(ctx,stroke);
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    return {ctx,texture,alpha:l.opacity};
  });
  try {
    drawCanvasRegion(direct,layers);
    const start = performance.now();
    engine.draw(layers,'all');
    dest.drawImage(output,0,0);
    const b = dest.getImageData(0,0,w,h).data;
    const uploadAndReadMs = performance.now()-start;
    if (gl.isContextLost() || gl.getError() || dest.isContextLost() || direct.isContextLost())
      throw Error('Invalid graphics context');
    const a = direct.getImageData(0,0,w,h).data;
    let changed=0, max=0, painted=0;
    for(let i=0;i<a.length;i+=4) {
      if(a[i+3]) painted++;
      let error=0;
      for(let j=0;j<4;j++) error=Math.max(error,Math.abs(a[i+j]-b[i+j]));
      if(error) changed++;
      max=Math.max(max,error);
    }
    if(!painted) throw Error('Empty GPU comparison');
    const reread = dest.getImageData(0,0,w,h).data;
    const control = direct.getImageData(0,0,w,h).data;
    let repeatedDiff = 0, controlDrift = 0;
    for(let i=0;i<a.length;i++) {
      if (reread[i] !== control[i]) repeatedDiff++;
      if (a[i] !== control[i]) controlDrift++;
    }
    const loss = gl.getExtension('WEBGL_lose_context');
    if (loss) {
      loss.loseContext();
      if (!gl.isContextLost()) throw Error('Context loss not detected');
      const recovery = surface().getContext('2d')!;
      drawCanvasRegion(recovery,layers);
      if (recovery.getImageData(0,0,w,h).data.some((v,i)=>v!==a[i])) throw Error('Canvas recovery mismatch');
      recovery.canvas.width = 0;
    }
    return {renderer, repeatedDiff, controlDrift, recovered: !!loss,layers: layers.length,painted,uploadAndReadMs,changed,max};
  } finally {
    for (const l of layers) { if (!gl.isContextLost()) gl.deleteTexture(l.texture); l.ctx.canvas.width=0; }
    if (!gl.isContextLost()) engine.dispose();
    output.width=dest.canvas.width=direct.canvas.width=0;
  }
}

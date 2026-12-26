import type { Rect } from '../tiles/grid';

// The caller owns this texture and validates the previous revision. The
// source is the unfiltered composition, so only changed input pixels matter.
const allocated = new WeakMap<WebGLTexture, { width:number; height:number }>();
export function uploadSource(gl: WebGL2RenderingContext, source: HTMLCanvasElement, dirty?: Rect, tex?: WebGLTexture | null) {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  try {
    if (dirty && tex && (allocated.get(tex)?.width!==source.width || allocated.get(tex)?.height!==source.height)) dirty=undefined;
    if (!dirty) {
      // texImage2D reallocates the 16MB (2000x2000) storage every post
      // frame; once allocated at this size, sub-image upload reuses it.
      const prior = tex ? allocated.get(tex) : undefined;
      if (prior && prior.width === source.width && prior.height === source.height) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        if (tex) allocated.set(tex, { width: source.width, height: source.height });
      }
      return;
    }
    const {x,y,width,height} = dirty;
    const bottom = source.height-y-height;
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,bottom);
    gl.texSubImage2D(gl.TEXTURE_2D,0,x,bottom,width,height,gl.RGBA,gl.UNSIGNED_BYTE,source);
  } finally {
    if (dirty) {
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS,0);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,0);
  }
}

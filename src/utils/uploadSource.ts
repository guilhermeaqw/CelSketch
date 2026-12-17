import type { Rect } from '../tiles/grid';

// The caller owns this texture and validates the previous revision. The
// source is the unfiltered composition, so only changed input pixels matter.
export function uploadSource(gl: WebGL2RenderingContext, source: HTMLCanvasElement, dirty?: Rect) {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  try {
    if (!dirty) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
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

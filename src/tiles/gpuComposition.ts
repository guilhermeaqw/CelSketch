type Plane = { ctx: CanvasRenderingContext2D; texture: WebGLTexture; alpha: number };
type Region = { x: number; y: number; width: number; height: number };

type Source = Pick<Plane, 'ctx' | 'alpha'>;

// Dedicated, preserved, identity-transform 2D target with default drawing state.
// Pass no region on first draw, resize, stack/opacity change or invalidation.
// Integer bounds in document pixels. No texture mirror or intermediate canvas.
export function drawCanvasRegion(dest: CanvasRenderingContext2D, layers: readonly Source[], region?: Region) {
  const { x, y, width, height } = region ?? {
    x: 0, y: 0, width: dest.canvas.width, height: dest.canvas.height
  };
  if (width <= 0 || height <= 0) return;
  dest.save();
  try {
    dest.globalCompositeOperation = 'source-over';
    dest.clearRect(x, y, width, height);
    for (const layer of layers) {
      if (layer.alpha === 0) continue;
      dest.globalAlpha = layer.alpha;
      dest.drawImage(layer.ctx.canvas, x, y, width, height, x, y, width, height);
    }
  } finally {
    dest.restore();
  }
}

// Experimental. Caller owns a dedicated preserved context and matching RGBA8
// textures. Initialize with 'all' after allocation, resize or context replacement.
// A region requires unchanged stack, opacity and pixels outside that rectangle.
export function createGpuComposition(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) throw Error("No GL program");
  function attach(type: number, text: string) {
    const shader = gl.createShader(type);
    if (!shader) { gl.deleteProgram(program); throw Error('No GL shader'); }
    gl.shaderSource(shader, '#version 300 es\n' + text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      throw Error(message ?? 'Shader failure');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, `
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(2.0 * p - 1.0, 0.0, 1.0);
    }`);
  attach(gl.FRAGMENT_SHADER, `
    precision highp float;
    uniform highp sampler2D source;
    uniform float opacity;
    out vec4 color;
    void main() {
      color = texelFetch(source, ivec2(int(gl_FragCoord.x), textureSize(source, 0).y - 1 - int(gl_FragCoord.y)), 0) * opacity;
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(message ?? 'Link failure');
  }
  gl.useProgram(program);
  const opacity = gl.getUniformLocation(program, 'opacity');
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DITHER);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

  function draw(layers: readonly Plane[], dirty: 'all' | number, region?: Region) {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    gl.viewport(0, 0, w, h);
    const partial = dirty !== 'all' && dirty >= 0 && region;
    const { x, y, width, height } = partial || { x: 0, y: 0, width: w, height: h };
    const bottom = h - y - height;
    if (width <= 0 || height <= 0) return;
    if (partial) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x, bottom, width, height);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    }
    try {
      gl.clear(gl.COLOR_BUFFER_BIT);
      let lastOpacity = -1;
      for (let i = 0; i < layers.length; i++) {
        const layer = layers[i];
        const upload = dirty === i || dirty === 'all';
        if (!upload && !layer.alpha) continue;
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        // Keep uploads in Canvas coordinates. Flip only when sampling.
        if (upload) {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height,
            gl.RGBA, gl.UNSIGNED_BYTE, layer.ctx.canvas);
        }
        if (!layer.alpha) continue;
        // Match Canvas globalAlpha before unpremultiplication amplifies rounding.
        const value = Math.round(layer.alpha * 255) / 255;
        if (value !== lastOpacity) {
          gl.uniform1f(opacity, value);
          lastOpacity = value;
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    } finally {
      if (partial) {
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        gl.disable(gl.SCISSOR_TEST);
      }
    }
  }
  return { draw, dispose: () => {
    gl.useProgram(null);
    gl.deleteProgram(program);
  } };
}

// Dedicated targets of equal size. Present the returned canvas. Only the named
// layer may have changed pixels since the last draw. Use 'all' for invalidation.
export function createTileComposition(gl: WebGL2RenderingContext | null, fallback: CanvasRenderingContext2D) {
  let engine: ReturnType<typeof createGpuComposition> | undefined;
  let planes: Plane[] = [];
  let width = -1, height = -1;
  let disposed = false;

  function release() {
    if (gl && !gl.isContextLost()) {
      for (const plane of planes) gl.deleteTexture(plane.texture);
      engine?.dispose();
    }
    planes = [];
    engine = undefined;
    gl = null;
  }

  function draw(layers: readonly Source[], dirty: 'all' | number = 'all', region?: Region) {
    if (disposed) throw Error('Tile compositor disposed');
    const canvas = fallback.canvas;
    const w = canvas.width, h = canvas.height;
    if (gl) {
      try {
        if (!w || !h || gl.isContextLost() || gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h ||
            layers.some(l => l.ctx.canvas.width !== w || l.ctx.canvas.height !== h ||
              !Number.isFinite(l.alpha) || l.alpha < 0 || l.alpha > 1)) {
          throw Error('Incompatible tile surfaces');
        }
        if (!engine) {
          const attrs = gl.getContextAttributes();
          if (!attrs?.preserveDrawingBuffer || !attrs.alpha || !attrs.premultipliedAlpha)
            throw Error('Incompatible WebGL context');
          engine = createGpuComposition(gl);
        }

        const resized = width !== w || height !== h;
        const changed = resized || planes.length !== layers.length ||
          layers.some((l, i) => planes[i].ctx !== l.ctx || planes[i].alpha !== l.alpha);
        if (changed || dirty === 'all' || !Number.isInteger(dirty) || dirty < 0 || dirty >= layers.length)
          dirty = 'all';
        if (region && (![region.x, region.y, region.width, region.height].every(Number.isSafeInteger) ||
            region.x < 0 || region.y < 0 || region.width <= 0 || region.height <= 0 ||
            region.x + region.width > w || region.y + region.height > h)) region = undefined;

        while (planes.length > (resized ? 0 : layers.length)) gl.deleteTexture(planes.pop()!.texture);
        width = w;
        height = h;
        for (let i = 0; i < layers.length; i++) {
          const { ctx, alpha } = layers[i];
          if (planes[i]) {
            planes[i].ctx = ctx;
            planes[i].alpha = alpha;
            continue;
          }
          const texture = gl.createTexture();
          if (!texture) throw Error('Texture allocation failed');
          planes.push({ ctx, alpha, texture });
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }
        engine.draw(planes, dirty, region);
        if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw Error('GPU composition failed');
        return gl.canvas;
      } catch {
        // The fallback may have no prior frame. Reconstruct it from the sources.
        release();
      }
    }
    drawCanvasRegion(fallback, layers);
    return canvas;
  }
  return { draw, dispose() { release(); disposed = true; } };
}

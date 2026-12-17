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
    if (!shader) throw Error("No GL shader");
    gl.shaderSource(shader, '#version 300 es\n' + text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? 'Shader failure');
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
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? 'Shader failure');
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
        gl.uniform1f(opacity, Math.round(layer.alpha * 255) / 255);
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

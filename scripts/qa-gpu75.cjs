'use strict';

// node scripts/qa-gpu75.cjs
// Run a sandboxed page without the editor, preload scripts or access to project data.
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const run = spawnSync(require('electron'), [__filename], {
    windowsHide: true, stdio: 'inherit', timeout: 90000
  });
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', require('node:fs').mkdtempSync(
    require('node:path').join(app.getPath('temp'), 'celsketch-gpu75-')
  ));
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 960, height: 540, show: false,
      webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true,
        backgroundThrottling: false, partition: 'qa-gpu75' }
    });
    await win.loadURL('data:text/html,<body style="margin:0"></body>');
    const result = await win.webContents.executeJavaScript('(' + compare.toString() + ')()');
    console.log(JSON.stringify({ chrome: process.versions.chrome, ...result }, null, 2));
    win.destroy();
    const mismatch = result.scenes.some(scene => scene.results.some(sample =>
      sample.canvasRGBA.overTwo > 0 || sample.webglRGBA.overTwo > 0
    ));
    app.exit(mismatch ? 1 : 0);
  }).catch(error => {
    console.error(error);
    app.exit(1);
  });
}

async function compare() {
  function canvas(width, height) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  const output = canvas(1, 1);
  const gl = output.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false,
    depth: false, stencil: false, preserveDrawingBuffer: true
  });
  if (!gl) throw Error('WebGL2 unavailable');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const program = gl.createProgram();
  function attach(type, text) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, '#version 300 es\n' + text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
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
      color = texelFetch(source, ivec2(gl_FragCoord.xy), 0) * opacity;
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const opacity = gl.getUniformLocation(program, 'opacity');
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DITHER);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  function stats(values) {
    values.sort((a, b) => a - b);
    const at = p => +values[Math.ceil(values.length * p) - 1].toFixed(3);
    return { median: at(.5), p95: at(.95), max: at(1) };
  }

  function diff(a, b) {
    let changed = 0, max = 0, sum = 0, overTwo = 0;
    for (let i = 0; i < a.length; i += 4) {
      let worst = 0;
      for (let j = i; j < i + 4; j++) {
        const error = Math.abs(a[j] - b[j]);
        sum += error;
        worst = Math.max(worst, error);
      }
      if (worst) changed++;
      if (worst > 2) overTwo++;
      max = Math.max(max, worst);
    }
    return { changed, overTwo, max, meanChannelError: +(sum / a.length).toFixed(5) };
  }

  async function scene(w, h, count, opaque) {
    const stage = canvas(w, h);
    document.body.replaceChildren(stage);
    const present = stage.getContext('2d', { willReadFrequently: false });
    present.globalCompositeOperation = 'copy';
    const flat = canvas(w, h).getContext('2d');
    output.width = w;
    output.height = h;
    gl.viewport(0, 0, w, h);
    const layers = Array.from({ length: count }, (_, i) => {
      const ctx = canvas(w, h).getContext('2d');
      if (!i && opaque) {
        ctx.fillStyle = '#f9f5ef';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.lineCap = 'round';
      for (let j = 0; j < 18; j++) {
        ctx.strokeStyle = ['#762a68', '#144ca6ad', '#ff970061'][j % 3];
        ctx.lineWidth = 2 + j;
        ctx.beginPath();
        ctx.moveTo((i * 97 + j * 157) % w, (i * 31 + j * 123) % h);
        ctx.quadraticCurveTo(w / 2, h / 2, (i * 173 + j * 243) % w, (i * 149 + j * 73) % h);
        ctx.stroke();
      }
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return { ctx, texture, alpha: [1, .65, .35][i % 3] };
    });

    function render(path, dirty, full = false) {
      const gpu = path === 'webgl';
      const start = performance.now();
      if (gpu) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        for (let i = 0; i < count; i++) {
          const layer = layers[i];
          gl.bindTexture(gl.TEXTURE_2D, layer.texture);
          if (dirty === i || dirty === 'all') {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, layer.ctx.canvas);
          }
          // Match Canvas2D's 8-bit globalAlpha before premultiplied source-over.
          // A one-byte rounding difference is amplified when getImageData unpremultiplies.
          gl.uniform1f(opacity, Math.round(layer.alpha * 255) / 255);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      } else {
        const dest = path === 'direct' ? present : flat;
        dest.globalCompositeOperation = 'source-over';
        dest.clearRect(0, 0, w, h);
        for (const layer of layers) {
          dest.globalAlpha = layer.alpha;
          dest.drawImage(layer.ctx.canvas, 0, 0);
        }
      }
      if (path !== 'direct') {
        present.globalAlpha = 1;
        present.globalCompositeOperation = 'copy';
        present.drawImage(gpu ? output : flat.canvas, 0, 0);
      }
      // Same completion barrier after presentation. Full readbacks are excluded from timing.
      const pixels = present.getImageData(0, 0, full ? w : 1, full ? h : 1).data;
      const ms = performance.now() - start;
      if (gpu && (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)) throw Error('GL failure');
      return full ? pixels : ms;
    }

    const results = [];
    for (const mode of ['resident', 'oneUpload']) {
      const samples = { direct: [], canvas: [], webgl: [] };
      const paths = Object.keys(samples);
      render('webgl', 'all');
      for (let i = 0; i < 36; i++) {
        if (i % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        const dirty = mode === 'resident' ? -1 : i % count;
        if (dirty >= 0) {
          const ctx = layers[dirty].ctx;
          ctx.fillStyle = i % 2 ? '#2079fc' : '#ec3135';
          ctx.fillRect(13 * i, 8 * i, 32, 24);
        }
        for (let j = 0; j < paths.length; j++) {
          const path = paths[(i + j) % paths.length];
          const ms = render(path, dirty);
          if (i >= 6) samples[path].push(ms);
        }
      }
      const direct = render('direct', -1, true);
      results.push({
        mode, directMs: stats(samples.direct), canvasMs: stats(samples.canvas), webglMs: stats(samples.webgl),
        canvasRGBA: diff(direct, render('canvas', -1, true)),
        webglRGBA: diff(direct, render('webgl', -1, true))
      });
    }
    for (const layer of layers) {
      gl.deleteTexture(layer.texture);
      layer.ctx.canvas.width = 0;
    }
    flat.canvas.width = stage.width = 0;
    return { w, h, count, opaque, results };
  }
  const scenes = [];
  for (const args of [[960, 540, 8, false], [1920, 1080, 12, true]]) {
    scenes.push(await scene(...args));
  }
  gl.deleteProgram(program);
  return { renderer, samplesPerPath: 30, scenes };
}

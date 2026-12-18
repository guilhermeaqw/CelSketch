const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
if (process.env.CELSKETCH_TEST_PROFILE) app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

function check({ createTileComposition, drawCanvasRegion }) {
  function surface() {
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 6;
    return c;
  }
  const back = surface().getContext('2d');
  const ref = surface().getContext('2d');
  const result = surface().getContext('2d');
  const layers = ['red', 'blue'].map((color, i) => {
    const ctx = surface().getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 8, i ? 2 : 6);
    return { ctx, alpha: 1 };
  });
  function verify(actual, expected, label) {
    if (actual !== expected) throw Error(label + ' backend');
    drawCanvasRegion(ref, layers);
    result.clearRect(0, 0, 8, 6);
    result.drawImage(actual, 0, 0);
    const pixels = ctx => ctx.getImageData(0, 0, 8, 6).data;
    const a = pixels(ref), b = pixels(result);
    if (a.some((v, i) => Math.abs(v - b[i]) > 1)) throw Error(label + ' pixels');
  }
  verify(createTileComposition(null, back).draw(layers), back.canvas, 'unavailable');
  const canvas = surface();
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) return 'WebGL2 unavailable, tested Canvas only';
  const uploads = [];
  const upload = gl.texSubImage2D.bind(gl);
  gl.texSubImage2D = (...args) => { uploads.push(args.slice(2, 6)); upload(...args); };
  const gpu = createTileComposition(gl, back);
  const rect = { x: 3, y: 1, width: 2, height: 1 };
  verify(gpu.draw(layers, 1, rect), canvas, 'first');
  layers[1].ctx.clearRect(3, 1, 2, 1);
  verify(gpu.draw(layers, 1, rect), canvas, 'partial');
  if (JSON.stringify(uploads) !== '[[0,0,8,6],[0,0,8,6],[3,1,2,1]]') throw Error('upload bounds');
  layers[1].alpha = 0.5;
  verify(gpu.draw(layers, 1, rect), canvas, 'opacity');
  layers[0].ctx.clearRect(0, 3, 8, 3);
  verify(gpu.draw(layers, 0, { ...rect, x: -1 }), canvas, 'invalid bounds');
  back.clearRect(0, 0, 8, 6);
  gl.texSubImage2D = () => gl.enable(-1);
  verify(gpu.draw(layers, 1, rect), back.canvas, 'GL error');
  gpu.dispose();
  gl.texSubImage2D = upload;
  const lost = createTileComposition(gl, back);
  verify(lost.draw(layers), canvas, 'restart');
  const loss = gl.getExtension('WEBGL_lose_context');
  if (loss) {
    loss.loseContext();
    verify(lost.draw(layers, 0, rect), back.canvas, 'loss');
  }
  lost.dispose();
  return 'GPU tile composition passed';
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('data:text/html,<body></body>');
  const bundle = buildSync({ entryPoints: [require.resolve('../src/tiles/gpuComposition.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'gpu' });
  console.log(await win.webContents.executeJavaScript(bundle.outputFiles[0].text + '\n(' + check + ')(gpu)'));
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });

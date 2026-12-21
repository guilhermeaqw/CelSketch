const { app, WebContentsView } = require('electron');
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
app.setPath('userData', mkdtempSync(join(tmpdir(), 'cs-symmetry-')));

function verify({ getSketchScratch, paintSymmetryRibbons, symmetryCopies, renderStroke }) {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently:true });
  ctx.canvas.width = ctx.canvas.height = 384;
  const points = Array.from({length:4100}, (_,i) => ({
    x:192+135*Math.sin(i*.012), y:192+130*Math.cos(i*.013),
    pressure:.5+.48*Math.cos(i/11), elapsedMs:i*3
  }));
  points[0] = {...points[1], x:points[1].x+1};
  points[191] = {...points[190], y:points[190].y-1};
  let checks = 0;
  const settings = {mode:'radial', sectors:5, x:182.2, y:190};
  const s = {id:'test', tool:'brush', color:'#794bd3', preset:'sai_pen',
    smoothEdges:true, size:3, opacity:1, points:[]};
  let matrix;
  function draw(fast) {
    // Scaled draws can sample stale pixels outside the shared scratch crop.
    if (s.opacity < .99 && s.tool === "brush") getSketchScratch(512,512).ctx.clearRect(0,0,512,512);
    ctx.clearRect(0,0,384,384);
    ctx.fillStyle = '#32a891b0';
    ctx.fillRect(0,0,384,384);
    if (fast) {
      if (!paintSymmetryRibbons(ctx,s,s,settings,384,384,matrix)) throw Error('unexpected fallback');
    } else {
      ctx.save();
      if (matrix) ctx.setTransform(matrix);
      for (const copy of symmetryCopies(s,settings,384,384)) renderStroke(ctx,copy);
      ctx.restore();
    }
  }
  function check() {
    draw(false);
    const expected = ctx.getImageData(0,0,384,384).data;
    draw(true);
    const actual = ctx.getImageData(0,0,384,384).data;
    const i = expected.findIndex((v,j)=>v!==actual[j]);
    if (i>=0) throw Error(JSON.stringify({checks,n:s.points.length,i,expected:expected[i],actual:actual[i]}));
    checks++;
  }
  for (const [tool,opacity,smoothing,mode] of [
    ['brush',1,0,'vertical'], ['brush',.43,75,'radial'], ['eraser',.61,35,'cross'],
    ['eraser',1,90,'horizontal']
  ]) {
    Object.assign(s,{tool,opacity,smoothing,points:[],alphaLock:mode==='radial'});
    settings.mode = mode;
    matrix = smoothing ? new DOMMatrix().translate(23,13).scale(.85) : undefined;
    for (const n of [64,65,83,191,192,193,480,711,712,1100,1101,1500]) {
      s.points.push(...points.slice(s.points.length,n));
      check();
    }
    settings.x += 3;
    check();
    s.points.length = 1100;
    check();
  }
  settings.mode = 'radial';
  const timings = [];
  for (const n of [512,3072]) {
    s.points = points.slice(0,n);
    check();
    const times = [[],[]];
    for (let i=0;i<12;i++) {
      s.points.push(points[n+i]);
      for (const fast of [i%2,1-i%2]) {
        const start = performance.now();
        draw(fast);
        ctx.getImageData(0,0,1,1);
        times[fast].push(performance.now()-start);
      }
    }
    check();
    timings.push({n,medianMs:times.map(t=>t.sort((a,b)=>a-b)[6])});
  }
  // A new sample must not transform the stable prefix again.
  let reads = 0;
  const original = s.points[12];
  s.points = s.points.slice();
  s.points[12] = {...original, get x(){ reads++; return original.x; }};
  draw(true);
  if (!reads) throw Error('missing initial transform');
  reads = 0;
  s.points.push(points[s.points.length]);
  draw(true);
  if (reads) throw Error('rescanned stable prefix');
  if (paintSymmetryRibbons(ctx,s,{...s,smoothEdges:false},settings,384,384,matrix))
    throw Error('unbatched stroke should use normal replay');
  // On this fine translucent curve Skia can change coverage far from
  // the moving tip. Check both frames against full replay, without
  // hardcoding device-specific alpha values or assuming local changes.
  Object.assign(s,{tool:'eraser',opacity:.61,smoothing:0,size:3,points:[]});
  settings.x = 182.2;
  const fine = points.slice(0,3073).map((p,i)=>({
    ...p, x:192+135*Math.sin(i*.012), y:192+130*Math.cos(i*.013)
  }));
  fine[0] = {...fine[1], x:fine[1].x+1};
  fine[191] = {...fine[190], y:fine[190].y-1};
  s.points = fine.slice(0,3072);
  check();
  s.points.push(fine[3072]);
  check();
  return {checks,timings,stablePrefixReads:reads};
}

app.whenReady().then(async()=>{
  const code = buildSync({stdin:{contents:`
    export { getSketchScratch } from './src/utils/brushSurfaces';
    export { paintSymmetryRibbons } from './src/utils/symmetryRibbons';
    export { symmetryCopies } from './src/utils/symmetry';
    export { renderStroke } from './src/utils/strokePainter';
  `,resolveDir:process.cwd()}, bundle:true,write:false,format:'iife',globalName:'paint'}).outputFiles[0].text;
  const view = new WebContentsView();
  view.webContents.on('console-message', (_,level,message)=>{ if (level===3) console.error(message); });
  await view.webContents.loadURL('about:blank');
  console.log(JSON.stringify(await view.webContents.executeJavaScript(code+'\n('+verify+')(paint)')));
  app.exit(0);
}).catch(error=>{
  console.error(error);
  app.exit(1);
});

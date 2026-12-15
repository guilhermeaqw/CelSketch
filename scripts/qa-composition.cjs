// From CelSketch: node_modules/.bin/electron scripts/qa-composition.cjs
const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

function check() {
  const width = 96, height = 64;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const failures = [];
  let checks = 0;
  const gray = (n, alpha=255) => [n,n,n,alpha];
  const layer = (id, props={}) => ({
    id, name:id, type:'drawing', visible:true, solo:false, locked:false,
    opacity:1, frames:{}, ...props
  });
  function paint(id, color, left=0, right=width) {
    const points = [[left,0],[right,0],[right,height],[left,height]].map(([x,y]) => ({x,y,pressure:1}));
    return layer(id, {frames:{1:[{tool:'fill',color,size:1,opacity:1,points}]}});
  }
  const effects = (curveMid=128, blur=0) => ({curveMid, blur, glow:0, glowColor:'#000000', dropShadow:false});
  const adjust = (props={}) => layer('adjust', {adjustment:true, effects:effects(208), ...props});
  const base = paint('base','#808080');
  const left = paint('left','#808080',0,48);
  const mask = {...paint('mask','#ffffff',0,48),visible:false};
  const folder = layer('folder',{type:'folder'});
  // Layer arrays are ordered from front to back. Reuse the destination to catch stale pixels.
  function scene(name, layers, samples) {
    try {
      qa.renderFrameToCanvas(canvas,layers,1,width,height,null,false);
      for (const [x,want,tolerance=2] of samples) {
        checks++;
        const got = [...ctx.getImageData(x,32,1,1).data];
        if (got.some((v,i) => Math.abs(v-want[i]) > tolerance))
          failures.push(name+' x='+x+' got ['+got+'] expected ['+want+'] +/- '+tolerance);
      }
    } catch (error) {
      failures.push(name+': '+error.stack);
    }
  }

  scene('ordinary layer',[base],[[24,gray(128)]]);
  scene('ordinary effects',[{...base,effects:effects(88)}],[[24,gray(88)]]);
  scene('identity',[adjust({effects:effects()}),base],[[24,gray(128)]]);
  scene('neutral between clip and base',[{...paint('dark','#000000'),clippingMask:true},adjust({effects:effects()}),left],
    [[24,gray(0)],[72,gray(0,0)]]);
  scene('curve',[adjust(),base],[[24,gray(208)]]);
  scene('half opacity',[adjust({opacity:.5}),base],[[24,gray(168)]]);
  scene('zero opacity',[adjust({opacity:0}),base],[[24,gray(128)]]);
  scene('hidden adjustment',[adjust({visible:false}),base],[[24,gray(128)]]);
  scene('hidden base',[adjust(),{...base,visible:false}],[[24,gray(0,0)]]);
  scene('hidden folder',[adjust({parentId:'folder'}),{...folder,visible:false},base],[[24,gray(128)]]);
  scene('inherited opacity',[adjust({parentId:'folder',opacity:.5}),{...folder,opacity:.5},base],[[24,gray(148)]]);
  scene('above adjustment',[left,adjust(),base],[[24,gray(128)],[72,gray(208)]]);
  scene('below all paint',[base,adjust()],[[24,gray(128)]]);
  scene('transparent area',[adjust(),left],[[24,gray(208)],[72,gray(0,0)]]);
  scene('preserve alpha',[adjust(),{...base,opacity:.5}],[[24,gray(208,128)]]);

  const whiteLeft = paint('whiteLeft','#ffffff',0,48);
  const black = paint('black','#000000');
  scene('adjustment between base and clip',[{...base,clippingMask:true},adjust(),whiteLeft,black],[[24,gray(208)],[72,gray(0)]]);
  scene('ordinary clip',[{...base,clippingMask:true},whiteLeft,black],[[24,gray(128)],[72,gray(0)]]);
  const clipped = adjust({clippingMask:true});
  scene('clipped adjustment',[clipped,left,base],[[24,gray(208)],[72,gray(128)]]);
  scene('hidden clip base',[clipped,{...left,visible:false},base],[[24,gray(128)],[72,gray(128)]]);
  scene('clipped paint before adjustment',[adjust(),{...base,clippingMask:true},whiteLeft],
    [[24,gray(208)],[72,gray(0,0)]]);
  scene('paint above clipped adjustment',[{...black,clippingMask:true},clipped,left,base],
    [[24,gray(0)],[72,gray(128)]]);
  scene('clipped adjustment above paint',[clipped,{...base,clippingMask:true},whiteLeft,black],
    [[24,gray(208)],[72,gray(0)]]);
  scene('masked paint',[adjust(),{...base,maskLayerId:mask.id},mask],[[24,gray(208)],[72,gray(0,0)]]);
  scene('masked adjustment',[adjust({maskLayerId:mask.id}),base,mask],[[24,gray(208)],[72,gray(128)]]);

  scene('masked half opacity',[adjust({maskLayerId:mask.id,opacity:.5}),base,mask],
    [[24,gray(168)],[72,gray(128)]]);
  scene('adjustment alone',[adjust()],[[24,gray(0,0)]]);

  // Independent Canvas2D reference for a Gaussian blur across a black/white edge.
  const edge = [paint('white','#ffffff',48),paint('black','#000000')];
  const source = document.createElement('canvas');
  source.width = width; source.height = height;
  const s = source.getContext('2d');
  s.fillRect(0,0,width,height);
  s.fillStyle = '#ffffff'; s.fillRect(48,0,48,height);
  const ref = document.createElement('canvas');
  ref.width = width; ref.height = height;
  const r = ref.getContext('2d');
  r.filter = 'blur(4px)'; r.drawImage(source,0,0);
  const samples = [20,45,47,48,50,76].map(x => [x,[...r.getImageData(x,32,1,1).data],5]);
  const blur = adjust({effects:effects(128,4)});
  scene('Gaussian blur',[blur,...edge],samples);
  scene('blur half opacity',[{...blur,opacity:.5},...edge],samples.map(([x,rgba]) =>
    [x,gray(Math.round((rgba[0]+(x<48 ? 0 : 255))/2)),4]));
  scene('hidden blur',[{...blur,visible:false},...edge],[[47,gray(0)],[48,gray(255)]]);
  scene('clean subsequent frame',[base],[[24,gray(128)],[72,gray(128)]]);
  return {checks,failures};
}

app.whenReady().then(async () => {
  const code = buildSync({
    stdin:{resolveDir:path.resolve(__dirname,'..'),contents:
      "export {renderFrameToCanvas} from './src/utils/canvasRenderer'"},
    bundle:true, write:false, platform:'browser', format:'iife', globalName:'qa'
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false,webPreferences:{partition:'qa-composition'}});
  await win.loadURL('about:blank');
  const {checks,failures} = await win.webContents.executeJavaScript(code+'\n('+check+')()');
  console.log('Composition: '+checks+' pixel checks, '+failures.length+' failures');
  for (const error of failures) console.error(error);
  app.exit(failures.length ? 1 : 0);
}).catch(error => {console.error(error); app.exit(1);});

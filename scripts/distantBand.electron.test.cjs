const {app, BrowserWindow} = require('electron');
const {buildSync} = require('esbuild');
const path = require('node:path');
const assert = require('node:assert/strict');

function exercise(LiveComposition) {
  const layers = Array.from({length:5}, (_,i)=>({id:String(i),type:'drawing'}));
  const paper = {width:512,height:256,share:{layers,frame:1,ready:()=>true}};
  const baseline = new LiveComposition();
  // Never reduce the oracle, even when the editor enables automatic zoom reuse.
  baseline.distant = {clear(){}, draw(){return false;}, bytes(){return 0;}};
  const trial = new LiveComposition({experimentalDistantBand:true});
  let tick = 1, checks = 0, hits = 0, last;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 175;
    canvas.height = 100;
    return canvas.getContext('2d');
  };
  const ref = make(), dest = make();
  const nativeDraw = ref.drawImage.bind(ref);
  ref.drawImage = (source,...args) => {
    if(source.width !== paper.width) throw Error('Oracle used reduced image');
    nativeDraw(source,...args);
  };
  let first, opaque = false, smooth = true, stripes = false;
  const drawImage = dest.drawImage.bind(dest);
  dest.drawImage = (source,...args) => {
    first ??= source;
    drawImage(source,...args);
  };
  function paint(ctx,start,end) {
    if(opaque && start===0) {
      ctx.fillStyle = '#447799';
      ctx.fillRect(0,0,paper.width,paper.height);
    }
    for(let i=start;i<end;i++) {
      ctx.fillStyle = ['#1265af83','#ffe02195','#7448fc55','#ce031421','#10879544'][i];
      for(let x=0;x<512;x+=13) ctx.fillRect(x+i+tick,7*i+.5,8.25,213-i*7);
    }
    if(stripes && start===0) {
      for(let x=0;x<paper.width;x++) {
        ctx.fillStyle = x%2 ? '#f93753af' : '#075ba8';
        ctx.fillRect(x,0,1,paper.height);
      }
      for(let y=1;y<paper.height;y+=2) {
        ctx.fillStyle = '#efda3873';
        ctx.fillRect(0,y,paper.width,1);
      }
    }
  }
  function compare(reduced, zoom=.25, pan=3, quality='high', eco=false) {
    first = undefined;
    for(const [comp,ctx] of [[baseline,ref],[trial,dest]]) {
      ctx.save();
      ctx.fillStyle = '#e6d2bb';
      ctx.fillRect(0,0,175,100);
      ctx.beginPath();
      ctx.rect(5,6,151,87);
      ctx.clip();
      ctx.imageSmoothingEnabled = smooth;
      ctx.imageSmoothingQuality = quality;
      ctx.setTransform(zoom,0,0,zoom,pan,7);
      comp.draw(ctx,layers,'2',true,eco,[tick],paint,false,paper);
      ctx.restore();
    }
    const a = ref.getImageData(0,0,175,100).data;
    const b = dest.getImageData(0,0,175,100).data;
    const diff = a.findIndex((v,i)=>b[i]!==v);
    if(diff!==-1) throw Error('frame '+checks+' byte '+diff+' '+a[diff]+' vs '+b[diff]);
    if(first.width !== paper.width*(reduced ? zoom : 1)) throw Error('wrong path '+checks);
    if(reduced && first===last) hits++;
    last = first;
    checks++;
  }
  compare(false); // Warm native bands.
  compare(false); // Filtered transparency must bypass the projection.
  smooth = false;
  compare(false); // Changing smoothing invalidates the native bands.
  compare(true);
  compare(true,.25,11);
  compare(false,.25,3.5);
  compare(false,.49999);
  compare(true,.0625);
  compare(true,.125);
  compare(true,.125,3,'low');
  compare(true,.125,3,'low');
  tick++;
  compare(false);
  compare(true);
  const preview = last;
  trial.clear();
  if(preview.width) throw Error('retained after clear');
  baseline.clear();
  paper.width = paper.height = 2048;
  compare(false,.25,3,'high',true);
  compare(false,.25,3,'high',true);
  trial.clear();
  baseline.clear();
  paper.width = 2304;
  compare(false);
  compare(false);
  paper.width = 1848;
  paper.height = 4504;
  opaque = smooth = true;
  compare(false,.125);
  compare(false,.125); // Never read back hundreds of individual scanlines.
  paper.width = 3840;
  paper.height = 2160;
  opaque = smooth = true;
  compare(false,.125);
  compare(false,.125);
  compare(false,.125,-37);
  compare(false,.0625);
  smooth = false;
  compare(false,.125);
  compare(true,.125);
  compare(true,.125,-37);
  compare(false,.25); // More than 1 MiB.
  compare(true,.0625);
  compare(true,.0625,14);
  const small = last;
  if (trial.distant.bytes() !== 648000) throw Error('Both levels must fit the 4K budget');
  compare(true,.125);
  const larger = last;
  compare(false,.125,3.5);
  compare(true,.0625);
  if (last !== small) throw Error('Lost smaller level across pan');
  compare(true,.125);
  if (last !== larger) throw Error('Lost larger level across zoom');
  trial.evict(1);
  if (small.width || larger.width || trial.distant.bytes()) throw Error('Leaked reduced levels');
  compare(false,1/32); // 2160 rows do not divide evenly.
  compare(false,1/64);
  compare(false,.5); // Above the projection budget.
  tick++;
  opaque = false;
  smooth = true;
  compare(false,.125);
  compare(false,.125);
  compare(false,.125,13);
  trial.clear();
  baseline.clear();
  // Fit the entire half-scale image inside the clip, including its last row and column.
  paper.width = 256;
  paper.height = 128;
  stripes = true;
  for(const zoom of [1/2,1/32,1/64]) {
    smooth = true;
    compare(false,zoom,9);
    compare(false,zoom,9);
    smooth = false;
    compare(false,zoom,9);
    // At 1/64 the GPU differed by one channel value on translucent stripes.
    compare(zoom!==1/64,zoom,9);
    compare(zoom!==1/64,zoom,8);
    if(zoom===1/2) compare(true,zoom,-37);
    compare(false,zoom,9.5);
  }
  paper.width--;
  compare(false,.5);
  compare(false,.5); // Fractional projected width.
  paper.width = paper.height = 1024;
  compare(false,.5);
  compare(true,.5); // Exactly 1 MiB.
  compare(true,.5,-350);
  paper.width = 3840;
  paper.height = 2176;
  compare(false,1/32);
  compare(true,1/32);
  compare(true,1/32,19);
  compare(false,1/64);
  trial.clear();
  baseline.clear();
  return {checks,hits};
}

app.whenReady().then(async()=>{
  const win = new BrowserWindow({show:false,webPreferences:{partition:'distant-test'}});
  await win.loadURL('about:blank');
  const code = buildSync({stdin:{resolveDir:path.resolve(__dirname,'..'),contents:`
    import {LiveComposition} from './src/components/canvas/liveComposition.ts';
    window.result = (${exercise.toString()})(LiveComposition);
  `},bundle:true,write:false}).outputFiles[0].text;
  const result = await win.webContents.executeJavaScript('try {'+code+'\nwindow.result} catch(e){String(e.stack)}');
  console.log(result);
  assert.deepEqual(result,{checks:67,hits:9});
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1)});

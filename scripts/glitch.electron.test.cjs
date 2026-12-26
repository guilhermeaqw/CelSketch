const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');

app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);
const gpu=process.env.CS_GLITCH_GPU==='1';
if(!gpu)app.disableHardwareAcceleration();

function test(api,gpu){
  const w=451,h=333;
  function render(settings,write,hardware=false){
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    const pixels=ctx.createImageData(w,h);
    for(let i=0;i<w*h;i++){
      const x=i%w,y=Math.floor(i/w);
      pixels.data.set([x%256,y%256,(x+y)%256,x<27?0:255],i*4);
    }
    ctx.putImageData(pixels,0,0);
    if(hardware){
      if(!api.applyPostProcessWebGL(c,settings))throw Error('GPU glitch pass failed');
    }else api.applyPostProcessToCanvas(c,settings,{cpuOnly:true,revision:{},write});
    return ctx.getImageData(0,0,w,h).data;
  }
  const raw=render(null);
  const effects=api.POST_PROCESS_PRESETS.filter(p=>p.id.startsWith('glitch_'));
  const seen=[];
  for(const {settings:p,label} of effects){
    const full=render(p);
    const cut=render(p,{x:37,y:23,width:300,height:247});
    for(let y=23;y<270;y++)for(let x=37*4;x<337*4;x++){
      const i=y*w*4+x;
      if(cut[i]!==full[i])throw Error(label+' regional mismatch '+i);
    }
    const solo={...api.DEFAULT_POST_PROCESS,enabled:true,glitchShift:30,glitchPattern:p.glitchPattern,glitchSize:24};
    const a=render(solo), b=render({...solo,glitchSeed:32});
    if(!a.some((v,i)=>v!==raw[i])||!b.some((v,i)=>v!==a[i]))throw Error(label+' static');
    if(seen.some(old=>old.every((v,i)=>a[i]===v)))throw Error('Repeated pattern');
    const hw=gpu&&render(solo,undefined,true);
    if(gpu && a.some((v,i)=>Math.abs(v-hw[i])>1))throw Error(label+' GPU mismatch');
    seen.push(a);
    if(render({...solo,glitchShift:0}).some((v,i)=>v!==raw[i]))throw Error('Reset');
  }
  const art=api.POST_PROCESS_PRESETS.filter(p=>p.settings.creativeStyle);
  if(art.length!==12)throw Error('Missing styles');
  for(const {label,settings:p} of art){
    const full=render(p), cut=render(p,{x:37,y:23,width:300,height:247});
    if(!full.some((v,i)=>v!==raw[i]))throw Error(label+' inactive');
    for(let y=23;y<270;y++)for(let x=37*4;x<337*4;x++){
      const i=y*w*4+x;
      if(cut[i]!==full[i])throw Error(label+' regional mismatch '+i);
    }
    if(gpu){
      const hw=render(p,undefined,true);
      const bad=full.findIndex((v,i)=>Math.abs(hw[i]-v)>1);
      if(bad>=0)throw Error(label+' GPU mismatch '+bad+' '+full[bad]+' '+hw[bad]);
    }
  }
  return seen.length;
}

app.whenReady().then(async () => {
  const src = buildSync({
    stdin: {
      contents: [
        "export { DEFAULT_POST_PROCESS, POST_PROCESS_PRESETS, applyPostProcessToCanvas } from './src/utils/postProcessUtils';",
        "export { applyPostProcessWebGL } from './src/utils/webglPostProcess';",
        "export { applyAdjustment } from './src/utils/adjustmentStack';",
        "export { adjustmentHalo, stackHalo, regionalRects, expandRect } from './src/tiles/postHalo';"
      ].join('\n'),
      resolveDir: process.cwd(), loader: 'ts'
    },
    bundle: true, write: false, format: 'iife', globalName: 'api'
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const count=await win.webContents.executeJavaScript(src+';('+test+')(api,'+gpu+')');
  assert.equal(count,5);
  console.log('5 glitch patterns, regional rendering, seed and reset OK');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });

// node scripts/qa-quickbrush-pen.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'quickbrush-'));
  try {
    require('esbuild').buildSync({
      stdin: {resolveDir:path.resolve(__dirname,'..'), loader:'tsx', contents:`
        import {createRoot} from 'react-dom/client';
        import {QuickBrush} from './src/components/QuickBrush';
        import {useHarmonyStore as store} from './src/store/useHarmonyStore';
        store.setState({canvasWidth:1920,canvasHeight:1080,activeTool:'brush',brushSize:50,brushOpacity:.5,brushSmoothing:50,showBrushSizeHud:true});
        window.largeTips=()=>{
          const s=store.getState();
          store.setState({canvasWidth:4096,canvasHeight:2160});
          s.setBrushSize(3000); s.setEraserSize(3000);
          const a=store.getState();
          store.setState({canvasWidth:5760,canvasHeight:10240});
          s.setBrushSize(3000); s.setEraserSize(3000);
          const b=store.getState();
          return [a.brushSize,a.eraserSize,b.brushSize,b.eraserSize];
        };
        window.values=()=>{const s=store.getState();return [s.brushSize,Math.round(s.brushOpacity*100),s.brushSmoothing]};
        document.addEventListener('gotpointercapture',e=>window.captured=e.pointerId);
        createRoot(document.querySelector('main')).render(<QuickBrush/>);
      `},
      bundle:true, jsx:'automatic', outfile:path.join(dir,'fixture.js'),
      define:{'process.env.NODE_ENV':'"production"'}
    });
    fs.writeFileSync(path.join(dir,'index.html'),`<!doctype html><meta charset="utf-8">
      <link rel="stylesheet" href="fixture.css">
      <main class="center-pane" style="margin:300px auto;width:700px;container-type:inline-size"></main>
      <script src="fixture.js"></script>`);
    const result=require('node:child_process').spawnSync(require('electron'),[__filename,dir],
      {stdio:'inherit',windowsHide:true,timeout:120000});
    if(result.error) throw result.error;
    process.exitCode=result.status??1;
  } finally {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});
  }
} else {
  const {app,BrowserWindow}=require('electron');
  const dir=process.argv[2];
  app.setPath('userData',dir);
  app.setPath('sessionData',dir);
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:1200,height:800,webPreferences:{offscreen:true,backgroundThrottling:false}});
    const wc=win.webContents;
    wc.on('console-message',(_,level,message)=>{if(level>=3)console.error(message)});
    await win.loadFile(path.join(dir,'index.html'));
    const js=code=>wc.executeJavaScript(code);
    await js(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))`);
    wc.debugger.attach('1.3');
    const inputs=await js(`Array.from(document.querySelectorAll('.quick-scrub input'),el=>{
      const r=el.getBoundingClientRect();
      return [Math.round(r.right-9),Math.round(r.top+r.height/2),el.getAttribute('aria-label')];
    })`);
    assert.equal(inputs.length,3);
    for(const [i,[x,y,label]] of inputs.entries()){
      const pen=async(type,dx,dy,force=0)=>{
        const buttons=force?1:0;
        await wc.debugger.sendCommand('Input.dispatchMouseEvent',{type,pointerType:'pen',
          x:x+dx,y:y+dy,button:type==='mouseMoved'?'none':'left',buttons,force,tiltX:24,tiltY:-18,
          clickCount:type==='mouseMoved'?0:1});
      };
      const check=async expected=>{
        const actual=await js('window.values()');
        assert.equal(actual[i],expected,label+' expected '+expected+' got '+actual[i]);
      };
      const down=async()=>{await pen('mouseMoved',0,0);await pen('mousePressed',0,0,.12)};
      const move=(dx,dy,p=.65)=>pen('mouseMoved',dx,dy,p);
      const up=(dx,dy)=>pen('mouseReleased',dx,dy);
      const step=i?0.5:1;
      await down();
      await move(20,0);
      const field="document.querySelectorAll('.quick-scrub input')["+i+"]";
      assert.equal(await js(field+'.value'),String(50+20*step));
      await js(field+'.releasePointerCapture(window.captured)');
      await move(24,0);
      await up(24,0);
      await check(50);
      assert.equal(await js(field+'.value'),'50');
      await down();
      await move(1,-4,.2);
      for(let n=6;n<=38;n+=4)await move(-n,2,.2+n/60);
      await check(50);
      await up(-40,2);
      await check(50-40*step);
      await down();
      await move(4,1,.15);
      await move(1,-12);
      await move(-3,-40,.35);
      await up(-3,-40);
      await check(50);
      for(const direction of [-1,1]){
        await down();
        const span=i?220:500;
        await move(direction*span,1);
        await move(direction*(span-10),2,.21);
        await up(direction*(span-10),2);
        const limit=direction<0?[1,5,0][i]:[10000,100,100][i];
        await check(limit-direction*10*step);
      }
      console.log(label,'OK',50,50-40*step,50,'+ capture loss and reversal at both limits');
    }
    assert.deepEqual(await js('window.largeTips()'),[3000,3000,3000,3000]);
    await js(`document.querySelector('.quick-scrub input').focus();document.querySelector('.quick-scrub input').select()`);
    await wc.insertText('10000');
    await js("document.querySelector('.quick-scrub input').blur()");
    assert.equal((await js('window.values()'))[0],10000);
  }).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)});
}

const {app,BrowserWindow} = require('electron');
const {buildSync} = require('esbuild');
if(process.env.CELSKETCH_TEST_PROFILE) app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);

async function verify(api) {
  const check=(ok,msg)=>{ if(!ok) throw Error(msg); };
  const wait=async fn=>{
    for(let i=0;i<150;i++) {
      if(fn())return;
      await new Promise(r=>setTimeout(r,40));
    }
    throw Error('timeout '+fn);
  };
  let png, canceled=true, closed=false;
  window.harmonyAPI={exportPng:async(url,name)=>{
    png={url,name};
    return {canceled};
  }};
  const state={layers:[],canvasWidth:1600,canvasHeight:900,currentFrame:1,
    openScenes:[],projectName:'Arte',infiniteCanvas:false};
  api.store.setState(state);
  api.mount(()=>{closed=true});
  const q=s=>document.querySelector('.cs-copyright '+s);
  await wait(()=>q('canvas:not([hidden])'));
  const button=q('.copyright-save');
  check(button.disabled,'missing signature');
  const input=q('input[type=text]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Artista');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  await wait(()=>!button.disabled);
  check(q('canvas').width===1024,'preview size');
  button.click();
  await wait(()=>png && !button.disabled);
  check(!closed && png.name==='Arte_copyright.png','cancel');
  const output=async()=>{
    const image=new Image(); image.src=png.url; await image.decode();
    check(image.width===1600 && image.height===900,'resolution');
    const c=document.createElement('canvas');
    c.width=image.width; c.height=image.height;
    const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
    const data=ctx.getImageData(0,0,c.width,c.height).data;
    let transparent=0,left=0,right=0;
    for(let i=3;i<data.length;i+=4) {
      if(!data[i]) transparent++;
      else if ((i>>2)%c.width<400)left++;
      else if ((i>>2)%c.width>1200)right++;
    }
    check(transparent>0 && left>0 && right>0,'repetition and transparency');
    return ctx.getImageData(800,450,1,1).data;
  };
  await output();
  png=null;canceled=false;
  q('.copyright-mode button:last-child').click();
  await wait(()=>q('input[type=file]'));
  check(button.disabled,'logo required');
  const tile=document.createElement('canvas'); tile.width=80;tile.height=40;
  const ctx=tile.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,80,40);
  const transfer=new DataTransfer();
  transfer.items.add(new File([await new Promise(r=>tile.toBlob(r))],'logo.png',{type:'image/png'}));
  const file=q('input[type=file]');file.files=transfer.files;
  file.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>!button.disabled);
  button.click();
  await wait(()=>closed);
  const pixel=await output();
  check(pixel[0]===255 && pixel[1]===0 && Math.abs(pixel[3]-82)<=1,'logo color and opacity');
  check(api.store.getState().layers===state.layers && !state.layers.length,'original unchanged');
}

app.whenReady().then(async()=>{
  const src=buildSync({
    stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
      import {createRoot} from 'react-dom/client';
      import Dialog from './src/components/CopyrightDialog';
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      export function mount(close){createRoot(document.body.appendChild(document.createElement('div'))).render(<Dialog close={close}/>);}
    `},loader:{'.css':'empty'},jsx:'automatic',bundle:true,write:false,format:'iife',globalName:'api',
    define:{'import.meta.url':'location.href','import.meta.env.DEV':'false'}
  }).outputFiles[0].text;
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(require('node:path').resolve('package.json'));
  await win.webContents.executeJavaScript(src+';('+verify+')(api)');
  console.log('Copyright PNG OK');
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1)});

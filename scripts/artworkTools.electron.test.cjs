const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE||fs.mkdtempSync(path.join(app.getPath('temp'),'cs-tools-')));
app.whenReady().then(async()=>{
 const out=await require('esbuild').build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
   import React from 'react';
   import {createRoot} from 'react-dom/client';
   import ArtworkView from './src/components/ArtworkView';
   import ArtworkTools from './src/components/ArtworkTools';
   import {MixerBrush} from './src/components/MixerBrush';
   import {useHarmonyStore as store} from './src/store/useHarmonyStore';
   import {applyPostProcessToCanvas,DEFAULT_POST_PROCESS} from './src/utils/postProcessUtils';
   const check=(ok,m)=>{if(!ok)throw Error(m)};
   const find=q=>document.querySelector(q);
   async function wait(f){
    for(let i=0;i<160;i++){if(f())return;await new Promise(r=>setTimeout(r,20))}
    throw Error('Timeout '+String(f)+' '+document.body.innerText);
   }
   window.verify=async()=>{
    const stroke=x=>({id:String(x),tool:'rectangle',filled:true,size:1,opacity:1,color:'#ff0000',
      points:[{x,y:15},{x:x+90,y:80}]});
    const layers=[{type:'drawing',id:'a',name:'Tinta',visible:true,opacity:1,frames:{1:[stroke(10),stroke(60)]}}];
    store.setState({activeLayerId:'a',selectedLayerIds:['a'],layers,currentFrame:1,canvasWidth:180,canvasHeight:100,
      activeTool:'brush',activeBrushPreset:'blur_drag',infiniteCanvas:false});
    const root=createRoot(document.body.appendChild(document.createElement('section')));
    let stamp;
    const remember=value=>stamp=value;
    const draw=mode=>root.render(<><MixerBrush blocked={false} setStamp={remember} map={()=>({x:0,y:0})}/>
       {mode&&<ArtworkTools mode={mode} close={()=>draw(null)}/>}</>);
    draw('shapes');
    await wait(()=>find('.art-preview'));
    const c=find('.art-preview'),r=c.getBoundingClientRect();
    const pick=(x,altKey=false)=>c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,altKey,pointerId:1,
      clientX:r.left+r.width*x/180,clientY:r.top+r.height*.4}));
    c.setPointerCapture=()=>{};
    pick(75);pick(30);pick(30,true);
    await wait(()=>find('footer button:enabled'));
    find('footer button').click();
    await wait(()=>!find('dialog'));
    const poly=store.getState().activeSelectionPoly;
    check(poly?.length>=4 && poly.every(p=>p.x>=58&&p.x<=102),'intersection incorrect');
    check(store.getState().layers===layers,'changed originals');
    draw('tips');
    await wait(()=>find('.art-primary:enabled'));
    find('.art-primary').click();
    await wait(()=>stamp?.frames?.length);
    check(stamp.frames[0].startsWith('data:image/png'),'invalid tip');
    draw('tips');
    await wait(()=>find('.tips img'));
    check(find('.tips button').textContent==='Tinta','tip missing');
    draw('shapes');
    await wait(()=>find('.art-preview'));
    const preview=find('.art-preview'),area=preview.getBoundingClientRect();
    preview.setPointerCapture=()=>{};
    preview.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,clientX:area.left+area.width*.5,clientY:area.top+area.height*.4}));
    await wait(()=>find('footer .art-primary:enabled'));
    find('footer .art-primary').click();
    await wait(()=>store.getState().layers.length===2);
    check(store.getState().layers.some(l=>l===layers[0]),'lost original layer');
    store.getState().undo();
    check(store.getState().layers.length===1,'undo fill');
    root.render(<><ArtworkView index={0} close={()=>{}}/><ArtworkView index={1} close={()=>{}}/></>);
    await wait(()=>document.querySelectorAll('.cs-art-view canvas[width="180"]').length===2);
    find('[title="Ampliar"]').click();
    await wait(()=>find('aside').textContent.includes('125%'));
    check(document.querySelectorAll('aside')[1].textContent.includes('100%'),'coupled zoom');
    store.setState({canvasWidth:10240,canvasHeight:5760});
    await wait(()=>document.querySelectorAll('.cs-art-view canvas[width="1920"]').length===2);
    root.unmount();
    const surface=()=>{const c=document.createElement('canvas');c.width=220;c.height=130;
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,220,130);ctx.fillStyle='black';
      for(let i=0;i<220;i+=4)ctx.fillRect(i,0,2,130);return c};
    const pp={...DEFAULT_POST_PROCESS,enabled:true,focusBlur:5,focusX:25,focusY:50,focusRadius:12};
    const full=surface(),part=surface();
    applyPostProcessToCanvas(full,pp);
    applyPostProcessToCanvas(part,pp,{write:{x:130,y:12,width:45,height:85},cpuOnly:true});
    const v=(c,x)=>c.getContext('2d').getImageData(x,65,1,1).data[0];
    check(v(full,56)===0&&v(full,152)>75,'focus placement');
    check(Math.abs(v(full,152)-v(part,152))<=2&&v(part,100)===0,'regional focus');
    return 'Shape intersection, subtraction, custom tip, persistence, independent zoom and focal blur passed';
   }`},bundle:true,jsx:'automatic',write:false,outfile:'tools.js',format:'iife',
   define:{'import.meta.url':'location.href','import.meta.env.DEV':'false','process.env.NODE_ENV':'"production"'}});
 const w=new BrowserWindow({show:false,focusable:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
 await w.loadFile(path.resolve('package.json'));
 await w.webContents.insertCSS(out.outputFiles.find(f=>f.path.endsWith('.css')).text);
 console.log(await w.webContents.executeJavaScript("document.body.innerHTML='';"+out.outputFiles.find(f=>f.path.endsWith('.js')).text+';window.verify()'));
 app.exit(0);
}).catch(err=>{console.error(err);app.exit(1)});

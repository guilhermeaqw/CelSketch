// Run with electron scripts/visualHistory.electron.test.cjs
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE || fs.mkdtempSync(path.join(app.getPath('temp'),'cs-history-')));
app.whenReady().then(async()=>{
  const out=await require('esbuild').build({
    stdin:{resolveDir:process.cwd(),contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import HistoryViewer from './src/components/HistoryViewer';
      import {makeSnapshot} from './src/store/storeHelpers';
      import {useHarmonyStore as store} from './src/store/useHarmonyStore';
      const check=(ok,msg)=>{if(!ok)throw Error(msg)};
      const find=s=>document.querySelector(s);
      async function waitFor(predicate){
        for(let i=0;i<200;i++){
          if(predicate())return;
          await new Promise(r=>setTimeout(r,15));
        }
        throw Error('Timeout: '+document.body.innerText);
      }
      window.verify=async()=>{
        const scene=n=>({...store.getState(),canvasWidth:n,canvasHeight:120,currentFrame:1,
          layers:[{id:'a',type:'drawing',visible:true,opacity:1,name:String(n),frames:{1:[{
            id:'mark',tool:'brush',preset:'sai_pen',size:16,color:'#ff0000',opacity:1,
            points:[{x:10,y:60,pressure:1},{x:90,y:60,pressure:1}]
          }]}}],
          activeLayerId:'a',selectedLayerIds:['a'],infiniteCanvas:false});
        const snap=n=>makeSnapshot(scene(n));
        const mount=document.body.appendChild(document.createElement('section'));
        const viewer=createRoot(mount);
        for(const dest of [1,3,'stale']){
          store.setState({...scene(300),undoStack:[snap(100),snap(200)],redoStack:[snap(500),snap(400)],isDirty:false});
          const source=store.getState();
          viewer.render(React.createElement(HistoryViewer,{close:()=>viewer.render(null)}));
          await waitFor(()=>find('dialog[open] canvas')?.height===120);
          const input=find('input');
          check(input.value==='2' && input.max==='4','timeline range');
          const i=dest==='stale'?1:dest;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,i);
          input.dispatchEvent(new Event('input',{bubbles:true}));
          await waitFor(()=>find('.history-primary:enabled'));
          check(find('canvas').width===(i+1)*100,'preview dimensions');
          const pixel=find('canvas').getContext('2d').getImageData(45,60,1,1).data;
          check(pixel[0]>pixel[1]+80,'stroke missing from preview');
          find('canvas').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
          await waitFor(()=>find('[role=alert]'));
          find('footer button').click();
          await waitFor(()=>find('input'));
          check(store.getState()===source,'cancel mutated project');
          find('.history-primary').click();
          await waitFor(()=>find('[role=alert]'));
          if(dest==='stale')store.setState({layers:[]});
          find('.history-primary').click();
          if(dest==='stale'){
            await waitFor(()=>find('[role=status]'));
            check(!store.getState().layers.length,'stale commit');
            break;
          }
          await waitFor(()=>!find('dialog'));
          const s=store.getState();
          check(s.isDirty && s.canvasWidth===(i+1)*100 && s.layers[0].name===String(s.canvasWidth),'restore');
          check(!s.redoStack.length && s.undoStack.length===i,'branch');
          s.undo();
          check(store.getState().canvasWidth===100*i,'undo after branching');
        }
        viewer.unmount();
        return 'History preview, cancel, branch, undo and stale guard passed';
      }`},
    bundle:true,jsx:'automatic',write:false,outfile:'history.js',format:'iife',
    define:{'import.meta.url':'location.href','import.meta.env.DEV':'false','process.env.NODE_ENV':'"production"'}
  });
  const w=new BrowserWindow({show:false,focusable:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
  await w.loadFile(path.resolve('package.json'));
  await w.webContents.insertCSS(out.outputFiles.find(f=>f.path.endsWith('.css')).text);
  console.log(await w.webContents.executeJavaScript("document.body.innerHTML='';"+out.outputFiles.find(f=>f.path.endsWith('.js')).text+';window.verify()'));
  app.exit(0);
}).catch(err=>{console.error(err);app.exit(1)});

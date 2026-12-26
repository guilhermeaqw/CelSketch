const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE||fs.mkdtempSync(path.join(app.getPath('temp'),'cs-tools-')));
app.whenReady().then(async()=>{
 const out=await require('esbuild').build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
   import {useHarmonyStore as store} from './src/store/useHarmonyStore';
   import {addLiveFilter,targetAdjustment} from './src/store/liveFilters';
   import {addPostLayer} from './src/store/postLayers';
   import {renderFrameToCanvas} from './src/utils/frameRenderer';
   import {DEFAULT_LEVELS} from './src/utils/levelsUtils';
   import {applyAdjustment} from './src/utils/adjustmentStack';
   const check=(ok,m)=>{if(!ok)throw Error(m)};
   window.verify=async()=>{
     const layer=(id,x,parentId)=>({id,name:id,type:'drawing',visible:true,opacity:1,parentId,nodeX:0,nodeY:0,
       frames:{1:[{id,tool:'rectangle',filled:true,size:1,opacity:1,color:'#c04040',points:[{x,y:10},{x:x+40,y:80}]}]}});
     const group={...layer('folder',0),type:'folder',frames:{}};
     const a=layer('a',10,'folder'),b=layer('b',80);
     const s=store.getState;
     store.setState({layers:[group,a,b],currentFrame:1,canvasWidth:150,canvasHeight:100,
       activeLayerId:a.id,selectedLayerIds:[a.id],totalFrames:2});
     const c=document.createElement('canvas');
     c.width=150;c.height=100;
     const ctx=c.getContext('2d',{willReadFrequently:true});
     function pixels(){
       renderFrameToCanvas(c,s().layers,1,150,100,'transparent',false);
       return [25,100].map(x=>ctx.getImageData(x,40,1,1).data[0]);
     }
     const orig=pixels();
     addLiveFilter({kind:'blur',value:{mode:'gaussian',radius:8}},true);
     pixels();
     const alpha=x=>ctx.getImageData(x,40,1,1).data[3];
     check(alpha(6)>0 && alpha(13)<255 && alpha(100)===255,'soft alpha on isolated ink');
     s().undo();
     addLiveFilter({kind:'contrast',value:{...DEFAULT_LEVELS,contrast:65}},true);
     const id=s().activeLayerId,after=pixels();
     check(after[0]>orig[0]&&after[1]===orig[1]&&a===s().layers[2],'clip '+orig+' / '+after);
     targetAdjustment(id,group.id);
     check(String(pixels())===String(after),'folder '+pixels());
     await s().mergeLayerDown(id);
     check(s().layers.length===2&&String(pixels())===String(after),'merge '+pixels());
     s().undo();
     check(s().layers.length===4,'undo merge');
     store.setState({activeLayerId:'a',selectedLayerIds:['a'],layers:[a,b],
       activeSelectionPolys:[[{x:10,y:0},{x:34,y:0},{x:34,y:80},{x:10,y:80}]]});
     addLiveFilter({kind:'contrast',value:{...DEFAULT_LEVELS,contrast:65}},false);
     const maskTest=s().activeLayerId;
     check(String(pixels())===String(after)&&ctx.getImageData(43,40,1,1).data[0]===orig[0],'mask');
     await s().mergeLayerDown(maskTest);
     check(s().layers.length===2&&String(pixels())===String(after)&&ctx.getImageData(43,40,1,1).data[0]===orig[0],'masked merge');
     addPostLayer();addPostLayer();
     check(s().layers.filter(l=>l.postProcess).length===2,'stacked post');
     c.width=2253;c.height=2101;
     const curve={...a,parentId:null,adjustment:true,effects:{curveMid:150}};
     const run=region=>{
       ctx.fillStyle='#726247';ctx.fillRect(0,0,c.width,c.height);
       const start=performance.now();
       for(let i=0;i<3;i++) applyAdjustment(ctx,curve,[curve],1,()=>{},1,null,region);
       const red=ctx.getImageData(41,41,1,1).data[0];
       return {red,ms:Math.round((performance.now()-start)*10)/10};
     };
     const full=run(),region=run({x:30,y:30,width:96,height:96});
     check(full.red===region.red&&ctx.getImageData(0,0,1,1).data[0]===114,'region');
     return {full,region};
   }`},bundle:true,jsx:'automatic',write:false,outfile:'tools.js',format:'iife',
   define:{'import.meta.url':'location.href','import.meta.env.DEV':'false','process.env.NODE_ENV':'"production"'}});
 const w=new BrowserWindow({show:false,focusable:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
 await w.loadFile(path.resolve('package.json'));
 console.log(await w.webContents.executeJavaScript("document.body.innerHTML='';"+out.outputFiles.find(f=>f.path.endsWith('.js')).text+';window.verify()'));
 app.exit(0);
}).catch(err=>{console.error(err);app.exit(1)});

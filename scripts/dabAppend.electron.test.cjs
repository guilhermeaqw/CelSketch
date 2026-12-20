const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
function check({dabAppendRect,createLiveDabState,renderLiveStrokeIncremental}) {
  const surface=(read=false)=>Object.assign(document.createElement('canvas'),{width:1024,height:512}).getContext('2d',{willReadFrequently:read});
  const probe=surface(true);
  let clips=0;
  for(const preset of ['sai_binary','csp_line']){
    const state=createLiveDabState(), scratch=surface(), expected=surface(), actual=surface();
    const stroke={preset,tool:'brush',color:'#f32b15',size:17,opacity:.45,points:[]};
    for(let i=0;i<35;i++){
      stroke.points.push({x:35+i*27,y:256+100*Math.sin(i*.32),pressure:.45+i*.01});
      renderLiveStrokeIncremental(scratch,stroke,state,true);
      for(const ctx of [expected,actual]){
        const rect=ctx===actual ? dabAppendRect(ctx,stroke,i) : undefined;
        if(rect){ctx.clearRect(rect.x,rect.y,rect.width,rect.height);clips++;}
        else ctx.clearRect(0,0,1024,512);
        ctx.globalAlpha=stroke.opacity;
        if(rect)ctx.drawImage(scratch.canvas,rect.x,rect.y,rect.width,rect.height,rect.x,rect.y,rect.width,rect.height);
        else ctx.drawImage(scratch.canvas,0,0);
      }
      const read=c=>{probe.clearRect(0,0,1024,512);probe.drawImage(c.canvas,0,0);return probe.getImageData(0,0,1024,512).data};
      const a=read(actual), b=read(expected);
      for(let j=0;j<a.length;j++)if(a[j]!==b[j])throw Error(preset+' mismatch '+i+' '+(j>>2)%1024+' '+Math.floor(j/4096)+' '+a[j]+' '+b[j]);
    }
    if(!expected.getImageData(0,0,1024,512).data.some(Boolean)) throw Error('Missing ink');
  }
  if(clips<20)throw Error('No partial painting');
  return clips;
}
app.whenReady().then(async()=>{
  const source=buildSync({stdin:{contents:"export {lineSutImg,sketchSutImg,sketchPaperImg} from './src/utils/brushSurfaces';export * from './src/tiles/dabAppend';export * from './src/utils/dabSpacing';export * from './src/utils/liveBrush'",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'browser',format:'iife',globalName:'paint',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript(source+'\nPromise.all([paint.lineSutImg,paint.sketchSutImg,paint.sketchPaperImg].map(i=>i.decode()))');
  const result=await win.webContents.executeJavaScript('\ntry {('+check+')(paint)} catch(e){String(e)}');
  if(typeof result!=='number')throw Error(result);
  console.log('Partial dab paints verified',result);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

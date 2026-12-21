const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
function profile(api){
  const results=[];
  for(const tool of ['brush','eraser']){
    const canvas=document.createElement('canvas');
    canvas.width=1000;canvas.height=800;
    const target=canvas.getContext('2d',{willReadFrequently:true});
    const paper=document.createElement('canvas');
    paper.width=canvas.width;paper.height=canvas.height;
    if(tool==='eraser')paper.getContext('2d').fillRect(0,0,1000,800);
    const view=api.viewportLayer(new DOMMatrix().scale(.125),8000,6400,{x:0,y:0,rotation:0,scale:1});
    const points=[];
    const stroke={id:tool,tool,points,preset:tool==='brush'?'node_kuro':'sai_pen',color:'#141414',
      smoothEdges:true,size:58,opacity:.9,smoothing:40,pressureMapping:window.noMapping?undefined:{size:[.3,.7],opacity:[.3,.7]}};
    for(let i=0;i<7500;i+=5){
      for(let j=i;j<i+5;j++)points.push({x:4000+2420*Math.sin(.013*j),y:3200+1500*Math.cos(.019*j),
        pressure:.7+.25*Math.sin(.017*j),elapsedMs:j*8});
      const start=performance.now();
      const drawn=api.viewportRibbon(target,stroke,view,()=>paper,'test');
      const dt=performance.now()-start;
      if(i>50&&!drawn)throw Error('missed preview');
      if(![495,2495,4995,7495].includes(i))continue;
      const data=target.getImageData(0,0,1000,800).data;
      const reference=document.createElement('canvas');
      reference.width=1000;reference.height=800;
      const ctx=reference.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(paper,0,0);
      const before=performance.now();
      view.paintLive(ctx,stroke);
      const old=performance.now()-before;
      ctx.clearRect(0,0,1000,800);ctx.drawImage(paper,0,0);const up=performance.now();view.paintCommitted(ctx,{...stroke,points:points.slice()});
      const release=performance.now()-up;const pixels=ctx.getImageData(0,0,1000,800).data;
      let diff=0,area=0,coverage=0;
      for(let k=3;k<pixels.length;k+=4){
        diff+=Math.abs(data[k]-pixels[k]);
        area+=Math.abs(pixels[k]-(tool==='eraser'?255:0));
        coverage+=Math.abs(data[k]-(tool==='eraser'?255:0));
      }
      if(!(area && coverage))throw Error('missing ink');
      results.push({tool,points:points.length,old,dt,release,diff:diff/area,coverage:coverage/area});
    }
  }
  return results;
}
app.whenReady().then(async()=>{
  const code=buildSync({stdin:{resolveDir:process.cwd(),contents:
    "export {viewportRibbon} from './src/utils/viewportRibbon.ts';export {viewportLayer} from './src/components/canvas/infiniteView.ts';"},
    bundle:true,write:false,format:'iife',globalName:'api',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});

  await win.loadURL('about:blank');
  console.log(JSON.stringify(await win.webContents.executeJavaScript(code+'\nwindow.noMapping='+process.argv.includes('--plain')+';('+profile+')(api)')));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

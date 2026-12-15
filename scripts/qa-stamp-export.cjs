const {app,BrowserWindow}=require('electron');
async function check(){
  let max=0;
  for(const dim of [8,4]){
  const tile=document.createElement('canvas');
  tile.width=tile.height=dim;
  const t=tile.getContext('2d');
  function make(i){
    t.clearRect(0,0,8,8);
    t.fillStyle='rgb('+[i%256,Math.floor(i/256),200]+')';
    t.fillRect(0,0,dim/2,dim);
    return tile.toDataURL();
  }
  const tips=Array.from({length:4},(_,n)=>({
    frames:Array.from({length:240},(_,i)=>make(240*n+i)),durations:Array(240).fill(1),
    spacing:100,speed:1,modulation:{x:[{kind:'curve',curve:[1/3,2/3]}]}
  }));
  const stamp={...tips[0],overlays:tips.slice(1)};
  const curve=[1/3,2/3];
  const stroke={tool:'brush',preset:'sai_pen',size:8,minSizeRatio:1,opacity:1,color:'#111111',
    pressureMapping:{stamp,size:curve,opacity:curve},points:[{x:10,y:10,pressure:1,elapsedMs:0}]};
  const held=qa.exportImages();
  try{
    await held.preload([{frames:{1:[stroke]}}],1,1);
    const urls=new Set(tips.flatMap(t=>t.frames));
    if(urls.size!==960)throw Error('Fixture');
    for(const url of urls)if(!qa.getCachedImage(url).naturalWidth)throw Error('Lost decoded image');
    const c=document.createElement('canvas');c.width=64;c.height=20;
    const ctx=c.getContext('2d');
    for(let ms=0;ms<240;ms++){
      ctx.clearRect(0,0,64,20);
      stroke.points[0].elapsedMs=ms;
      qa.renderStroke(ctx,stroke);
      qa.renderStroke(ctx,{...stroke,mirroredStampWidth:64,points:[{...stroke.points[0],x:54}]});
      const data=ctx.getImageData(0,0,64,20).data;
      if(!data[(10*64+12)*4+3])throw Error('Missing dab');
      for(let y=0;y<20;y++)for(let x=0;x<32;x++)for(let k=0;k<4;k++)
        {
          const i=(y*64+x)*4,j=(y*64+63-x)*4;
          const channel=a=>data[a+k]*(k===3?1:data[a+3]/255);
          const diff=Math.abs(channel(i)-channel(j));
          if(dim===8 && diff)throw Error('Native symmetry mismatch');
          max=Math.max(max,diff);
        }
    }
  }finally{held.release()}
  }
  return max;
}
app.whenReady().then(async()=>{
  const code=require('esbuild').buildSync({stdin:{contents:"export {renderStroke} from './src/utils/canvasRenderer';export {exportImages,getCachedImage} from './src/utils/layerResolver'",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'qa'}).outputFiles[0].text;
  const w=new BrowserWindow({show:false});await w.loadURL('about:blank');
  const err=await w.webContents.executeJavaScript(code+'\n('+check+')().catch(e=>e.stack)');
  console.log('Maximum premultiplied difference',err);if(typeof err!=='number'||err>3)throw Error(err);
  console.log('PASS 960 decoded frames, 240 mirrored pairs per scale');app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});

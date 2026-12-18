const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
function verify(paint) {
  const pts=Array.from({length:9300},(_,i)=>({x:30+i%450,y:90+45*Math.cos(i/9),pressure:.5+.45*Math.sin(i/12)}));
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  ctx.canvas.width=512;
  ctx.canvas.height=192;
  const radius=p=>1+p*7;
  function draw(n,live,legacy=false) {
    ctx.clearRect(0,0,512,192);
    ctx.globalAlpha=.65;
    if(legacy){
      ctx.beginPath();
      for(let i=1;i<n;i++){
        const a=pts[i-1],b=pts[i];
        paint.fillTwoCircleCapsule(ctx,a.x,a.y,Math.fround(radius(a.pressure)),
          b.x,b.y,Math.fround(radius(b.pressure)),true);
      }
      ctx.fill();
    } else paint.renderVariableWidthRibbon(ctx,pts.slice(0,n),radius,undefined,true,live);
    return ctx.getImageData(0,0,512,192).data;
  }
  for(const n of [128,129,810,8191,8192,8193,9132,9133,600,612]){
    if(n===9133)pts[20].pressure=.1;
    if(n===612)pts[10].y+=27;
    const expected=draw(n,false,true);
    for(const live of [true,false]){
      const pixels=draw(n,live);
      const i=pixels.findIndex((v,j)=>v!==expected[j]);
      if(i>=0)return 'Mismatch '+JSON.stringify({n,live,i,a:expected[i],b:pixels[i]});
    }
  }
  return 'OK';
}
app.whenReady().then(async()=>{
  const code=buildSync({entryPoints:['src/utils/variableRibbon.ts'],bundle:true,write:false,format:'iife',globalName:'paint'}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const result=await win.webContents.executeJavaScript(code+'\n('+verify+')(paint)');
  console.log('Variable ribbon pixels',result);
  app.exit(result==='OK'?0:1);
}).catch(e=>{console.error(e);app.exit(1)});

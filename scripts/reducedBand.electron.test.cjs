const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);

function compare({exposeComposition,drawSharedBand}) {
  const make=(width,height)=>Object.assign(document.createElement('canvas'),{width,height}).getContext('2d',{willReadFrequently:false});
  const src=make(1201,851), actual=make(230,180), expected=make(230,180);
  const stack=[{type:'drawing'}];
  const band={canvas:src.canvas,ordered:stack,from:0,end:1,revision:{}};
  const release=exposeComposition({borrow:()=>band});
  const draw=CanvasRenderingContext2D.prototype.drawImage;
  let reductions=0, max=0;
  CanvasRenderingContext2D.prototype.drawImage=function(image,...args) {
    if (image===src.canvas && this!==expected) reductions++;
    return draw.call(this,image,...args);
  };
  for (let i=0;i<6;i++) {
    if (i%2===0 && i!==2) {
      src.fillStyle=i?'#e567407c':'#1893cd99';
      for(let x=0;x<1200;x+=7) src.fillRect(x+i,0,3,851);
      band.revision={};
    }
    const scale=i<2?.18:.143;
    const paper=i<2 ? null : '#435972aa';
    for (const ctx of [actual,expected]) {
      ctx.clearRect(0,0,230,180);
      if (paper) { ctx.fillStyle=paper; ctx.fillRect(0,0,230,180); }
    }
    expected.imageSmoothingQuality='high';
    expected.drawImage(src.canvas,0,0,1201*scale,851*scale);
    drawSharedBand(actual,stack,0,stack,1,1201,851,scale,paper);
    const [a,b]=[actual,expected].map(c=>c.getImageData(0,0,230,180).data);
    for(let j=0;j<a.length;j++) max=Math.max(max,Math.abs(a[j]-b[j]));
  }
  release();
  return {max,reductions};
}

app.whenReady().then(async()=>{
  const source=buildSync({entryPoints:['src/utils/sharedBands.ts'],bundle:true,write:false,
    platform:'browser',format:'iife',globalName:'paint'}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const result=await win.webContents.executeJavaScript(source+'\n('+compare+')(paint)');
  console.log(result);
  assert.equal(result.reductions,3);
  assert.equal(result.max,0);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

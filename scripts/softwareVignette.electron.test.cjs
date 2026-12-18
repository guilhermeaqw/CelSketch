const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
function compare(draw) {
  let max=0;
  for (const [width,height] of [[321,179],[170,301]]) {
    const canvas=Object.assign(document.createElement('canvas'),{width,height});
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';
    ctx.fillRect(0,0,width,height);
    ctx.clearRect(0,0,10,10);
    ctx.fillStyle='rgba(255,255,255,.5)';
    ctx.fillRect(0,0,5,5);
    if(!draw(canvas,{vignette:72}) || draw(canvas,{vignette:72,bloomIntensity:25})) throw Error('Eligibility');
    const data=ctx.getImageData(0,0,width,height).data;
    if(data[3]!==128 || data[4*8+3]!==0) throw Error('Alpha mismatch');
    for(let y=0;y<height;y++) for(let x=10;x<width;x++){
      const d=Math.hypot((2*x+1)/width-1,(2*y+1)/height-1)/Math.SQRT2;
      const t=Math.max(0,(d-.42)/.58);
      const expected=Math.round(255*(1-.72*.85*t*t*(3-2*t)));
      max=Math.max(max,Math.abs(data[4*(y*width+x)]-expected));
    }
  }
  return max;
}
app.whenReady().then(async()=>{
  const src=buildSync({entryPoints:['src/utils/softwareVignette.ts'],bundle:true,write:false,
    format:'iife',globalName:'cpu'}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const max=await win.webContents.executeJavaScript(src+';('+compare+')(cpu.softwareVignette)');
  console.log('Vignette max error',max);
  assert.ok(max<=2);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

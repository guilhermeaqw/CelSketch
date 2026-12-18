const {app,BrowserWindow}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {buildSync}=require('esbuild');

async function check(url,size) {
  const src=document.createElement('canvas');
  src.width=src.height=size;
  const ctx=src.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#152639';
  ctx.fillRect(size/2-64,size/2-64,128,128);
  let ticks=0;
  const timer=setInterval(()=>ticks++,10);
  const results=[];
  for(const mode of size>2048?['gaussian']:['gaussian','motion','radial']){
    const cfg={radius:22,mode,angle:30,direction:'both',radialStyle:'spin',centerX:.5,centerY:.5};
    const start=performance.now(),before=ticks;
    const worker=new Worker(url,{type:'module'});
    const bitmap=await createImageBitmap(src);
    const message=await new Promise((resolve,reject)=>{
      worker.onerror=e=>reject(Error(e.message));
      worker.onmessage=e=>resolve(e.data);
      worker.postMessage({cfg,bitmap,encode:true},[bitmap]);
    });
    worker.terminate();
    if(!message.url)throw Error('Worker failed');
    const ms=Math.round(performance.now()-start),beats=ticks-before;
    const img=new Image();
    img.src=message.url;
    await img.decode();
    if(img.width!==size||img.height!==size)throw Error('Dimensions changed');
    const out=document.createElement('canvas');
    out.width=out.height=size>2048?256:size;
    const target=out.getContext('2d',{willReadFrequently:true});
    const offset=(size-out.width)/2;
    target.drawImage(img,-offset,-offset);
    const read=()=>target.getImageData(0,0,out.width,out.height).data;
    const actual=read();
    if(actual[3]||actual[(out.width/2*out.width+out.width/2)*4+3]<200)throw Error('Alpha');
    if(mode==='gaussian'){
      const ref=document.createElement('canvas');
      ref.width=ref.height=out.width;
      const c=ref.getContext('2d',{willReadFrequently:true});
      c.filter='blur(22px)';
      c.drawImage(src,-offset,-offset);
      const refImage = new Image(); refImage.src=ref.toDataURL(); await refImage.decode();
      target.clearRect(0,0,out.width,out.height);
      target.drawImage(refImage,0,0);
      const expected=read();
      const diff=actual.findIndex((v,i)=>Math.abs(v-expected[i])>0);
      let max=0; for(let i=3;i<actual.length;i+=4) max=Math.max(max,Math.abs(actual[i]-expected[i])); if(diff>=0)throw Error('Gaussian byte '+diff+' max alpha '+max+' edge '+actual[(out.width/2*out.width+out.width/2+64)*4+3]);
    }
    if(ms>150 && beats<2)throw Error('Blocked event loop');
    results.push({size,mode,ms,beats});
  }
  if(size===512) {
    for(const inverted of [false,true]) {
      const worker = new Worker(url,{type:'module'});
      const bitmap=await createImageBitmap(src);
      const cut={x:128,y:128,w:256,h:256,inverted,polys:[[
        {x:128,y:128},{x:256,y:128},{x:256,y:384},{x:128,y:384}
      ]]};
      const message=await new Promise((resolve,reject)=>{
        worker.onerror=e=>reject(Error(e.message));
        worker.onmessage=e=>resolve(e.data);
        worker.postMessage({bitmap,cfg:{mode:'gaussian',radius:22},cut,encode:true},[bitmap]);
      });
      worker.terminate();
      const img=new Image();
      img.src=message.url;
      await img.decode();
      const out=document.createElement('canvas');
      out.width=out.height=256;
      const target=out.getContext('2d');
      target.drawImage(img,0,0);
      const alpha=x=>target.getImageData(x,128,1,1).data[3];
      if(img.width!==256 || alpha(inverted?96:160) || alpha(inverted?160:96)<180) throw Error('Cut mismatch');
    }
  }
  clearInterval(timer);
  return results;
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'blur-qa-'));
  try {
    const file=path.join(dir,'worker.js');
    buildSync({entryPoints:['src/utils/blur.worker.ts'],bundle:true,outfile:file});
    const html=path.join(dir,'index.html');
    fs.writeFileSync(html,'<!doctype html>');
    await win.loadFile(html);
    const size=process.argv.includes('--8k')?8192:512;
    const url=JSON.stringify(pathToFileURL(file).href);
    console.log(await win.webContents.executeJavaScript('('+check.toString()+')('+url+','+size+')'));
  } finally { win.destroy(); fs.rmSync(dir,{recursive:true,force:true}); }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

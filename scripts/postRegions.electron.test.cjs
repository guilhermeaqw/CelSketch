const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
async function test(testGPU,fullGPU){
  const surface=()=>document.createElement('canvas');
  const raw=surface(), a=surface(), b=surface();
  const errors=[];let frames=0, max=0, clips=0;
  const contexts=[];
  const get=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(kind,...args){
    const ctx=get.call(this,kind,...args);
    if(kind==='webgl2' && ctx)contexts.push(ctx);
    return ctx;
  };
  let restored=false;
  const proto=WebGL2RenderingContext.prototype;
  const upload=proto.texSubImage2D;
  let partial=0;
  proto.texSubImage2D=function(...args){
    if(args[8]===a){
      if(args[4]!==20 || args[5]!==32) throw Error('Unexpected upload size');
      partial++;
    }
    return upload.apply(this,args);
  };
  const old=proto.scissor;
  proto.scissor=function(...args){clips++;return old.apply(this,args)};
  for(const [w,h] of [[1024,768],[893,697]]){
    for(const c of [raw,a,b]){c.width=w;c.height=h}
    const read=surface();
    read.width=w;read.height=h;
    const reader=read.getContext('2d',{willReadFrequently:true});
    reader.globalCompositeOperation='copy';
    const src=raw.getContext('2d');
    for(let i=0;i<25;i++){
      src.fillStyle='hsla('+i*30+',90%,80%,.65)';
      src.fillRect(i*41,i*23,112,320);
    }
    for(const settings of [
      {bloomIntensity:38,bloomRadius:16,bloomThreshold:180,chromaticAberration:2,vignette:38,filmGrain:18},
      {bloomIntensity:100,bloomRadius:72,motionBlur:28,motionBlurAngle:43,chromaticAberration:24},
      {motionBlur:13,chromaticAberration:9},{filmGrain:42},{bloomIntensity:55,bloomRadius:15}
    ]){
      let previous;
      for(let i=0;i<9;i++){
        const x=[0,1,126,w-20,380,460,160,17,325][i],y=[0,1,128,h-33,340,40,h-32,341,290][i];
        if(i%2)src.clearRect(x,y,20,32);
        else{src.fillStyle='#ff2dffc9';src.fillRect(x,y,20,32)}
        if(!restored && i===4){
          const gl=contexts[0], ext=gl.getExtension('WEBGL_lose_context');
          if(ext){
            await new Promise((resolve,reject)=>{
              const timeout=setTimeout(()=>reject(Error('context restore timeout')),5000);
              gl.canvas.addEventListener('webglcontextrestored',()=>{
                clearTimeout(timeout);restored=true;resolve();
              },{once:true});
              gl.canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),60),{once:true});
              ext.loseContext();
            });
          }
        }
        if(i===6) {
          const other=surface();other.width=w;other.height=h;
          testGPU(other,settings,{revision:{}});
        }
        const revision={};
        for(const c of [a,b]){
          const ctx=c.getContext('2d');
          ctx.globalCompositeOperation='copy';
          ctx.drawImage(raw,0,0);
        }
        if(!testGPU(a,settings,{revision,previous,dirty:{x,y,width:20,height:32}}) ||
           !fullGPU(b,settings))throw Error('GPU unavailable');
        previous=revision;
        const pixels=c=>{reader.drawImage(c,0,0);return reader.getImageData(0,0,w,h).data};
        const l=pixels(a),r=pixels(b);
        for(let j=0;j<l.length;j++)if(l[j]!==r[j]){
          if(errors.length<5)errors.push([w,i,x,y,(j>>2)%w,Math.floor(j/4/w),l[j],r[j]]);
          max=Math.max(max,Math.abs(l[j]-r[j]));
        }
        frames++;
      }
    }
  }
  return {frames,max,clips,errors,restored,partial};
}
app.whenReady().then(async()=>{
  const src=buildSync({entryPoints:['src/utils/webglPostProcess.ts'],bundle:true,write:false,
    format:'iife',globalName:'gpu'}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const code=src+';var regional=gpu.applyPostProcessWebGL;'+src+';('+test+')(regional,gpu.applyPostProcessWebGL)';
  const result=await win.webContents.executeJavaScript(code);
  console.log(result);
  assert.equal(result.frames,90);
  assert.ok(result.clips>0);
  assert.ok(result.partial>=60);
  assert.equal(result.max,0);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cel-probe-'));
app.setPath('userData',dir);
async function run(width,scenario) {
  const h=width*9/16;
  const canvas=()=>Object.assign(document.createElement('canvas'),{width,height:h});
  const layers=Array.from({length:5},(_,i)=>{
    const c=canvas(),ctx=c.getContext('2d');
    if(!i){ctx.fillStyle='#fcfaf5';ctx.fillRect(0,0,width,h)}
    else {
      ctx.scale(width/1920,width/1920);
      ctx.strokeStyle=['','#7845a6','#0f7190','#cb4821','#171822'][i];
      ctx.lineWidth=scenario==='sparse'?2:6+i*3;
      if(scenario==='dense'){
        ctx.fillStyle=ctx.strokeStyle;
        ctx.globalAlpha=.13*i;
        ctx.fillRect(0,0,1920,1080);
      }
      ctx.globalAlpha=0.25+i*.15;
      for(let j=0;j<(scenario==="sparse"?2:24);j++){
        ctx.beginPath();ctx.moveTo(0,j*47);
        ctx.bezierCurveTo(300*i,1100-j*31,1400,j*36,1920,(j*77+i*83)%1080);ctx.stroke();
      }
    }
    return c;
  });
  const c=canvas(),ctx=c.getContext('2d');
  const times=[];
  for(let n=-3;n<20;n++){
    const start=performance.now();
    for(const layer of layers)ctx.drawImage(layer,0,0);
    const submitted=performance.now();
    const pixels=ctx.getImageData(0,0,width,h).data;
    const end=performance.now();
    if(n>=0)times.push([submitted-start,end-start]);
    if(n===19)window.output=pixels;
  }
  window.planes=layers.map(l=>l.getContext('2d').getImageData(0,0,width,h).data);
  return times;
}
function stats(a){a.sort((x,y)=>x-y);return [((a[9]+a[10])/2).toFixed(2),a[18].toFixed(2)]}
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await w.loadURL('about:blank');
  const js=s=>w.webContents.executeJavaScript(s);
  const scenarios=process.argv.includes('--matrix')?['sparse','normal','dense']:['normal'];
  for(const scenario of scenarios)for(const width of [1920,3840]){
    const samples=await js('('+run.toString()+')('+width+','+JSON.stringify(scenario)+')');
    const pipelineStart=performance.now();
    const input=path.join(dir,'layers'),output=path.join(dir,'result');
    const fd=fs.openSync(input,'w');
    for(let i=0;i<5;i++)fs.writeFileSync(fd,Buffer.from(await js('planes['+i+'].buffer')));
    fs.closeSync(fd);
    const transferIn=performance.now()-pipelineStart;
    const native=execFileSync(path.join(os.tmpdir(),'cel-compose.exe'),[String(width),input,output],{encoding:'utf8'}).trim().split(/\s+/).map(Number);
    const result=fs.readFileSync(output);
    const reference=Buffer.from(await js('output.buffer'));
    if(result.length!==reference.length||native.length!==20) throw Error('Invalid sample');
    let max=0,sum=0,over2=0;
    for(let i=0;i<result.length;i++){
      const delta=Math.abs(result[i]-reference[i]);
      sum+=delta;max=Math.max(max,delta);if(delta>2)over2++;
    }
    console.log(JSON.stringify({scenario,width,transferIn,submit:stats(samples.map(r=>r[0])),canvasRead:stats(samples.map(r=>r[1])),native:stats(native),max,mean:sum/result.length,over2}));
    fs.unlinkSync(input);fs.unlinkSync(output);
  }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const hash = require('node:crypto').createHash('sha256');

// Load only the filter modules in memory. No application build or disk output.
const sources = {};
for (const name of ['graphicsPreference','webglFilters','hsvUtils','levelsUtils','blurUtils']) {
  const code = fs.readFileSync(path.join(__dirname,'../src/utils',name+'.ts'),'utf8');
  hash.update(code);
  sources['./'+name] = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
  }).outputText;
}

function compare(sources) {
  const modules = {};
  function load(name) {
    if (!modules[name]) {
      const exports = modules[name] = {};
      new Function('exports','require',sources[name])(exports,load);
    }
    return modules[name];
  }
  const prefs = load('./graphicsPreference');
  const gpu = load('./webglFilters');
  let calls = [];
  // Observe the real return values. False means the caller uses its CPU path.
  for (const name of ['applyHslWebGL','applyLevelsWebGL','applyBlurWebGL']) {
    const original = gpu[name];
    gpu[name] = (...args) => {
      const used = original(...args);
      calls.push(used);
      return used;
    };
  }
  const hsl = load('./hsvUtils').applyHslToCanvas;
  const levels = load('./levelsUtils').applyLevelsToCanvas;
  const {applyBlurToCanvas: blur, DEFAULT_BLUR_SETTINGS: defaults} = load('./blurUtils');
  const tone = {h:73,s:31,v:-13};
  const lut = {blackPoint:17,whitePoint:226,gamma:1.4,brightness:7,contrast:12};
  const filters = {
    HSL: [[hsl,tone]],
    Colorize: [[hsl,{h:291,s:42,v:15,colorize:true}]],
    Levels: [[levels,lut]],
    HSLx2_Levels: [[hsl,[tone,{h:-34,s:-21,v:9}]],[levels,lut]],
    Motion: [[blur,{...defaults,angle:33,radius:13}]],
    Forward: [[blur,{...defaults,angle:75,radius:17,direction:'forward'}]],
    Zoom: [[blur,{...defaults,mode:'radial',centerX:.31,centerY:.64,radius:38}]],
    Spin: [[blur,{...defaults,mode:'radial',radialStyle:'spin',radius:32}]]
  };
  function canvas(w,h) {
    const c = document.createElement('canvas');
    c.width=w; c.height=h;
    c.getContext('2d',{willReadFrequently:true});
    return c;
  }
  function scene(w,h,opaque) {
    const c=canvas(w,h), ctx=c.getContext('2d');
    ctx.scale(w,h);
    if (opaque) {ctx.fillStyle='#283453';ctx.fillRect(0,0,1,1);}
    const grad=ctx.createLinearGradient(.1,0,.9,0);
    grad.addColorStop(0,'#ff202000');
    grad.addColorStop(.48,'#ff943283');
    grad.addColorStop(1,'#1077ff');
    ctx.fillStyle=grad;ctx.fillRect(.07,.12,.87,.72);
    ctx.beginPath();ctx.arc(.36,.45,.25,0,2*Math.PI);
    ctx.fillStyle='#28ed8db0';ctx.fill();
    ctx.beginPath();ctx.moveTo(0,.78);ctx.bezierCurveTo(.2,0,.67,1.2,1,.13);
    ctx.lineWidth=.023;ctx.strokeStyle='#f2edff';ctx.stroke();
    for(let i=0;i<5;i++){
      ctx.fillStyle=['#000000','#ffffff','#ff0033','#0088ff10','#ffbb0001'][i];
      ctx.fillRect(.55+i*.08,.6,.065,.29);
    }
    return c;
  }
  function run(src,steps,mode) {
    prefs.setGraphicsPreference(mode);
    calls=[];
    const result=steps.reduce((input,[fn,options])=>
      fn(input,canvas(src.width,src.height),options),src);
    if(calls.length!==steps.length || calls.some(x=>x!==(mode==='gpu')))
      throw Error('Unexpected backend '+mode+' '+JSON.stringify(calls));
    return result.getContext('2d').getImageData(0,0,src.width,src.height).data;
  }
  function measure(a,b,w) {
    let sum=0, max=0, alpha=0, over=0, at=0;
    const hist=new Uint32Array(256);
    for(let i=0;i<a.length;i+=4){
      const da=a[i+3]-b[i+3];
      alpha=Math.max(alpha,Math.abs(da));
      let error=Math.abs(da);
      for(let k=i;k<i+3;k++){
        const black=Math.round(a[k]*a[i+3]/255)-Math.round(b[k]*b[i+3]/255);
        error=Math.max(error,Math.abs(black),Math.abs(black-da));
      }
      if(error>max){max=error;at=i/4;}
      sum+=error;hist[error]++;
      if(error>4)over++;
    }
    const n=a.length/4;
    let p99=0,count=hist[0];
    while(count<n*.99)count+=hist[++p99];
    return {mean:+(sum/n).toFixed(3),p99,max,alpha,pct:+(100*over/n).toFixed(3),x:at%w,y:Math.floor(at/w)};
  }
  const gl=document.createElement('canvas').getContext('webgl2');
  if(!gl)throw Error('WebGL2 unavailable');
  const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  const rows=[];
  for(const [w,h] of [[37,29],[256,256],[961,541],[1920,1080]]){
    for(const opaque of [false,true]){
      const src=scene(w,h,opaque);
      for(const [name,steps] of Object.entries(filters)){
        const a=run(src,steps,'cpu'),b=run(src,steps,'gpu');
        rows.push({name,w,h,opaque,...measure(a,b,w)});
      }
    }
  }
  return {renderer,rows};
}

const timeout=setTimeout(()=>app.exit(2),120000);
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{
    partition:'filter-comparison',sandbox:true,contextIsolation:true,nodeIntegration:false
  }});
  await win.loadURL('about:blank');
  const result=await win.webContents.executeJavaScript('('+compare.toString()+')('+JSON.stringify(sources)+')');
  console.log(JSON.stringify({electron:process.versions.electron,hash:hash.digest('hex'),...result}));
  clearTimeout(timeout);
  app.exit(result.rows.some(r=>r.p99>4 || r.max>16) ? 1 : 0);
}).catch(e=>{ console.error(e);app.exit(2); });

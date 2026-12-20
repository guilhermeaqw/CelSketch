// Run with node_modules/.bin/electron scripts/ribbonInk.test.cjs [baseline revision]
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const ts=require('typescript');
const profile=process.env.CELSKETCH_TEST_PROFILE||fs.mkdtempSync(path.join(os.tmpdir(),'ribbon-test-'));
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const file='src/utils/pressureInk.ts';
process.chdir(path.resolve(__dirname,'..'));
const base=process.argv[2]?require('node:child_process').execFileSync('git',['show',process.argv[2]+':'+file],{encoding:'utf8'}):fs.readFileSync('scripts/fixtures/ribbon-baseline.ts.txt','utf8');
const current=fs.readFileSync(file,'utf8');
const sources={};
// Topological order: each module's imports must already be loaded below.
// brushTips -> brushTipCache -> memoryGovernor -> memoryBudget/memoryIdle
// -> renderQuality.
for(const name of ['brushColor','renderQuality','memoryBudget','memoryIdle','memoryGovernor','brushTipCache','brushTips','variableRibbon','brushGeometry','responseCurve','brushProgram']){
  sources[name]=fs.readFileSync('src/utils/'+name+'.ts','utf8');
}
sources.base=base;
sources.current=current;
for(const name in sources) sources[name]=ts.transpile(sources[name],{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function compare(sources){
  const modules={};
  for(const name in sources){
    modules[name]={};
    new Function('exports','require',sources[name])(modules[name],id=>modules[id.slice(2).replace(/\.ts$/,'')]);
  }
  const {renderVariableWidthRibbon}=modules.brushGeometry;
  const canvas=document.createElement('canvas');
  canvas.width=1000;canvas.height=600;
  const ctx=canvas.getContext('2d');
  const results=[];
  for(const [size,n,turns,pulse] of [[12,3000,4,false],[42,4000,6,false],[24,6000,8,true]]){
    const points=Array.from({length:n},(_,i)=>{
      const t=i/(n-1);
      return {x:70+860*t,y:300+210*Math.sin(turns*t*6.28),pressure:.55+.4*Math.cos(i*.031),elapsedMs:i};
    });
    const mapping={opacity:[.2,.9],inkCode:pulse?[{kind:'time',wave:'pulse',frequency:3,amount:1}]:undefined};
    function render(name,outline=false){
      ctx.clearRect(0,0,1000,600);
      ctx.save();
      modules[name].ribbonInk(ctx,points,size,'#285596',mapping,false);
      if(outline)renderVariableWidthRibbon(ctx,points,p=>size*(.1+.4*p),undefined,true);
      else ctx.fillRect(0,0,1000,600);
      ctx.restore();
      return ctx.getImageData(0,0,1000,600).data;
    }
    render('base');render('current');
    const ref=render('base',true), actual=render('current',true);
    if(!ref.some(v=>v))throw Error('Empty reference');
    // Time the opacity pattern and synchronous readback separately from outline geometry.
    let diff=0;
    for(let i=0;i<ref.length;i+=4)if(ref[i]!==actual[i]||ref[i+1]!==actual[i+1]||ref[i+2]!==actual[i+2]||ref[i+3]!==actual[i+3])diff++;
    const times={base:[],current:[]};
    for(let j=0;j<14;j++){
      for(const name of j%2?['base','current']:['current','base']){
        const start=performance.now();
        render(name);
        if(j>=3)times[name].push(performance.now()-start);
      }
    }
    const median=a=>+a.sort((a,b)=>a-b)[5].toFixed(2);
    results.push({size,n,pulse,diff,base:median(times.base),current:median(times.current)});
  }
  // Compare successive live updates with a full redraw, including a moving
  // tail, crossings, shrinking paths and overflow of the segment list.
  const path=Array.from({length:1100},(_,i)=>({
    x:400+245*Math.sin(i/42),y:280+195*Math.sin(i/21),pressure:.5+.46*Math.sin(i/13),elapsedMs:i*8
  }));
  let previews=0,worstAlpha=0,mostPixels=0;
  for(const size of [11,12,28]){
    for(const n of [99,100,101,380,386,390,401,410,395,400,1020,1100,402,401,401,...Array.from({length:60},(_,i)=>402+i*9)]){
      const subset=path.slice(0,n);
      const mapping={opacity:[.2,.9],inkCode:size===12?[{kind:'time',wave:'pulse',frequency:3,amount:1}]:undefined};
      function preview(name){
        ctx.clearRect(0,0,1000,600);
        ctx.save();
        modules[name].ribbonInk(ctx,subset,size,'#285596',mapping,true);
        renderVariableWidthRibbon(ctx,subset,p=>size*(.1+.4*p),undefined,true,name==='current');
        ctx.restore();
        return ctx.getImageData(0,0,1000,600).data;
      }
      const ref=preview('base'),actual=preview('current');
      let max=0,diff=0;
      for(let i=3;i<ref.length;i+=4){
        const delta=Math.abs(ref[i]-actual[i]);
        max=Math.max(delta,max);
        if(delta)diff++;
      }
      previews++;
      worstAlpha=Math.max(worstAlpha,max);
      mostPixels=Math.max(mostPixels,diff);
      // Live edge antialiasing only. Final RGBA checks above remain exact.
      if(max>5 || diff>16)results.push({size,n,diff,max});
    }
  }
  results.push({previews,worstAlpha,mostPixels});
  return results;
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadURL('about:blank');
  const result=await win.webContents.executeJavaScript('('+compare.toString()+')('+JSON.stringify(sources)+')');
  console.log(JSON.stringify(result));
  app.exit(result.some(r=>r.diff)?1:0);
}).catch(e=>{console.error(e);app.exit(1)});

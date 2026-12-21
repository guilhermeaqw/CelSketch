const {app,BrowserWindow}=require('electron');
const {build}=require('esbuild');
const {execFileSync}=require('node:child_process');
const path=require('node:path');

async function bundle(name,revision){
  const plugins=revision?[{
    name:'baseline',
    setup(builder){
      builder.onLoad({filter:/[\\/](paintBrush|pressureInk|brushProgram)\.ts$/},({path:file})=>{
        const relative=path.relative(process.cwd(),file).split(path.sep).join('/');
        const contents=execFileSync('git',['show',revision+':'+relative],{encoding:'utf8',windowsHide:true});
        return {contents,loader:'ts'};
      });
    }
  }]:[];
  return (await build({
    stdin:{contents:"export * from './src/utils/paintBrush'; export * from './src/utils/brushProgram'",resolveDir:process.cwd()},
    bundle:true,write:false,format:'iife',globalName:name,plugins,define:{'import.meta.env.DEV':'false'}
  })).outputFiles[0].text;
}

function compare(){
  const canvas=document.createElement('canvas');
  canvas.width=320;
  canvas.height=160;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const rows=[];
  function measure(label,run){
    const times=[[],[]];
    for(let i=0;i<24;i++){
      for(const index of i%2?[0,1]:[1,0]){
        const start=performance.now();
        const result=run(index?after:before);
        const elapsed=performance.now()-start;
        if(!index)measure.reference=result;
        else measure.current=result;
        if(i>=4)times[index].push(elapsed);
      }
      if(measure.reference!==measure.current)throw Error(label+' mismatch');
    }
    const [base,current]=times.map(t=>t.sort((a,b)=>a-b)[10]);
    rows.push({label,base,current});
  }
  const code=[
    {kind:'curve',curve:[.2,.7]},{kind:'curve',curve:[.4,.8]},
    {kind:'math',op:'multiply',a:0,b:1},{kind:'mix',a:0,b:2,weight:.4}
  ];
  const graph={nodes:[{kind:'math',inputs:[0,1],percent:50,op:'multiply'}]};
  const curves=[[.2,.7],[.4,.8]];
  for(const id of [0,3]){
    measure(id?'compile math':'compile direct curve',api=>{
      const compile=api.compileProgram;
      let length=0;
      for(let i=0;i<50000;i++)length+=compile(graph,id,curves)?.length??0;
      return length;
    });
  }
  for(const varying of [false,true]){
    measure(varying?'variable pressure':'fixed pressure',api=>{
      const evaluate=api.evaluate;
      let sum=0;
      for(let i=0;i<150000;i++)sum+=evaluate(code,varying?(i%97)/97:.5,i,7,2,i);
      return sum;
    });
  }
  function render(api,stroke,offset){
    ctx.resetTransform();
    ctx.fillStyle='#ff0022';
    ctx.fillRect(0,0,160,160);
    ctx.fillStyle='#2266ff';
    ctx.fillRect(160,0,160,160);
    ctx.setTransform(1,.05,.1,1,offset,0);
    api.paintBrush(ctx,stroke,'#fff',1,true,false);
    return ctx.getImageData(0,0,320,160).data;
  }
  let checks=0;
  for(const preset of ['blur_drag','blur_soft','blur_smudge','smudge:test']){
    const stroke={tool:'brush',preset,size:35,opacity:.9,
      pressureMapping:{sizeCode:code,opacity:[.3,.85]},
      points:Array.from({length:101},(_,i)=>({x:i*6-140,y:66+32*Math.sin(i/12),pressure:.85}))};
    for(const offset of [-800,-320,0,300,720]){
      render(before,stroke,offset);
      render(after,stroke,offset);
      const ref=render(before,stroke,offset);
      const actual=render(after,stroke,offset);
      if(ref.some((v,i)=>actual[i]!==v))throw Error(preset+' pixel mismatch '+offset);
      checks++;
    }
    if(preset==='blur_drag'){
      measure('visible drag x10',api=>{
        for(let i=0;i<10;i++)render(api,stroke,0);
      });
      stroke.points=Array.from({length:4096},(_,i)=>({x:i*5,y:70,pressure:.85}));
      ctx.setTransform(1,0,0,1,720,0);
      measure('offscreen drag x20',api=>{
        for(let i=0;i<20;i++)api.paintBrush(ctx,stroke,'#fff',1,true,false);
      });
    }
  }
  return {checks,rows};
}

app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadURL('about:blank');
  win.webContents.on('console-message',(_event,level,message)=>{if(level===3)console.error(message)});
  const result=await win.webContents.executeJavaScript(
    'try{'+await bundle('before',process.argv[2]||'HEAD')+'\n'+await bundle('after')+'\n('+compare+')()}catch(e){console.error(e.stack);throw e}');
  console.log(JSON.stringify(result));
  app.exit(0);
}).catch(err=>{
  console.error(err);
  app.exit(1);
});

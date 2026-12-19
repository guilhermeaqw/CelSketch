const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
function compare({restoreDraft,renderStroke,appendHistoryStrokes}){
  const width=1536,height=1024;
  function surface(){
    return Object.assign(document.createElement('canvas'),{width,height}).getContext('2d');
  }
  const base=surface(), expected=surface(), actual=surface();
  base.fillStyle='#377ea689';
  base.fillRect(67,0,1200,height);
  const original=actual.drawImage.bind(actual);
  let regions=0, frames=0;
  actual.drawImage=(...args)=>{if(args.length===9) regions++;original(...args)};
  for(const preset of ['sai_pen','node_kuro','default','eraser']){
    let marks=[{}];
    const draft={tool:'brush',size:34,opacity:.81,minSizeRatio:.05,color:'#996600',smoothing:40,
      points:[],preset,pressureMapping:{size:[.2,.74],opacity:[.3,.8]}};
    if(preset==='eraser'){draft.tool='eraser';draft.preset='sai_pen';base.fillRect(0,0,width,height)}
    if(preset==='default'){draft.preset='sai_pen';delete draft.pressureMapping;}
    for(let i=0;i<16;i++){
      if(i===7)draft.points.length=0;
      if(i===10){marks=[{}];base.clearRect(0,0,width,height)}
      if(i===14)draft.points.length=1;
      draft.points.push({x:i===13?1500:120+i*24,y:120+Math.sin(i)*55,pressure:(i%6+1)/6});
      const before=regions;
      if(i===4){
        const committed={...draft,points:[...draft.points,{x:680,y:180,pressure:1}]};
        renderStroke(base,committed);
        marks=appendHistoryStrokes(marks,[committed]);
        draft.points=[{x:900,y:350,pressure:.6}];
      }
      expected.clearRect(0,0,width,height);
      expected.drawImage(base.canvas,0,0);
      restoreDraft(actual,draft,marks,i>=12?1:0,()=>base.canvas,i!==6);
      if(i===4 && regions-before!==2)throw Error('Must restore preview and final footprint');
      for(const c of [expected,actual])renderStroke(c,draft,undefined,1,true);
      const a=new Uint32Array(expected.getImageData(0,0,width,height).data.buffer);
      const b=new Uint32Array(actual.getImageData(0,0,width,height).data.buffer);
      for(let j=0;j<a.length;j++)if(a[j]!==b[j])throw Error([preset,i,j,a[j],b[j]].join(' '));
      frames++;
    }
  }
  const marks=[{}];
  const stroke={tool:'brush',preset:'sai_pen',size:18,color:'#115599',opacity:.7,points:[]};
  for (const [i,scale] of [.25,.25,.25,.5,.5,.1,.1].entries()) {
    const matrix=new DOMMatrix([scale,0,0,scale,103.5,48.75]);
    const view={matrix,key:matrix.toString()};
    stroke.points.push({x:1800+i*50,y:840,pressure:.8});
    expected.clearRect(0,0,width,height);
    expected.drawImage(base.canvas,0,0);
    const before=regions;
    restoreDraft(actual,stroke,marks,2,()=>base.canvas,true,false,view);
    if ((regions>before)!==[1,2,4].includes(i)) throw Error('Unexpected restore at sample '+i);
    for (const ctx of [actual,expected]) {
      ctx.save();ctx.setTransform(matrix);renderStroke(ctx,stroke,undefined,1,true);ctx.restore();
    }
    const pixels=c=>new Uint32Array(c.getImageData(0,0,width,height).data.buffer);
    const a=pixels(actual),b=pixels(expected);
    if(a.some((v,j)=>v!==b[j])) throw Error('Zoom restore mismatch '+i);
  }
  return {regions,frames};
}
app.whenReady().then(async()=>{
  const source=buildSync({stdin:{contents:"export * from './src/tiles/draftRestore'; export {appendHistoryStrokes} from './src/store/historyBudget'; export {renderStroke} from './src/utils/strokePainter'",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'browser',format:'iife',globalName:'paint',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const result=await win.webContents.executeJavaScript(source+'\ntry{('+compare+')(paint)}catch(e){e.stack}');
  console.log(result);
  assert.ok(result.regions>=30);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

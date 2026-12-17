import { TileProjection } from '../../src/tiles/projection';
import { presentProjection } from '../../src/tiles/presentation';
import { renderFrameToCanvas } from '../../src/utils/frameRenderer';
import { fixture, mark } from './fixture';
import { canvas, navigator, reference } from './reference';
import { verifyRetention } from './retention';

function summary(times:number[]) {
  if (!times.length) return [];
  times.sort((a,b)=>a-b);
  return [.5,.95,1].map(p=>+times[Math.ceil(p*times.length)-1].toFixed(2));
}

function sync(c:HTMLCanvasElement){
  c.getContext('2d')!.getImageData(0,0,1,1);
}

async function scene(mode:string,size:number,w:number,h:number,count:number,preview:string){
  const layers = fixture(w,h,count);
  const engine = mode==='tiles' ? new TileProjection(w,h,size) : reference(w,h);
  const nav = canvas(320,180);
  const edits:number[] = [], previews:number[] = [];
  let cold=0, touched=0, painted=0;
  for(let i=0;i<=20;i++){
    if(i) layers[0]={...layers[0],frames:{1:[...layers[0].frames[1],mark(w,h,i)]}};
    const start = performance.now();
    const image = engine.update([...layers],1);
    if(!image) throw Error('Unexpected fallback '+count);
    sync(image);
    const elapsed = performance.now()-start;
    if(!i) cold=elapsed;
    else {
      edits.push(elapsed);
      if(engine instanceof TileProjection){
        touched+=engine.stats.tiles;
        painted+=engine.stats.strokes;
      }
    }
    if(i%4===0 && preview!=='off'){
      const t=performance.now();
      if(mode!=='reference' && preview!=='separate') presentProjection(image,nav,null);
      else navigator(layers,nav,w,h);
      sync(nav);
      previews.push(performance.now()-t);
      await new Promise(resolve=>setTimeout(resolve,10));
    }
  }
  engine.dispose();
  nav.width=0;
  return {w,count,cold:+cold.toFixed(2),edit:summary(edits),nav:summary(previews),touched,painted};
}

function verify(size:number,w=769,h=437){
  const layers=fixture(w,h,31);
  const engine=new TileProjection(w,h,size);
  function pixels(source:HTMLCanvasElement){
    const copy=canvas(w,h).getContext("2d")!;
    copy.drawImage(source,0,0);
    const bytes=copy.getImageData(0,0,w,h).data;
    copy.canvas.width=0;
    return bytes;
  }
  const oracle=canvas(w,h);
  const checks:Record<string,number[]>={};
  function compare(label:string){
    const actual=engine.update([...layers],1);
    if(!actual) throw Error('Fallback '+label);
    renderFrameToCanvas(oracle,layers,1,w,h,null,false);
    const a=pixels(actual);
    const b=pixels(oracle);
    let different=0,max=0;
    for(let i=0;i<a.length;i++){
      const d=Math.abs(a[i]-b[i]);
      if(d) different++;
      max=Math.max(max,d);
    }
    checks[label]=[different,max];
  }
  compare('cold');
  const before=layers[0];
  const pen=mark(w,h,4);
  const after={...before,frames:{1:[...before.frames[1],pen]}};
  layers[0]=after;
  compare('append');
  layers[0]={...after,frames:{1:[...after.frames[1],mark(w,h,5)]}};
  compare('extend');
  const original=layers[3];
  layers[3]={...original,frames:{1:[{...pen,color:'#278eff',opacity:.8}]}};
  compare('under');
  layers[3]=original;
  compare('underUndo');
  layers[0]=before;
  compare('undo');
  layers[0]=after;
  compare('redo');
  layers[0]={...after,frames:{1:[...after.frames[1],{...pen,id:'erase',tool:'eraser',preset:undefined,size:3}]}};
  compare('erase');
  layers[0]={...after,opacity:.45};
  compare('opacity');
  layers[0]={...after,visible:false};
  compare('hidden');
  layers[0]=after;
  layers.reverse();
  compare('reverse');
  layers.pop();
  compare('remove');
  const nav = canvas(320,180);
  const expected = canvas(320,180);
  const source = engine.update(layers,1)!;
  if(engine.stats.tiles || engine.stats.strokes) throw Error('Unchanged document repainted');
  for (const paper of [null,'#eeeeee']){
    presentProjection(source,nav,paper);
    presentProjection(oracle,expected,paper);
    const a=nav.getContext('2d')!.getImageData(0,0,320,180).data;
    const b=expected.getContext('2d')!.getImageData(0,0,320,180).data;
    if(a.some((v,i)=>v!==b[i])) throw Error('Shared projection mismatch');
  }
  layers[0]={...before,frames:{1:[{...pen,preset:'node_kuro',size:46}]}};
  compare('kuro');
  layers[0]={...before,frames:{1:[{...pen,size:95,points:[
    {x:-40,y:23,pressure:1},{x:330,y:150,pressure:.8},{x:800,y:400,pressure:.4}
  ]}]}};
  compare('edges');
  layers[0]={...before,frames:{1:[]}};
  compare('clearForeground');
  if(engine.update([{...before,clippingMask:true}],1)!==null) throw Error('Unsafe clip');
  compare('restore');
  layers.length=0;
  compare('empty');
  engine.dispose();
  if(new TileProjection(8192,8192,size).update([],1)!==null) throw Error('Budget exceeded');
  for(const [label,[diff,max]] of Object.entries(checks)){
    if(diff) throw Error(label+' differed in '+diff+' channels, max '+max);
  }
  return checks;
}

export async function run(mode:string,size:number,only=0,preview="auto"){
  if(mode==='verify') return {small:verify(size),large:verify(size,2113,1433),retention:verifyRetention(size)};
  const cases=[];
  for(const [w,h,n] of [[960,540,1],[1920,1080,502],[3840,2160,31],[960,540,1502]]){
    if(only && n!==only) continue;
    // Select before allocation. Never keep both engines alive for one document.
    const selected = mode==='adaptive' ? (w*h>1920*1080 || n>1000 ? 'shared' : 'tiles') : mode;
    cases.push({...await scene(selected,size,w,h,n,preview),selected});
  }
  return {cases,preview};
}

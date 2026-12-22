import {useEffect,useRef,useState} from 'react';
import {useHarmonyStore as store,type HarmonyState} from '../store/useHarmonyStore';
import {getEffectiveFrameStrokes} from '../utils/layerResolver';
import {extractAllMaskContours} from '../utils/maskContours';
import {renderPreview} from './HistoryViewer';

export function regions(bits:Uint16Array,w:number){
  // Label each connected patch once. Disconnected pieces with identical coverage
  // remain independent even when they belong to the same pair of shapes.
  const labels=new Uint32Array(bits.length),queue=new Uint32Array(bits.length);
  let count=0;
  for(let i=0;i<bits.length;i++){
    const v=bits[i];
    if(!v||labels[i])continue;
    labels[i]=++count;
    let head=0,tail=1;
    queue[0]=i;
    while(head<tail){
      const p=queue[head++],x=p%w;
      if(x)visit(p-1);
      if(x<w-1)visit(p+1);
      visit(p-w);visit(p+w);
    }
    function visit(k:number){
      if(bits[k]===v&&!labels[k]){labels[k]=count;queue[tail++]=k}
    }
  }
  return labels;
}

export async function buildRegions(s:HarmonyState,threshold:number,signal:AbortSignal){
  const set=new Set(s.selectedLayerIds.length?s.selectedLayerIds:[s.activeLayerId]);
  let layers=s.layers.filter(l=>set.has(l.id)&&l.type==='drawing'&&!l.adjustment);
  if(!layers.length)throw Error('Selecione camadas de desenho.');
  if(layers.length===1){
    const l=layers[0],strokes=getEffectiveFrameStrokes(l,s.currentFrame);
    const shapes=strokes.filter(st=>['ellipse','rectangle','star','polygon'].includes(st.tool));
    if(shapes.length>=2 && shapes.length===strokes.length)layers=shapes.map(st=>({...l,frames:{[s.currentFrame]:[{...st,filled:true}]}}));
  }
  if(layers.length>16)throw Error('Selecione até 16 formas ou camadas.');
  const work=document.createElement('canvas');
  let bits=new Uint16Array();
  const limit=Math.min(4096,Math.max(s.canvasWidth,s.canvasHeight*1.6));
  for(const [i,l] of layers.entries()){
    await renderPreview({...s,activeSelectionPolys:null,infiniteCanvas:false,
      postProcess:{...s.postProcess,enabled:false},layers:[{...l,parentId:null,visible:true,solo:false,clippingMask:false}]
    },work,signal,limit,true);
    if(signal.aborted)throw Error();
    const pixels=work.getContext('2d')!.getImageData(0,0,work.width,work.height).data;
    if(!i)bits=new Uint16Array(work.width*work.height);
    for(let j=0;j<bits.length;j++)if(pixels[j*4+3]>=threshold)bits[j]|=1<<i;
    await new Promise(r=>setTimeout(r,0));
    if(signal.aborted)throw Error();
  }
  const {width:w,height:h}=work;
  work.width=0;
  if(!bits.some(Boolean))throw Error('Nenhuma região encontrada. Reduza o limiar ou selecione outras camadas.');
  return {w,h,labels:regions(bits,w)};
}

export function ShapeBuilder({s,close}:{s:HarmonyState;close:()=>void}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [data,set]=useState<Awaited<ReturnType<typeof buildRegions>>>();
  const [threshold,change]=useState(80);
  const [remove,subtract]=useState(false);
  const [error,warn]=useState('');
  const [size,total]=useState(0);
  const selected=useRef(new Set<number>());
  const hover=useRef(0);
  const last=useRef<{x:number;y:number}>();
  useEffect(()=>{
    const job=new AbortController();
    set(undefined);warn('');selected.current.clear();total(0);hover.current=0;
    const timer=setTimeout(()=>buildRegions(s,threshold,job.signal).then(d=>{
      if(!job.signal.aborted)set(d);
    },e=>{if(!job.signal.aborted)warn(e.message)}),130);
    return ()=>{clearTimeout(timer);job.abort()};
  },[threshold,s]);
  function paint(){
    if(!data||!canvas.current)return;
    const {labels,w,h}=data;
    const c=canvas.current,ctx=c.getContext('2d')!;
    const image=ctx.createImageData(c.width,c.height);
    const pixels=new Uint32Array(image.data.buffer);
    const scaleX=w/c.width,scaleY=h/c.height;
    for(let y=0,k=0;y<c.height;y++){
      const row=Math.floor(y*scaleY)*w;
      for(let x=0;x<c.width;x++,k++){
        const i=row+Math.floor(x*scaleX),id=labels[i];
        if(id)pixels[k]=id===hover.current?0xff88ddff:selected.current.has(id)?0xffe9aa60:
          labels[i-1]!==id||labels[i-w]!==id||labels[i+1]!==id||labels[i+w]!==id?0xff333333:0xffaaaaaa;
      }
    }
    ctx.putImageData(image,0,0);
  }
  useEffect(paint,[data]);
  function point(e:React.PointerEvent<HTMLCanvasElement>,drag:boolean){
    if(!data)return;
    const {w,h,labels}=data,r=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-r.left)*w/r.width,y=(e.clientY-r.top)*h/r.height;
    const at=(a:number,b:number)=>a>=0&&b>=0&&a<w&&b<h?labels[Math.floor(b)*w+Math.floor(a)]:0;
    const id=at(x,y);
    if(drag){
      const p=last.current??{x,y};
      const n=Math.max(1,Math.ceil(Math.hypot(x-p.x,y-p.y)));
      for(let j=1;j<=n;j++){
        const v=at(p.x+(x-p.x)*j/n,p.y+(y-p.y)*j/n);
        if(v)(remove||e.altKey)?selected.current.delete(v):selected.current.add(v);
      }
      last.current={x,y};total(selected.current.size);
    }else if(id===hover.current)return;
    hover.current=id;paint();
  }
  function commit(fill:boolean){
    if(!data||!size)return;
    const now=store.getState();
    if(now.layers!==s.layers||now.currentFrame!==s.currentFrame||now.activeSceneId!==s.activeSceneId||
      now.canvasWidth!==s.canvasWidth||now.canvasHeight!==s.canvasHeight)return warn('O projeto mudou. Reabra o construtor.');
    const {w,h,labels}=data;
    const mask=Uint8Array.from(labels,id=>selected.current.has(id)?1:0);
    if(!fill){
      const polys=extractAllMaskContours(mask,w,h,1,true);
      for(const poly of polys)for(const p of poly){p.x*=s.canvasWidth/w;p.y*=s.canvasHeight/h}
      if(!polys.length)return warn('Selecione uma região.');
      s.setActiveSelectionPoly(polys[0],false,polys);
    }else{
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const ctx=c.getContext('2d')!;
      const img=ctx.createImageData(w,h);
      for(let i=0;i<mask.length;i++)img.data[4*i+3]=mask[i]*255;
      ctx.putImageData(img,0,0);
      ctx.globalCompositeOperation='source-in';ctx.fillStyle=s.activeColor;ctx.fillRect(0,0,w,h);
      s.importImageLayer('Forma',c.toDataURL(),0,0,s.canvasWidth,s.canvasHeight);
    }
    close();
  }
  const scale=data?Math.min(1,1200/data.w,850/data.h):1;
  return <>
    <p>Arraste pelas regiões para unir. Segure Alt para retirar. Use formas na camada ativa ou selecione várias camadas.</p>
    <div className="art-actions">
      <button aria-pressed={!remove} onClick={()=>subtract(false)}>Unir</button>
      <button aria-pressed={remove} onClick={()=>subtract(true)}>Subtrair</button>
      <button onClick={()=>{selected.current.clear();total(0);paint()}}>Limpar</button>
      <label>Limiar de opacidade <input type="range" min={1} max={255} value={threshold} onChange={e=>change(+e.target.value)}/></label>
    </div>
    {error&&<p role="alert">{error}</p>}
    {data?<><canvas className="art-preview" ref={canvas} width={Math.max(1,Math.round(data.w*scale))} height={Math.max(1,Math.round(data.h*scale))}
      onPointerDown={e=>{if(!e.button){e.currentTarget.setPointerCapture(e.pointerId);last.current=undefined;point(e,true)}}}
      onPointerMove={e=>point(e,e.currentTarget.hasPointerCapture(e.pointerId))}
      onPointerLeave={()=>{hover.current=0;paint()}}/>
      {(data.w!==s.canvasWidth||data.h!==s.canvasHeight)&&<small>Resolução das regiões · {data.w} × {data.h} px</small>}</>:!error&&<p>Calculando regiões…</p>}
    <footer><span>{size} selecionadas</span>
      <button disabled={!size} onClick={()=>commit(false)}>Criar seleção</button>
      <button className="art-primary" disabled={!size} onClick={()=>commit(true)}>Preencher em nova camada</button>
    </footer>
  </>;
}
import {useEffect,useState} from 'react';
import {switchBrush,type HarmonyState} from '../store/useHarmonyStore';
import {getSelectionBounds,traceSelectionPath} from '../utils/selectionUtils';
import {renderPreview} from './HistoryViewer';

type Tip={id:string;name:string;texture:string;url:string};
function library(change?:Tip|string){
  return new Promise<Tip[]>((resolve,reject)=>{
    const req=indexedDB.open('cs-art-tips',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('tips',{keyPath:'id'});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('tips',change?'readwrite':'readonly');
      const table=tx.objectStore('tips');
      if(typeof change==='string')table.delete(change);
      else if(change)table.put(change);
      const result=table.getAll();
      tx.oncomplete=()=>{db.close();resolve(result.result)};
      tx.onabort=()=>{db.close();reject(tx.error)};
    };
  });
}

export async function tipFromLayer(s:HarmonyState,signal:AbortSignal){
  const layer=s.layers.find(l=>l.id===s.activeLayerId && l.type==='drawing'&&!l.adjustment);
  if(!layer)throw Error('Selecione uma camada de desenho.');
  const work=document.createElement('canvas');
  const {activeSelectionPolys:polys,activeSelectionInverted:inv,canvasWidth:w,canvasHeight:h}=s;
  const box=polys&&getSelectionBounds(polys,inv,w,h);
  const unit=Math.max(1,box?Math.max(box.maxX-box.minX,box.maxY-box.minY):Math.max(w,h));
  await renderPreview({...s,infiniteCanvas:false,activeSelectionPolys:null,
    layers:[{...layer,parentId:null,visible:true,clippingMask:false,solo:false}],postProcess:{...s.postProcess,enabled:false}
  },work,signal,Math.min(4096,Math.max(w,h*1.6)*Math.min(1,640/unit)),true);
  if(signal.aborted)throw Error();
  const ctx=work.getContext('2d')!;
  if(polys?.length){
    ctx.scale(work.width/w,work.height/h);
    traceSelectionPath(ctx,polys,inv,w,h);
    ctx.globalCompositeOperation='destination-in';
    ctx.fill('evenodd');
  }
  const {width,height}=work;
  const data=ctx.getImageData(0,0,width,height).data;
  let x=width,y=height,r=0,b=0;
  for(let i=3;i<data.length;i+=4)if(data[i]){
    const a=(i>>2)%width,t=Math.floor((i>>2)/width);
    x=Math.min(x,a);y=Math.min(y,t);r=Math.max(r,a+1);b=Math.max(b,t+1);
  }
  if(r<=x)throw Error('Não há tinta nessa área da camada.');
  const side=Math.max(r-x,b-y);
  const out=document.createElement('canvas');
  const k=(out.width=out.height=Math.min(512,side))/side;
  out.getContext('2d')!.drawImage(work,x,y,r-x,b-y,(side-r+x)*k/2,(side-b+y)*k/2,(r-x)*k,(b-y)*k);
  work.width=0;
  return out.toDataURL();
}

export function TipLibrary({s,close}:{s:HarmonyState;close:()=>void}){
  const [name,setName]=useState(s.layers.find(l=>l.id===s.activeLayerId)?.name??'');
  const [texture,group]=useState('');
  const [tips,set]=useState<Tip[]>([]);
  const [url,preview]=useState('');
  const [error,warn]=useState('');
  const [busy,wait]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    library().then(set,()=>warn('Biblioteca indisponível.'));
    tipFromLayer(s,controller.signal).then(preview,e=>warn(e.message));
    return ()=>controller.abort();
  },[s]);
  async function change(value:Tip|string){
    wait(true);
    try{set(await library(value));if(typeof value!=='string')activate(value)}
    catch{warn('Não foi possível atualizar a biblioteca local.')}
    finally{wait(false)}
  }
  function activate(t:Tip){
    switchBrush(false);
    setTimeout(()=>window.dispatchEvent(new CustomEvent('celsketch:use-tip',{detail:t})),0);
    close();
  }
  return <>
    <p>{s.activeSelectionPolys?.length?'Seleção da camada ativa':'Camada ativa'} · A ponta mantém as cores da pintura.</p>
    <div className="art-actions">
      {url&&<img src={url} alt="Ponta" width="54" height="54" style={{background:'#999'}}/>}
      <input aria-label="Nome do pincel" placeholder="Nome do pincel" value={name} onChange={e=>setName(e.target.value)}/>
      <input aria-label="Textura" placeholder="Textura (opcional)" value={texture} onChange={e=>group(e.target.value)}/>
      <button className="art-primary" disabled={busy||!name.trim()||!url} onClick={()=>change({
        id:crypto.randomUUID(),url,name:name.trim(),texture:texture.trim()||'Geral'
      })}>Salvar e usar</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {[...new Set(tips.map(t=>t.texture))].sort().map(key=><section key={key}>
      <h4>{key}</h4><div className="tips">{tips.filter(t=>t.texture===key).map(t=><div key={t.id}>
        <button disabled={busy} onClick={()=>activate(t)}><img src={t.url} alt=""/>{t.name}</button>
        <button disabled={busy} onClick={()=>{if(confirm('Remover '+t.name+' da biblioteca?'))void change(t.id)}}>Remover</button>
      </div>)}</div></section>)}
  </>;
}
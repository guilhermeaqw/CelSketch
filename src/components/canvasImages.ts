import {useHarmonyStore as store} from '../store/useHarmonyStore';
import {getCachedImage} from '../utils/layerResolver';
import {droppedImageSources} from './droppedImageSources';

export function imageURL(blob:Blob){
  if(blob.size>64*1024*1024)throw new RangeError('Imagem maior que 64 MB.');
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function imageSize(url:string){
  const image=getCachedImage(url);
  await image.decode();
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!w||!h||w*h>33554432)throw new RangeError('Dimensões de imagem incompatíveis.');
  return {w,h};
}

export function viewCenter(s:ReturnType<typeof store.getState>){
  const p=new DOMMatrix().translate(s.panX,s.panY).rotate(s.rotation)
    .scale(s.flipX?-s.zoom:s.zoom,s.zoom).inverse().transformPoint({x:0,y:0});
  return {x:s.canvasWidth/2+(s.infiniteCanvas?p.x:0),y:s.canvasHeight/2+(s.infiniteCanvas?p.y:0)};
}

async function insert(input:File[]|DataTransfer,open:boolean,point?:{x:number;y:number}){
  const start=store.getState();
  const files=Array.from(Array.isArray(input)?input:input.files).filter(f=>f.type.startsWith('image/')||/\.(png|jpg|jpeg|webp|gif|avif|bmp)$/i.test(f.name));
  let remote:string|undefined;
  if(!files.length&&!Array.isArray(input)){
    for(const source of droppedImageSources(input)){
      remote=source.startsWith('data:')?source:await window.harmonyAPI?.refImportImage?.(source).catch(()=>null) || undefined;
      if(remote)break;
    }
  }
  if(!files.length&&!remote)throw Error('Imagem indisponível.');
  let active=start.activeLayerId;
  for(const file of files.length?files:[undefined]){
    const url=file?await imageURL(file):remote!;
    const name=file?.name.replace(/\.[^.]+$/,'')||'Imagem';
    const {w,h}=await imageSize(url);
    const s=store.getState();
    if(s.activeSceneId!==start.activeSceneId||s.currentFrame!==start.currentFrame||active!==s.activeLayerId)return;
    if(open){
      if(w>10240||h>10240)throw Error('O limite da tela é 10240 px por lado. Insira como camada.');
      s.createNewScene(name,w,h,s.fps,1);
    }
    const target=store.getState();
    const center=point??viewCenter(target);
    target.importImageLayer(name,url,Math.round(center.x-w/2),Math.round(center.y-h/2),w,h);
    active=store.getState().activeLayerId;
  }
}
export function importImages(input:File[]|DataTransfer,open=false,point?:{x:number;y:number}){
  void insert(input,open,point).catch(e=>window.alert(e instanceof DOMException?'Não foi possível abrir a imagem.':e.message));
}
export function watchImages(){
  const choose=(e:Event)=>{
    const open=(e as CustomEvent).detail==='open';
    const input=document.createElement('input');
    input.type='file';
    input.multiple=!open;
    input.accept='image/png,image/jpeg,image/webp,image/avif,image/bmp,image/gif';
    input.onchange=()=>{if(input.files?.length)importImages(Array.from(input.files),open)};
    input.click();
  };
  window.addEventListener('celsketch:image',choose);
  return ()=>window.removeEventListener('celsketch:image',choose);
}

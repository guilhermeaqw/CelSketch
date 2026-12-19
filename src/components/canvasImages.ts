import {useHarmonyStore as store} from '../store/useHarmonyStore';
import {readImages,imageError} from './imageInput';
import {openImages} from './projectImageDrop';
export {imageURL,imageSize} from './imageInput';

export function viewCenter(s:ReturnType<typeof store.getState>){
  const p=new DOMMatrix().translate(s.panX,s.panY).rotate(s.rotation)
    .scale(s.flipX?-s.zoom:s.zoom,s.zoom).inverse().transformPoint({x:0,y:0});
  return {x:s.canvasWidth/2+(s.infiniteCanvas?p.x:0),y:s.canvasHeight/2+(s.infiniteCanvas?p.y:0)};
}

async function insert(input:File[]|DataTransfer,point?:{x:number;y:number}){
  const start=store.getState();
  let active=start.activeLayerId;
  for await(const {name,width:w,height:h,imageDataUrl:url} of readImages(input)){
    const target=store.getState();
    if(target.activeSceneId!==start.activeSceneId || target.currentFrame!==start.currentFrame ||
        active!==target.activeLayerId)return;
    const center=point??viewCenter(target);
    target.importImageLayer(name,url,Math.round(center.x-w/2),Math.round(center.y-h/2),w,h);
    active=store.getState().activeLayerId;
  }
}
export function importImages(input:File[]|DataTransfer,open=false,point?:{x:number;y:number}){
  void (open ? openImages(input) : insert(input,point)).catch(imageError);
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

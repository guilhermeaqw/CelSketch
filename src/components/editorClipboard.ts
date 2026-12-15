import {useHarmonyStore as store} from '../store/useHarmonyStore';
import {getCachedImage} from '../utils/layerResolver';
import type { DrawingLayer, Stroke } from '../types/harmony';

// Preserve editable strokes within the editor. Check the system clipboard after a focus change.
let local:Stroke[]|undefined;
let copiedLayer: DrawingLayer|undefined;
export function copyLayer(){
  const s=store.getState();
  const layer=s.layers.find(l=>l.id===s.activeLayerId);
  if(!layer || layer.type!=='drawing')return;
  // The immutable document already owns these strokes. Clone only when pasted.
  s.setClipboardStrokes([]);
  copiedLayer=layer;
}

export function watchCopies(){
  const blur=()=>{local=undefined};
  window.addEventListener('blur',blur);
  const unsub=store.subscribe((s,p)=>{
    if(s.clipboardStrokes!==p.clipboardStrokes){local=s.clipboardStrokes;copiedLayer=undefined}
  });
  return ()=>{unsub();window.removeEventListener('blur',blur)};
}

async function readImage(){
  if(!navigator.clipboard?.read)return;
  for(const item of await navigator.clipboard.read()){
    const type=item.types.find(t=>t.startsWith('image/'));
    if(!type)continue;
    const blob=await item.getType(type);
    if(blob.size>64*1024*1024)throw new RangeError('Imagem maior que 64 MB');
    return new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result));
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
}

export async function pasteLayer(){
  const s=store.getState();
  let strokes=local;
  if(!strokes){
    let url;
    try{url=await readImage()}catch(error){if(error instanceof RangeError)throw error}
    if(url){
      const image=getCachedImage(url);
      await image.decode();
      const w=image.naturalWidth,h=image.naturalHeight;
      if(w*h>33554432)throw new RangeError('Imagem grande demais');
      const point=new DOMMatrix().translate(s.panX,s.panY).rotate(s.rotation)
        .scale(s.flipX?-s.zoom:s.zoom,s.zoom).inverse().transformPoint({x:0,y:0});
      const x=Math.round((s.canvasWidth-w)/2+(s.infiniteCanvas?point.x:0));
      const y=Math.round((s.canvasHeight-h)/2+(s.infiniteCanvas?point.y:0));
      strokes=[{id:'paste',tool:'image',artLayer:'LA',swatchId:'sw-black',color:'#fff',size:1,
        opacity:1,smoothing:0,points:[{x,y}],imageDataUrl:url,imageX:x,imageY:y,imageW:w,imageH:h}];
    }else strokes=s.clipboardStrokes;
  }
  for(const stroke of strokes){
    if(stroke.imageDataUrl){
      const image=getCachedImage(stroke.imageDataUrl);
      if(!image.complete)await image.decode();
    }
  }
  const now=store.getState();
  if(now.activeSceneId===s.activeSceneId && now.currentFrame===s.currentFrame && now.activeLayerId===s.activeLayerId)
    now.pasteLayer(strokes,strokes===now.clipboardStrokes ? copiedLayer : undefined);
}

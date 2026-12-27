import { layerBlock } from '../store/layerMove';
import {imageURL,imageSize,viewCenter} from './canvasImages';
import {useHarmonyStore as store} from '../store/useHarmonyStore';
import {getCachedImage} from '../utils/layerResolver';
import type { DrawingLayer, Stroke } from '../types/harmony';

// Preserve editable strokes within the editor. Check the system clipboard after a focus change.
let local:Stroke[]|undefined;
let copiedFolder: DrawingLayer[]|undefined;
let copiedLayer: DrawingLayer|undefined;
let copiedMask: DrawingLayer|undefined;
let origin: {scene:string;frame:number}|undefined;

export function hasLayerCopy(){return !!(copiedLayer||copiedFolder)}

export async function writeSelectionPng(png: string) {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return;
    // Reuse the crop's encoded bytes and start the write during the key event.
    const blob = fetch(png).then(response => response.blob());
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  } catch {
    // The editor's own copy remains available if system access is denied.
  }
}

export function copyLayer(){
  const s=store.getState();
  const layer=s.layers.find(l=>l.id===s.activeLayerId);
  if(!layer || (layer.type!=='drawing' && layer.type!=='folder'))return;
  // The immutable document already owns these strokes. Clone only when pasted.
  s.setClipboardStrokes([]);
  origin={scene:s.activeSceneId,frame:s.currentFrame};
  copiedMask=layer.maskLayerId?s.layers.find(l=>l.id===layer.maskLayerId&&l.type==='drawing'):undefined;
  if(layer.type==='folder') copiedFolder=layerBlock(s.layers,[layer.id]).block;
  else copiedLayer=layer;
}

export function watchCopies(){
  const blur=()=>{local=undefined};
  window.addEventListener('blur',blur);
  const unsub=store.subscribe((s,p)=>{
    if(s.clipboardStrokes!==p.clipboardStrokes){local=s.clipboardStrokes;copiedLayer=undefined;copiedFolder=undefined;copiedMask=undefined;origin=undefined}
    // Opening a project through the launcher or file picker can blur the editor.
    else if(s.activeSceneId!==p.activeSceneId && hasLayerCopy())local=s.clipboardStrokes;
  });
  return ()=>{unsub();window.removeEventListener('blur',blur)};
}

async function readImage(){
  if(!navigator.clipboard?.read)return;
  for(const item of await navigator.clipboard.read()){
    const type=item.types.find(t=>t.startsWith('image/'));
    if(!type)continue;
    const blob=await item.getType(type);
    return imageURL(blob);
  }
}

export async function pasteLayer(layerOnly=false){
  const s=store.getState();
  if(layerOnly&&!hasLayerCopy())return;
  let strokes=layerOnly?s.clipboardStrokes:local;
  if(!strokes){
    let url;
    try{url=await readImage()}catch(error){if(error instanceof RangeError)throw error}
    if(url){
      const {w,h}=await imageSize(url);
      const now=store.getState();
      if(now.activeSceneId!==s.activeSceneId||now.currentFrame!==s.currentFrame||now.activeLayerId!==s.activeLayerId)return;
      const p=viewCenter(s);
      const x=Math.round(p.x-w/2),y=Math.round(p.y-h/2);
      now.pasteLayer([{id:crypto.randomUUID(),tool:'image',artLayer:'LA',swatchId:'sw-black',color:'#fff',size:1,
        opacity:1,smoothing:0,points:[{x,y}],imageDataUrl:url,imageX:x,imageY:y,imageW:w,imageH:h}]);
      return;
    }else strokes=s.clipboardStrokes;
  }
  if(copiedFolder && strokes===s.clipboardStrokes){
    const current=store.getState();
    if(current.activeSceneId===s.activeSceneId && current.activeLayerId===s.activeLayerId &&
       current.clipboardStrokes===strokes)
      s.pasteFolder(copiedFolder);
    return;
  }
  for(const stroke of strokes){
    if(stroke.imageDataUrl){
      const image=getCachedImage(stroke.imageDataUrl);
      if(!image.complete)await image.decode();
    }
  }
  const now=store.getState();
  if(now.activeSceneId!==s.activeSceneId || now.currentFrame!==s.currentFrame ||
    now.activeLayerId!==s.activeLayerId || now.clipboardStrokes!==strokes)return;
  if(copiedLayer && origin){
    now.pasteLayer(strokes,copiedLayer,{mask:copiedMask,frame:origin.frame,cross:origin.scene!==now.activeSceneId});
  }else now.pasteLayer(strokes);
}

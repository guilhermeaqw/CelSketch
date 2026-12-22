import { visibilityToken } from '../stage/visibilityPreview.ts';
import type { DrawingLayer } from '../../types/harmony';

type View = {
  layers:DrawingLayer[]; activeSceneId:string; currentFrame:number; canvasWidth:number; canvasHeight:number;
  postProcess?:unknown; transparentPaper?:boolean; performanceMode?:string;
};
type Saved = {key:unknown[]; image:HTMLCanvasElement};

// Keep only complete miniatures, including their exact paper compositing.
// Two entries cost at most 2.35 MiB and hold no reference to the artwork.
export function navigatorVisibility() {
  const entries:Saved[]=[];
  return (s:View, width:number, height:number, source?:HTMLCanvasElement) => {
    if (s.layers.length<8 || s.performanceMode==='eco' || width*height>640*480) return source;
    const key=[visibilityToken(s.layers),s.activeSceneId,s.currentFrame,s.canvasWidth,s.canvasHeight,
      s.postProcess,s.transparentPaper,width,height];
    const hit=entries.find(e=>e.key.every((value,i)=>value===key[i]));
    if (!source) {
      if (hit && !hit.image.getContext('2d')?.isContextLost?.()) return hit.image;
      return;
    }
    if (hit) return source;
    if (entries.length===2) entries.shift()!.image.width=0;
    const image=document.createElement('canvas');
    image.width=width;
    image.height=height;
    const ctx=image.getContext('2d');
    if (!ctx || ctx.isContextLost?.()) return source;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(source,0,0,width,height);
    const entry={key,image};
    image.addEventListener('contextlost',()=>{
      const index=entries.indexOf(entry);
      if (index>=0) entries.splice(index,1);
    });
    entries.push(entry);
    return image;
  };
}

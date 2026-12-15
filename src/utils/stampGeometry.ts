import { evaluate } from './brushProgram';
import type { Stroke, Point } from '../types/harmony';
import type { Stamp } from './stampLibrary';
import { stampTransform } from './stampTransform';
import { resampleByDistance } from './brushGeometry';
import { sizePressure } from './pressureInk';
import { frameAt } from './stampTiming';
import { getCachedImage } from './layerResolver';

// Selection and drawing must evaluate identical samples, including the stroke seed.
export function visitStamp(stroke:Stroke, stamp:Stamp, visit:(
  img:HTMLImageElement, pt:Point, x:number, y:number, w:number, h:number, angle:number, weight:number
)=>void) {
  // Overlays frequently share spacing. Keep just the last path for this visit,
  // never across edits to the live point array.
  let spacing: number | undefined;
  let samples: ReturnType<typeof resampleByDistance> | undefined;
  draw(stamp);
  for(const layer of stamp.overlays??[])draw(layer);

  function draw(stamp:Stamp){
    if(!stamp.frames.length || stamp.weight===0)return;
    const min=stroke.minSizeRatio??.05;
    const mirror=stroke.mirroredStampWidth;
    const seed=stroke.pressureMapping?.seed??0;
    const step=Math.max(1,stroke.size*stamp.spacing/100);
    if(!samples || spacing!==step){
      samples=resampleByDistance(stroke.points,step);
      spacing=step;
    }
    let img: HTMLImageElement | undefined;
    let previousFrame = -1;
    for(const dab of samples){
      const pt=mirror ? {...dab,x:mirror-dab.x} : dab;
      const ms=pt.elapsedMs??0;

      const p=pt.pressure??1;
      const signal=stamp.weightCode?.length?evaluate(stamp.weightCode,p,pt.x,pt.y,seed,ms):1;
      const weight=Math.min(1,(stamp.weight??1)*signal);
      if(!(weight>0))continue;
      // A cache hit updates the global LRU. Do it once per frame change.
      const frame=frameAt(stamp,ms);
      if(!img || frame!==previousFrame){
        img=getCachedImage(stamp.frames[frame]);
        previousFrame=frame;
      }
      const diameter=Math.max(1,stroke.size*(min+(1-min)*sizePressure(stroke,p,pt)));
      const scale=diameter/Math.max(1,img.naturalWidth,img.naturalHeight);
      const w=img.naturalWidth*scale||diameter,h=img.naturalHeight*scale||diameter;
      if(!stamp.modulation){
        visit(img,pt,dab.x,pt.y,w,h,0,weight);
        continue;
      }
      const t=stampTransform(stamp,p,pt.x,pt.y,stroke.pressureMapping?.seed??0,ms,diameter);
      visit(img,pt,dab.x+(mirror?-t.dx:t.dx),pt.y+t.dy,w*t.sx,h*t.sy,mirror?-t.angle:t.angle,weight);
    }
  }
}

import type {LiveFilter} from '../store/liveFilters';
import {applyLevelsToCanvas} from './levelsUtils';
import {applyHslToCanvas} from './hsvUtils';
import {applyBlurToCanvas} from './blurUtils';
import {expandRect,type Rect} from '../tiles/postHalo';

let crop:HTMLCanvasElement|undefined, output:HTMLCanvasElement|undefined;
// Color transforms are local. Motion and Gaussian filters need neighbouring samples.
export function filterPass(source:HTMLCanvasElement,dest:CanvasRenderingContext2D,filter:LiveFilter,scale:number,r?:Rect){
  const {width:w,height:h}=source;
  const blur=filter.kind==='blur'?filter.value:null;
  const region=r&&blur?.mode!=='radial'?expandRect(r,blur?Math.ceil(4*blur.radius)+4:0,w,h):undefined;
  const input=region?(crop??=document.createElement('canvas')):source;
  if(region){
    if(input.width!==region.width)input.width=region.width;
    if(input.height!==region.height)input.height=region.height;
    const ctx=input.getContext('2d')!;
    ctx.globalCompositeOperation='copy';
    ctx.drawImage(source,region.x,region.y,region.width,region.height,0,0,region.width,region.height);
  }
  const target=region?(output??=document.createElement('canvas')):dest.canvas;
  if(filter.kind==='blur'){
    const cfg=filter.value;
    applyBlurToCanvas(input,target,{...cfg,radius:cfg.mode==='radial'?cfg.radius:cfg.radius*scale});
  }else if(filter.kind==='hsv')applyHslToCanvas(input,target,filter.value);
  else applyLevelsToCanvas(input,target,filter.value);
  if(region&&r)dest.drawImage(target,r.x-region.x,r.y-region.y,r.width,r.height,r.x,r.y,r.width,r.height);
}

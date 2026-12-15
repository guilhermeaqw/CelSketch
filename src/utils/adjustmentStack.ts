import type {DrawingLayer} from '../types/harmony';
import {getLayerEffectiveOpacity} from './layerResolver';
import {applyTonalCurve} from './tonalCurve';

// Shared between viewport and export. Compose in document coordinates so the
// camera, paper, grid and other overlays never become part of an adjustment.
let stack:HTMLCanvasElement|undefined;
let maskCanvas:HTMLCanvasElement|undefined;
let filtered:HTMLCanvasElement|undefined;
function prepare(canvas:HTMLCanvasElement,w:number,h:number){
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  const ctx=canvas.getContext('2d')!;
  ctx.clearRect(0,0,w,h);
  return ctx;
}
export function beginAdjustmentStack(target:CanvasRenderingContext2D,layers:DrawingLayer[],w:number,h:number){
  if(!layers.some(l=>l.adjustment&&l.visible&&!l.clippingMask))return target;
  return prepare(stack??=document.createElement('canvas'),w,h);
}

export function applyAdjustment(ctx:CanvasRenderingContext2D,layer:DrawingLayer,layers:DrawingLayer[],frame:number,drawMask:(ctx:CanvasRenderingContext2D,source:DrawingLayer,op:GlobalCompositeOperation,asMask:boolean)=>unknown){
  const e=layer.effects;
  const opacity=getLayerEffectiveOpacity(layer,layers,frame);
  if(!opacity||!e||(!e.blur&&(e.curveMid??128)===128&&!e.curvePoints?.length))return;
  const source=ctx.canvas;
  const result=prepare(filtered??=document.createElement('canvas'),source.width,source.height);
  result.save();
  if(e.blur>0)result.filter='blur('+e.blur+'px)';
  result.drawImage(applyTonalCurve(source,e.curveMid,e.curvePoints),0,0);
  result.restore();
  const sourceMask=layer.maskLayerId&&layers.find(l=>l.id===layer.maskLayerId&&l.type==='drawing'&&!l.adjustment);
  const mask=sourceMask?prepare(maskCanvas??=document.createElement('canvas'),source.width,source.height):null;
  if(mask&&sourceMask){
    drawMask(mask,sourceMask,'source-over',true);
    result.save();
    result.globalCompositeOperation='destination-in';
    result.drawImage(mask.canvas,0,0);
    result.restore();
  }
  ctx.save();
  if(layer.clippingMask){
    ctx.globalCompositeOperation='source-atop';
  }else{
    // Interpolate premultiplied channels including alpha for partial opacity.
    ctx.globalCompositeOperation='destination-out';
    ctx.globalAlpha=opacity;
    ctx.fillStyle='#000';
    if(mask)ctx.drawImage(mask.canvas,0,0);
    else ctx.fillRect(0,0,source.width,source.height);
    ctx.globalCompositeOperation='lighter';
  }
  ctx.globalAlpha=opacity;
  ctx.drawImage(result.canvas,0,0);
  ctx.restore();
}

// A global adjustment cannot be the alpha source of a clipping group.
// Keep consecutive clips with their painted base even after a drag or import.
export function compositionOrder(bottomUp:DrawingLayer[]){
  if(!bottomUp.some(l=>l.adjustment))return bottomUp;
  const result:DrawingLayer[]=[],pending:DrawingLayer[]=[];
  for(const layer of bottomUp){
    if(layer.adjustment&&!layer.clippingMask){pending.push(layer);continue}
    if(!layer.clippingMask&&pending.length){
      result.push(...pending);
      pending.length=0;
    }
    result.push(layer);
  }
  return result.concat(pending);
}

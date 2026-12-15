import type { HarmonyState } from '../store/types';
import { getLayerEffectiveOpacity, isLayerEffectivelyVisible } from './layerResolver';

// Documents written before layer-backed paper keep their original backdrop.
export function hasTransparentPaper(s:HarmonyState) {
  if (!s.openScenes.find(scene => scene.id === s.activeSceneId)?.layerPaper) return false;
  return !s.layers.some(layer => layer.background && isLayerEffectivelyVisible(layer,s.layers)
    && getLayerEffectiveOpacity(layer,s.layers,s.currentFrame)>0);
}

let checks:HTMLCanvasElement|undefined;
export function drawTransparency(ctx:CanvasRenderingContext2D,width:number,height:number) {
  if (!checks) {
    checks=document.createElement('canvas');
    checks.width=checks.height=20;
    const tile=checks.getContext('2d')!;
    tile.fillStyle='#e0e0e2';
    tile.fillRect(0,0,20,20);
    tile.fillStyle='#c4c4c8';
    tile.fillRect(0,0,10,10);
    tile.fillRect(10,10,10,10);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0,0,width,height);
  ctx.clip();
  ctx.resetTransform();
  ctx.fillStyle=ctx.createPattern(checks,'repeat')!;
  ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.restore();
}

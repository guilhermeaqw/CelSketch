import type { HarmonyState } from '../store/types';

const tools=['select','contour','lasso','polylasso','lassofill','polylassofill','rectselect','ellipseselect',
  'magicwand','brush','pencil','eraser','liquify','paint','enclosefill','gradient','line','rectangle',
  'ellipse','polygon','star','arrow','text','eyedropper','hand','zoom'];
let step=0;
export function traceChange(s:HarmonyState,p:HarmonyState) {
  const log=window.harmonyAPI?.logDiagnostic;
  if (!log) return;
  const action=s.activeSceneId!==p.activeSceneId ? 1 :
    s.canvasWidth!==p.canvasWidth || s.canvasHeight!==p.canvasHeight ? 2 :
    s.redoStack.length>p.redoStack.length ? 3 :
    p.redoStack.length===s.redoStack.length+1 && s.undoStack.length>p.undoStack.length ? 4 :
    s.layers.length!==p.layers.length ? 5 :
    s.activeLayerId!==p.activeLayerId || s.selectedLayerIds!==p.selectedLayerIds ? 6 :
    s.activeTool!==p.activeTool || s.activeBrushPreset!==p.activeBrushPreset || s.eraserPreset!==p.eraserPreset ? 7 :
    s.layers!==p.layers && s.layers.some((l,i)=>l.visible!==p.layers[i]?.visible) ? 8 :
    s.undoStack!==p.undoStack && s.layers!==p.layers ? 9 : 0;
  if (!action) return;
  const i=s.layers.findIndex(l=>l.id===s.activeLayerId);
  log('step',[++step,action,tools.indexOf(s.activeTool),i+1,s.layers.length,s.selectedLayerIds.length,
    s.currentFrame,s.zoom,s.canvasWidth,s.canvasHeight,Number(s.layers[i]?.type==='folder')]);
}

// Session only. No raw pointer events, key presses, file paths or image data.
let capture=false;
export function sampleGestures(enabled?:boolean) {
  if (enabled!==undefined) capture=enabled;
  return capture;
}
export function gestureSamples(id:number,start:number,canvas:HTMLCanvasElement) {
  if(!capture || !window.harmonyAPI?.logDiagnostic)return;
  const rect=canvas.getBoundingClientRect();
  if(!rect.width || !rect.height)return;
  let last=-100;
  const packet:number[]=[];
  function flush(){
    if(packet.length && capture)window.harmonyAPI?.logDiagnostic?.('path',[id,...packet]);
    packet.length=0;
  }
  const unit=(n:number)=>Math.round(Math.max(0,Math.min(1,n))*1000);
  return {flush,point(x:number,y:number,pressure:number,at:number){
    if(!capture || at-start-last<80)return;
    last=at-start;
    packet.push(Math.round(last),unit((x-rect.left)/rect.width),unit((y-rect.top)/rect.height),unit(pressure));
    if(packet.length>=40)flush();
  }};
}

import {useHarmonyStore} from './useHarmonyStore';
import {makeSnapshot} from './storeHelpers';
import {pushHistory} from './historyBudget';
import type {DrawingLayer,LayerEffects} from '../types/harmony';
import type {LevelsAdjustment} from '../utils/levelsUtils';
import type {HsvAdjustment} from '../utils/hsvUtils';
import type {BlurSettings} from '../utils/blurUtils';
import {createMask} from './paintMask';

export type LiveFilter=({kind:'levels'|'contrast';value:LevelsAdjustment}|
  {kind:'hsv';value:HsvAdjustment}|{kind:'blur';value:BlurSettings}) & {frame?:number};
const names={levels:'Níveis',contrast:'Contraste',hsv:'Matiz e saturação',blur:'Desfoque'};
export function addLiveFilter(filter:LiveFilter,all:boolean){
  addEffectLayer({blur:0,glow:0,glowColor:'#38bdf8',dropShadow:false,filter},names[filter.kind],all);
}
export function addEffectLayer(effects:LayerEffects,name='Efeitos',all=true){
  useHarmonyStore.setState(s=>{
    const ids=new Set(s.selectedLayerIds.includes(s.activeLayerId)?s.selectedLayerIds:[s.activeLayerId]);
    const parents=new Map(s.layers.map(l=>[l.id,l.parentId]));
    const added:DrawingLayer[]=[];
    let layers=s.layers.flatMap(l=>{
      if(!ids.has(l.id)||l.locked||l.paintMask||l.type==='camera'||l.type==='peg')return [l];
      let parent=l.parentId;
      for(let i=0;parent&&i<s.layers.length;i++,parent=parents.get(parent))if(ids.has(parent))return [l];
      const a:DrawingLayer={id:crypto.randomUUID(),type:'drawing',name,visible:true,locked:false,
        solo:false,opacity:1,tagColor:'#9386fa',frames:{},parentId:l.parentId,nodeX:l.nodeX,nodeY:l.nodeY-100,
        adjustment:true,clippingMask:!l.adjustment||!!l.clippingMask,
        effects:{...effects,filter:effects.filter?{...effects.filter,frame:all?undefined:s.currentFrame}:undefined}};
      added.push(a);
      return [a,l];
    });
    if(!added.length)return s;
    if(!all && s.activeSelectionPolys?.length){
      for(const {id} of added){
        layers=createMask({...s,layers,activeLayerId:id,selectedLayerIds:[id]},crypto.randomUUID()).layers??layers;
      }
    }
    return {layers,activeLayerId:added[0].id,selectedLayerIds:added.map(l=>l.id),
      undoStack:pushHistory(s.undoStack,makeSnapshot(s)),redoStack:[],isDirty:true};
  });
}

export function targetAdjustment(id:string,targetId:string){
  useHarmonyStore.setState(s=>{
    const effect=s.layers.find(l=>l.id===id);
    const target=s.layers.find(l=>l.id===targetId);
    if(!effect?.adjustment||effect.locked||!target||target.adjustment||target.paintMask||
      target.clippingMask||!['folder','drawing'].includes(target.type))return s;
    const mask=s.layers.find(l=>l.id===effect.maskLayerId&&l.paintMask&&
      !s.layers.some(other=>other!==effect&&other.maskLayerId===l.id));
    const layers=s.layers.filter(l=>l!==effect&&l!==mask);
    let index=layers.indexOf(target);
    while(index>0&&layers[index-1].clippingMask)index--;
    layers.splice(index,0,{...effect,parentId:target.parentId,clippingMask:true});
    if(mask)layers.splice(index,0,{...mask,parentId:target.parentId});
    return {layers,isDirty:true,undoStack:pushHistory(s.undoStack,makeSnapshot(s)),redoStack:[]};
  });
}

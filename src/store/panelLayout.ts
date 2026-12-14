import { create } from 'zustand';
import { preference, remember, type Workspace } from './illustration';

export const names = {tools:'Ferramentas', color:'Cor', properties:'Propriedades', layers:'Camadas', timeline:'Timeline', post:'Pós-produção'};
export type Panel = keyof typeof names;
export const panels = Object.keys(names) as Panel[];
export type Side = 'left' | 'right' | 'bottom' | 'float';
export type Group = { tabs:Panel[]; active:Panel; side:Side; x:number; y:number; w:number; h:number };
export type Layout = { groups:Group[]; hidden:Panel[]; left:number; right:number; bottom:number };
export function group(id:Panel,side:Side):Group {
  return {tabs:[id],active:id,side,x:80,y:100,w:id==='tools'?54:id==='timeline'?780:286,h:id==='timeline'?230:400};
}
function postGroup():Group {
  const width=typeof window==='undefined'?1200:window.innerWidth;
  return {...group('post','float'),x:Math.max(10,width-630), y:85,w:310,h:510};
}
function defaults(space:Workspace, migrate=false):Layout {
  const read=(key:string)=>migrate?preference<{dockedSize?:number;isFloating?:boolean;floatPos?:{x:number;y:number};floatSize?:{w:number;h:number}}>(space+'.'+key,{}):{};
  const tools=group('tools','left'), inspector=group('color','right'), timeline=group('timeline','bottom');
  inspector.tabs.push('properties');
  inspector.h=490;
  const animation=space==='animation';
  inspector.active=animation?'properties':'color';
  const legacy=read('Colour & Brushes');
  const groups=[tools,inspector,group('layers','right'),timeline];
  for(const [g,data] of [[tools,read('Tools')],[inspector,legacy],[timeline,read('Timeline')]] as const){
    if(data.isFloating && data.floatPos && data.floatSize){
      Object.assign(g,data.floatPos,data.floatSize,{side:'float'});
    }
  }
  if(legacy.isFloating){inspector.tabs.push('layers');groups.splice(2,1);}
  groups.push(postGroup());
  return {groups,hidden:animation?['layers','post']:['timeline','post'],left:read('Tools').dockedSize||46,right:legacy.dockedSize||285,bottom:read('Timeline').dockedSize||225};
}
function load(space:Workspace) {
  const base=defaults(space,true);
  const value=preference('layout.v2.'+space,base);
  try {
    const ids=value.groups.flatMap(g=>g.tabs);
    // Preserve layouts saved before the post-production panel was available.
    if(!ids.includes('post')){
      value.groups.push(postGroup());
      value.hidden.push('post');
      ids.push('post');
    }
    if(ids.length===panels.length && panels.every(id=>ids.includes(id)) && Array.isArray(value.hidden) &&
      [value.left,value.right,value.bottom].every(Number.isFinite) &&
      value.groups.every(g=>g.tabs.includes(g.active)&&['left','right','bottom','float'].includes(g.side)&&[g.x,g.y,g.w,g.h].every(Number.isFinite)))return value;
  }catch{ /* Ignore a damaged layout, never the project. */ }
  return defaults(space);
}
type State = {
  illustration:Layout;animation:Layout;
  update:(space:Workspace,change:(layout:Layout)=>Layout,save?:boolean)=>void;
  reset:(space:Workspace)=>void;
  reveal:(space:Workspace,id:Panel,hide?:boolean)=>void;
};
export const useLayoutStore=create<State>((set,get)=>({
  illustration:load('illustration'),animation:load('animation'),
  update(space,change,save=true){
    const next=change(get()[space]);
    set({[space]:next});
    if(save)remember('layout.v2.'+space,next);
  },
  reset:space=>get().update(space,()=>defaults(space)),
  reveal(space,id,hide=false){
    get().update(space,l=>({...l,hidden:hide?[...new Set([...l.hidden,id])]:l.hidden.filter(i=>i!==id),
      groups:l.groups.map(g=>!hide&&g.tabs.includes(id)?{...g,active:id}:g)}));
  }
}));
export function movePanel(l:Layout,id:Panel,side:Side,x:number,y:number,target?:Panel):Layout {
  const old=l.groups.find(g=>g.tabs.includes(id))!;
  const groups=l.groups.map(g=>{
    const tabs=g.tabs.filter(t=>t!==id);
    if(target&&tabs.includes(target))return {...g,tabs:[...tabs,id],active:id};
    return {...g,tabs,active:g.active===id?tabs[0]:g.active};
  }).filter(g=>g.tabs.length);
  if(!target||target===id)groups.push({...group(id,side),...(old.tabs.length===1?old:{}),side,x,y});
  return {...l,groups};
}

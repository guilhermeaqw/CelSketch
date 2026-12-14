import { create } from 'zustand';
import { preference, remember, type Workspace } from './illustration';

export const names = {tools:'Ferramentas', color:'Cor', recent:'Cores recentes', properties:'Propriedades', layers:'Camadas', timeline:'Timeline', post:'Pós-produção'};
export type Panel = keyof typeof names;
export const panels = Object.keys(names) as Panel[];
export type Side = 'left' | 'right' | 'bottom' | 'float';
export type Group = { tabs:Panel[]; active:Panel; side:Side; x:number; y:number; w:number; h:number };
export type Layout = { homes?:Partial<Record<Panel,{side:Side;index:number;peer?:Panel}>>; groups:Group[]; hidden:Panel[]; left:number; right:number; bottom:number };
export function group(id:Panel,side:Side):Group {
  return {tabs:[id],active:id,side,x:80,y:100,w:id==='tools'?54:id==='timeline'?780:286,h:id==='recent'?148:id==='timeline'?230:400};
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
  groups.push(postGroup());
  return {groups,hidden:animation?['layers','post']:['timeline','post'],left:read('Tools').dockedSize||46,right:legacy.dockedSize||285,bottom:read('Timeline').dockedSize||225};
}
function withRecent(space:Workspace){
  const l=defaults(space);
  l.groups[1].h=390;
  l.groups.splice(2,0,group("recent","right"));
  if(space==="animation")l.hidden.push("recent");
  return l;
}
function load(space:Workspace) {
  const base=defaults(space,true);
  const value=preference('layout.v2.'+space,base);
  try {
    const ids=value.groups.flatMap(g=>g.tabs);
    if(!ids.includes('recent')){
      const i=value.groups.findIndex(g=>g.tabs.includes('color'));
      const color=value.groups[i];
      if(color.side==='float'||color.side==='bottom')color.tabs.push('recent');
      else {
        value.groups.splice(i+1,0,group('recent',color.side));
        color.h=Math.max(200,color.h-100);
      }
      if(value.hidden.includes('color') || (space==='animation' && color.active!=='color'))value.hidden.push('recent');
      ids.push('recent');
    }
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
  return withRecent(space);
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
  reset:space=>get().update(space,()=>withRecent(space)),
  reveal(space,id,hide=false){
    get().update(space,l=>({...l,hidden:hide?[...new Set([...l.hidden,id])]:l.hidden.filter(i=>i!==id),
      groups:l.groups.map(g=>!hide&&g.tabs.includes(id)?{...g,active:id}:g)}));
  }
}));
export function movePanel(l:Layout,id:Panel,side:Side,x:number,y:number,target?:Panel,position?:"before"|"after"):Layout {
  const old=l.groups.find(g=>g.tabs.includes(id))!;
  const homes={...l.homes};
  if(old.side!=="float")homes[id]={side:old.side,index:l.groups.indexOf(old),peer:old.tabs.find(t=>t!==id)};
  const groups=l.groups.map(g=>{
    const tabs=g.tabs.filter(t=>t!==id);
    if(target&&!position&&tabs.includes(target))return {...g,tabs:[...tabs,id],active:id};
    return {...g,tabs,active:g.active===id?tabs[0]:g.active};
  }).filter(g=>g.tabs.length);
  if(!target||target===id||position){
    const item={...group(id,side),...(old.tabs.length===1?old:{}),side,x,y};
    const index=target?groups.findIndex(g=>g.tabs.includes(target)):-1;
    groups.splice(index<0?groups.length:index+Number(position==='after'),0,item);
  }
  return {...l,groups,homes};
}

export function redock(l:Layout,id:Panel):Layout{
  const home=l.homes?.[id];
  const side=home?.side??(id==='tools'?'left':id==='timeline'?'bottom':'right');
  const peer=home?.peer;
  if(peer && l.groups.some(g=>g.side===side&&g.tabs.includes(peer)))return movePanel(l,id,side,0,0,peer);
  const next=movePanel(l,id,side,0,0);
  const item=next.groups.pop()!;
  next.groups.splice(home?.index??next.groups.length,0,item);
  if((side==='right'||side==='left')&&id!=='tools')next[side]=Math.max(246,l[side]);
  return next;
}

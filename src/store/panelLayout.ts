import { create } from 'zustand';
import { preference, remember, useStudio, type Workspace } from './illustration';

export const names = {tools:'Ferramentas', color:'Cor', recent:'Cores recentes', properties:'Propriedades', brushes:'Pincéis', layers:'Camadas', timeline:'Timeline', post:'Pós-produção', navigator:'Navegador'};
export type Panel = keyof typeof names;
export const panels = Object.keys(names) as Panel[];
export type Side = 'left' | 'right' | 'bottom' | 'float';
export type Group = { tabs:Panel[]; active:Panel; side:Side; x:number; y:number; w:number; h:number };
export type Layout = { homes?:Partial<Record<Panel,{side:Side;index:number;peer?:Panel}>>; groups:Group[]; hidden:Panel[]; left:number; right:number; bottom:number };
export function group(id:Panel,side:Side):Group {
  return {tabs:[id],active:id,side,x:80,y:100,w:id==='tools'?54:id==='timeline'?780:286,h:id==='recent'?148:id==='timeline'?230:400};
}
function navigatorGroup():Group {
  const width=typeof window==='undefined'?1200:window.innerWidth;
  return {...group('navigator','float'),x:Math.max(10,width-605),y:96,w:280,h:230};
}
function postGroup():Group {
  const width=typeof window==='undefined'?1200:window.innerWidth;
  return {...group('post','float'),x:Math.max(10,width-630), y:85,w:310,h:510};
}
function defaults(space:Workspace, migrate=false):Layout {
  const read=(key:string)=>migrate?preference<{dockedSize?:number;isFloating?:boolean;floatPos?:{x:number;y:number};floatSize?:{w:number;h:number}}>(space+'.'+key,{}):{};
  const tools=group('tools','left'), inspector=group('color','right'), timeline=group('timeline','bottom');
  inspector.tabs.push('properties','brushes');
  inspector.h=space==='animation'?410:490;
  const animation=space==='animation';
  inspector.active=animation?'properties':'color';
  const legacy=read('Colour & Brushes');
  const groups=[tools,inspector,group('layers','right'),timeline];
  for(const [g,data] of [[tools,read('Tools')],[inspector,legacy],[timeline,read('Timeline')]] as const){
    if(data.isFloating && data.floatPos && data.floatSize){
      Object.assign(g,data.floatPos,data.floatSize,{side:'float'});
    }
  }
  groups.push(postGroup(),navigatorGroup());
  return {groups,hidden:animation?['post','navigator']:['timeline','post','navigator'],left:read('Tools').dockedSize||46,right:legacy.dockedSize||285,bottom:read('Timeline').dockedSize||225};
}
function withRecent(space:Workspace){
  const l=defaults(space);
  l.groups[1].h-=100;
  l.groups.splice(2,0,group("recent","right"));
  if(space==="animation")l.hidden.push("recent");
  return l;
}
function validate(space:Workspace,value:Layout) {
  try {
    const ids=value.groups.flatMap(g=>g.tabs);
    if(!ids.includes('brushes')){
      const inspector=value.groups.find(g=>g.tabs.includes('properties'));
      if(!inspector)return withRecent(space);
      inspector.tabs.splice(inspector.tabs.indexOf('properties')+1,0,'brushes');
      if(value.hidden.includes('properties'))value.hidden.push('brushes');
      ids.push('brushes');
    }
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
    if(!ids.includes('navigator')){
      value.groups.push(navigatorGroup());
      value.hidden.push('navigator');
      ids.push('navigator');
    }
    if(ids.length===panels.length && panels.every(id=>ids.includes(id)) && Array.isArray(value.hidden) &&
      [value.left,value.right,value.bottom].every(Number.isFinite) &&
      value.groups.every(g=>g.tabs.includes(g.active)&&['left','right','bottom','float'].includes(g.side)&&[g.x,g.y,g.w,g.h].every(Number.isFinite)))return value;
  }catch{ /* Ignore a damaged layout, never the project. */ }
  return withRecent(space);
}
function load(space:Workspace) {
  const value=validate(space,preference('layout.v2.'+space,defaults(space,true)));
  // Migrate only the old factory arrangement. Named profiles bypass load().
  if(space==='animation'){
    const original=withRecent(space);
    original.groups[1].h=390;
    original.hidden.unshift('layers');
    const normalize=(l:Layout)=>JSON.stringify({...l,groups:l.groups.map(g=>g.tabs.some(t=>t==='post'||t==='navigator')?{...g,x:0}:g)});
    if(normalize(value)===normalize(original))return withRecent(space);
  }
  return value;
}

type Profile={id:string;name:string;space:Workspace;layout:Layout};
type Library={profiles:Profile[];active:string|null};
const key='layouts.v3';
function readProfiles():Library {
  const saved=preference<Library>(key,{profiles:[],active:null});
  const profiles:Profile[]=[];
  if(Array.isArray(saved.profiles)) for(const p of saved.profiles){
    if(!p||typeof p.name!=='string'||!p.name.trim()||typeof p.id!=='string'||!p.id||
       !['animation','illustration'].includes(p.space)||profiles.some(item=>item.id===p.id))continue;
    profiles.push({...p,layout:validate(p.space,p.layout)});
  }
  const current=profiles.find(p=>p.id===saved.active&&p.space===useStudio.getState().workspace);
  return {profiles,active:current?.id??null};
}
function writeProfiles({profiles,active}:Library) {
  try {
    localStorage.setItem('studio.'+key,JSON.stringify({profiles,active}));
    return true;
  }catch{return false}
}
const library=readProfiles();
const initial=library.profiles.find(p=>p.id===library.active);
export type ProfileEdit='create'|'rename'|'delete';
type State = Library & {
  saveError:boolean;
  select:(space:Workspace,id?:string)=>void;
  edit:(operation:ProfileEdit,name:string)=>string;

  illustration:Layout;animation:Layout;
  update:(space:Workspace,change:(layout:Layout)=>Layout,save?:boolean)=>void;
  reset:(space:Workspace)=>void;
  reveal:(space:Workspace,id:Panel,hide?:boolean)=>void;
};
export const useLayoutStore=create<State>((set,get)=>({
  ...library,saveError:false,
  illustration:initial?.space==='illustration'?initial.layout:load('illustration'),
  animation:initial?.space==='animation'?initial.layout:load('animation'),
  select(space,id){
    const {profiles,active}=get();
    const chosen=profiles.find(p=>p.id===id&&p.space===space);
    if(id&&!chosen)return;
    const current=profiles.find(p=>p.id===active);
    if(current?.id===id && useStudio.getState().workspace===space)return;
    const next={profiles,active:chosen?.id??null};
    if(!writeProfiles(next)){set({saveError:true});return}
    const restore=current?{[current.space]:load(current.space)}:{};
    set({...restore, [space]:chosen?.layout??load(space),...next,saveError:false});
    useStudio.getState().switchWorkspace(space);
  },
  edit(operation,input){
    const state=get();
    const space=useStudio.getState().workspace;
    const name=input.trim();
    const current=state.profiles.find(p=>p.id===state.active);
    if(operation!=='create'&&!current)return 'Selecione um layout.';
    if(operation!=='delete'){
      if(!name)return 'Informe um nome.';
      const taken=['Ilustração','Animação',...state.profiles.filter(p=>operation==='create'||p.id!==state.active).map(p=>p.name)];
      if(taken.some(n=>n.localeCompare(name,'pt-BR',{sensitivity:'base'})===0))return 'Este nome já está em uso.';
    }
    let {profiles,active}=state;
    if(operation==='create'){
      active=crypto.randomUUID();
      profiles=[...profiles,{id:active,name,space,layout:structuredClone(state[space])}];
    }else if(operation==='rename'){
      profiles=profiles.map(p=>p.id===active?{...p,name}:p);
    }else{
      profiles=profiles.filter(p=>p.id!==active);
      active=null;
    }
    if(!writeProfiles({profiles,active}))return 'Não foi possível salvar os layouts neste computador.';
    set({profiles,active,saveError:false,[space]:profiles.find(p=>p.id===active)?.layout??load(space)});
    return '';
  },
  update(space,change,save=true){
    const next=change(get()[space]);
    const {active,profiles}=get();
    if(save && active && profiles.some(p=>p.id===active&&p.space===space)){
      const revised=profiles.map(p=>p.id===active?{...p,layout:next}:p);
      set({[space]:next,profiles:revised,saveError:!writeProfiles({active,profiles:revised})});
    }else{
      set({[space]:next});
      if(save)remember('layout.v2.'+space,next);
    }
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

import { corteDesk } from './corteDesk';
import { create } from 'zustand';
import { preference, remember, useStudio, type Workspace } from './illustration';
import {
  factoryLayout, group, isLegacyFactory, navigatorGroup, normalizeLayout,
  panels, postGroup, type Layout, type LegacyPanel, type Panel,
} from './panelDock';

export { movePanel, names, panels, redock } from './panelDock';
export type { Group, Layout, Panel, Side } from './panelDock';

function defaults(space:Workspace, migrate=false):Layout {
  if(space==='illustration' && isCorte())return corteDesk();
  const read=(key:string)=>migrate?preference<LegacyPanel>(space+'.'+key,{}):undefined;
  return factoryLayout(space,{
    width:typeof window==='undefined'?1200:window.innerWidth,
    legacy:{tools:read('Tools'),inspector:read('Colour & Brushes'),timeline:read('Timeline')},
  });
}
function validate(space:Workspace,value:Layout) {
  try {
    const ids=value.groups.flatMap(g=>g.tabs);
    if(!ids.includes('brushes')){
      const i=value.groups.findIndex(g=>g.tabs.includes('properties'));
      if(i<0)return defaults(space);
      // Pincéis is its own panel stacked under Propriedades, not a tab.
      value.groups.splice(i+1,0,{...group('brushes','left'),h:340});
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
      value.groups.push(postGroup(typeof window==='undefined'?1200:window.innerWidth));
      value.hidden.push('post');
      ids.push('post');
    }
    if(!ids.includes('navigator')){
      value.groups.push(navigatorGroup(typeof window==='undefined'?1200:window.innerWidth));
      value.hidden.push('navigator');
      ids.push('navigator');
    }
    if(ids.length===panels.length && panels.every(id=>ids.includes(id)) && Array.isArray(value.hidden) &&
      [value.left,value.right,value.bottom].every(Number.isFinite) &&
      value.groups.every(g=>g.tabs.includes(g.active)&&['left','right','bottom','float'].includes(g.side)&&[g.x,g.y,g.w,g.h].every(Number.isFinite)))return normalizeLayout(value);
  }catch{ /* Ignore a damaged layout, never the project. */ }
  return defaults(space);
}
const isCorte=()=>typeof document!=='undefined' && document.documentElement.dataset.concept==='corte';
function layoutKey(space:Workspace){
  return space==='illustration' && isCorte()?'layout.corte.illustration':'layout.v2.'+space;
}
export const layoutForTheme=()=>load('illustration');
function load(space:Workspace) {
  const value=validate(space,preference(layoutKey(space),defaults(space,true)));
  // Migrate only the untouched old factory arrangement (Propriedades/Pincéis
  // now dock left by default). Customized layouts and named profiles, which
  // bypass load(), keep the arrangement the user chose.
  if(isLegacyFactory(space,value))return defaults(space);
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
      if(save)remember(layoutKey(space),next);
    }
  },
  reset:space=>get().update(space,()=>defaults(space)),
  reveal(space,id,hide=false){
    get().update(space,l=>({...l,hidden:hide?[...new Set([...l.hidden,id])]:l.hidden.filter(i=>i!==id),
      groups:l.groups.map(g=>!hide&&g.tabs.includes(id)?{...g,active:id}:g)}));
  }
}));

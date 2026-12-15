import { create } from 'zustand';

const storageKey='celsketch_command_shortcuts_v1';
type Bindings=Record<string,string>;

function load():Bindings {
  try {
    const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');
    return Object.fromEntries(Object.entries(raw).filter(([id,key])=>
      /^(menu|panel):[\w-]+$/.test(id)&&typeof key==='string'&&key)) as Bindings;
  } catch { return {} }
}

export const useCommandKeys=create<{keys:Bindings}>(()=>({keys:load()}));

export function saveCommandKey(id:string,key:string){
  const keys={...useCommandKeys.getState().keys};
  if(key)keys[id]=key;
  else delete keys[id];
  try { localStorage.setItem(storageKey,JSON.stringify(keys)) }
  catch { return false }
  useCommandKeys.setState({keys});
  return true;
}

export function commandOwner(combo:string){
  return Object.entries(useCommandKeys.getState().keys)
    .find(([,key])=>key.toLowerCase()===combo.toLowerCase())?.[0];
}

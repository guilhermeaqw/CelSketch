type Status='idle'|'sending'|'failed'|'synced';
type Send=(json:string,scene?:string)=>Promise<{ok:boolean}>;

// Keep at most one failed snapshot per tab. A reply for an older edit
// must never clear a newer failure or send it into a different tab.
export function boardDelivery(send:Send,notify:(s:Status)=>void) {
  const pending=new Map<string,{json:string;failed:boolean}>();
  function report(){
    notify([...pending.values()].some(v=>v.failed)?'failed':pending.size?'sending':'synced');
  }
  async function push(json:string,scene=''){
    const entry={json,failed:false};
    pending.set(scene,entry);
    report();
    let ok=false;
    try { ok=(await send(json,scene||undefined))?.ok===true; }
    catch { /* Keep the payload for explicit retry. */ }
    if(pending.get(scene)!==entry)return false;
    if(ok)pending.delete(scene);
    else entry.failed=true;
    report();
    return ok;
  }
  return {
    push,
    pending:(scene='')=>pending.get(scene)?.json,
    busy:()=>pending.size>0,
    retry(){
      for(const [scene,entry] of [...pending])if(entry.failed)void push(entry.json,scene);
    }
  };
}
export type BoardStatus=Status;

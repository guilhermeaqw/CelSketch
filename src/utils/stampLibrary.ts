import { useEffect, useState } from 'react';
import type { Program } from './brushProgram';
import { registerGovernedCache } from './memoryGovernor.ts';
export const stampChannels=['x','y','rotation','aspect'] as const;
export type StampModulation<T>=Partial<Record<typeof stampChannels[number],T>>;
export type StampMedia={frames:string[];durations:number[]};
export type Stamp=StampMedia&{
  spacing:number;
  speed:number;
  modulation?:StampModulation<Program>;
  weight?:number;
  weightCode?:Program;
  overlays?:Stamp[];
};
const cache=new Map<string,StampMedia>();
const pending=new Map<string,Promise<StampMedia>>();
// Governador: só observação. A mídia retida (frames em base64, até 7
// carimbos) conta no teto global e o despejo compensa nos caches derivados;
// despejar aqui deixaria o carimbo em uso sem mídia até remontar o hook.
registerGovernedCache({
  id: 'stampLibrary', priority: 5, observeOnly: true,
  estimateBytes: () => {
    let bytes = 0;
    for (const media of cache.values())
      for (const frame of media.frames) bytes += frame.length;
    return bytes;
  }
});
function access(id:string,value?:StampMedia){
  return new Promise<StampMedia>((resolve,reject)=>{
    const req=indexedDB.open('celsketch-stamp-library',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('media');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('media',value?'readwrite':'readonly');
      const store=tx.objectStore('media');
      const op=value?store.put(value,id):store.get(id);
      tx.oncomplete=()=>{
        db.close();
        const data=value??op.result;
        if(!data)return reject(Error('Mídia indisponível'));
        cache.set(id,data);
        if(cache.size>6)cache.delete(cache.keys().next().value!);
        resolve(data);
      };
      tx.onabort=()=>{db.close();reject(tx.error)};
    };
  });
}
export async function storeStamp(media:StampMedia){
  const id=crypto.randomUUID();
  await access(id,media);
  return id;
}
export function useStampMedia(id?:string){
  const [loaded,set]=useState<{id:string;media?:StampMedia}>();
  useEffect(()=>{
    if(!id||cache.has(id))return;
    let live=true;
    const load=pending.get(id)??access(id).finally(()=>pending.delete(id));
    pending.set(id,load);
    load.then(media=>{if(live)set({id,media})},()=>{if(live)set({id})});
    return ()=>{live=false};
  },[id]);
  return id?cache.get(id)??(loaded?.id===id?loaded.media:undefined):undefined;
}

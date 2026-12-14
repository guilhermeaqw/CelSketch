import { useEffect, useState } from 'react';
export type StampMedia={frames:string[];durations:number[]};
export type Stamp=StampMedia&{spacing:number;speed:number};
const cache=new Map<string,StampMedia>();
const pending=new Map<string,Promise<StampMedia>>();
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
export function frameAt(stamp:Stamp,ms:number){
  const duration=stamp.durations.reduce((a,b)=>a+b,0);
  let t=(ms*stamp.speed)%duration;
  for(let i=0;i<stamp.frames.length;i++){
    t-=stamp.durations[i];
    if(t<0)return i;
  }
  return 0;
}

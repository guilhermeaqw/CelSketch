import { useHarmonyStore as store } from './useHarmonyStore';

// Keep JPEGs outside the project and out of Zustand. Each scene owns a local reel.
let db: Promise<IDBDatabase> | undefined;
function database() {
  return db ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const req = indexedDB.open('celsketch-recordings',1);
    req.onupgradeneeded = ()=>req.result.createObjectStore('frames',{autoIncrement:true}).createIndex('reel','id');
    req.onsuccess = ()=>resolve(req.result);
    req.onerror = ()=>reject(req.error);
  });
}
async function transaction<T>(mode:IDBTransactionMode, run:(os:IDBObjectStore)=>IDBRequest<T>) {
  const conn=await database();
  return new Promise<T>((resolve,reject)=>{
    const tx=conn.transaction('frames',mode);
    const req=run(tx.objectStore('frames'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
type Reel = {id:string; enabled:boolean};
const reels=new Map<string,Reel>();
const key=(path:string)=>'celsketch.rec.v1:'+path;
export const recordingDefault=()=>localStorage.getItem('celsketch.rec.new')==='true';
export function currentReel(){return reels.get(store.getState().activeSceneId)?.id}
function fail(){
  window.alert('Falha ao acessar a gravação local. Verifique o espaço disponível.');
}
function save(path:string|null,reel:Reel) {
  if(path) try {localStorage.setItem(key(path),JSON.stringify(reel))} catch {fail()}
}
function remove(id:string) {
  return transaction('readwrite',os=>{
    const req=os.index('reel').openKeyCursor(id);
    req.onsuccess=()=>{const c=req.result;if(c){os.delete(c.primaryKey);c.continue()}};
    return req;
  });
}
export async function appendFrame(id:string,blob:Blob){
  if(!Array.from(reels.values()).some(r=>r.id===id))return;
  try {
    await transaction('readwrite',os=>os.add({id,blob}));
    if(currentReel()===id) store.setState(s=>({timelapseCount:s.timelapseCount+1}));
  } catch {
    if(currentReel()===id) store.setState({timelapseRecording:false});
    fail();
  }
}
export async function openReel(){
  const id=currentReel();
  if(!id) throw Error('Cena indisponível');
  const keys=await transaction('readonly',os=>os.index('reel').getAllKeys(id));
  return {length:keys.length,async get(i:number):Promise<Blob>{
    const item=await transaction('readonly',os=>os.get(keys[i]));
    if(!item || item.id!==id) throw Error('Quadro indisponível');
    return item.blob;
  }};
}
export type ReelSource=Awaited<ReturnType<typeof openReel>>;
export async function deleteReel(){
  const s=store.getState();
  const reel=reels.get(s.activeSceneId);
  if(!reel)return;
  const old=reel.id;
  reel.id=crypto.randomUUID();
  reel.enabled=false;
  save(s.projectPath,reel);
  store.setState({timelapseRecording:false,timelapseCount:0});
  try { await remove(old) } catch { fail() }
}
export function watchRecordings(){
  function activate(){
    const s=store.getState();
    const scene=s.activeSceneId;
    let reel=reels.get(scene);
    if(!reel && s.projectPath) try{
      const data=JSON.parse(localStorage.getItem(key(s.projectPath))||'null');
      if(typeof data?.id==='string') reel={id:data.id,enabled:data.enabled===true};
    } catch { /* Legacy file */ }
    reel??={id:crypto.randomUUID(),enabled:false};
    if(scene) reels.set(scene,reel);
    const id=reel.id;
    store.setState({timelapseCount:0,timelapseRecording:reel.enabled});
    if(scene) void transaction('readonly',os=>os.index('reel').count(id)).then(count=>{
      if(currentReel()===id)store.setState({timelapseCount:count});
    }).catch(fail);
  }
  activate();
  return store.subscribe((s,p)=>{
    if(s.openScenes!==p.openScenes && s.openScenes.length<p.openScenes.length){
      for(const [scene,reel] of reels) if(!s.openScenes.some(sc=>sc.id===scene)){
        reels.delete(scene);
        if(!(scene===p.activeSceneId?p.projectPath:p.openScenes.find(sc=>sc.id===scene)?.path))void remove(reel.id).catch(fail);
      }
    }
    if(s.activeSceneId!==p.activeSceneId){activate();return}
    const reel=reels.get(s.activeSceneId);
    if(reel && (s.timelapseRecording!==p.timelapseRecording || s.projectPath!==p.projectPath)){
      reel.enabled=s.timelapseRecording;
      save(s.projectPath,reel);
    }
  });
}

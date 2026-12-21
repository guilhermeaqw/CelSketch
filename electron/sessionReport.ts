import {app,type WebContents} from 'electron';
import {freemem, totalmem, release, cpus} from 'node:os';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const memory=(bytes:number)=>Math.round(bytes/1048576)+' MiB';
function status(value?:string){
  if(!value)return 'n/d';
  if(value==='enabled')return 'acelerado';
  if(value.includes('software'))return 'por software';
  if(value.includes('off'))return 'desativado';
  return value;
}
export function systemSummary(){
  const gpu=app.getGPUFeatureStatus?.() as {canvas?:string;'2d_canvas'?:string;gpu_compositing?:string;webgl?:string}|undefined;
  return [
    (process.platform==='win32'?'Windows':process.platform)+' '+release()+' · '+process.arch+' · '+cpus().length+' CPUs lógicas · RAM '+memory(totalmem()),
    'Electron '+(process.versions.electron??'n/d')+' · Chromium '+(process.versions.chrome??'n/d')+
      ' · canvas '+status(gpu?.canvas??gpu?.['2d_canvas'])+' · compositor gráfico '+status(gpu?.gpu_compositing)+
      ' · WebGL '+status(gpu?.webgl)
  ];
}

// Sampling a renderer is relatively expensive. Capture at most one snapshot
// per 5 s after an alert, without starting the platform GPU polling process.
export function resourceSnapshot(){
  let last=-Infinity;
  return (sender?:WebContents)=>{
    if(!sender || sender.isDestroyed() || !sender.getOSProcessId || performance.now()-last<5000)return;
    last=performance.now();
    try{
      const all=app.getAppMetrics();
      const pid=sender.getOSProcessId();
      const renderer=all.find(p=>p.pid===pid), gpu=all.find(p=>p.type==='GPU');
      const used=(proc:typeof renderer)=>proc?memory(proc.memory.workingSetSize*1024):'n/d';
      return 'Após o aviso · RAM da janela '+used(renderer)+' · RAM do processo gráfico '+used(gpu)+
        ' · RAM livre no sistema '+memory(freemem());
    }catch{return;}
  };
}

export async function lastIncidents(){
  try{
    const text=await readFile(join(app.getPath('userData'),'incidentes.txt'),'utf8');
    return text.split(/\r?\n/).filter(Boolean).slice(-6);
  }catch{return [];}
}

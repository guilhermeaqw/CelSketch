let sequence=0;
const now=()=>globalThis.performance?.now()??Date.now();

// Wall time for packing may include the worker queue. The file IPC duration
// includes serialization of the message, so it is not a pure disk benchmark.
export function saveTrace(auto:boolean){
  const id=++sequence;
  let start=-1,packed=-1,writing=-1,written=-1,bytes=-1,route=0;
  return {
    begin(worker:boolean){
      start=now();route=Number(worker);
      try{globalThis.window?.harmonyAPI?.logDiagnostic?.('begin',[id,auto?1:2]);}catch{/* optional */}
    },
    fallback(){route=2;},
    ready(n:number){packed=now();bytes=n;},
    async write<T>(operation:()=>Promise<T>){
      writing=now();
      try{return await operation();}
      finally{written=now();}
    },
    finish(result?:{status:string;savedToProject?:boolean}){
      if(start<0)return;
      const code=!result || result.status==='error'?0:result.status==='canceled'?2:
        result.status==='auto' && !result.savedToProject?3:1;
      try{globalThis.window?.harmonyAPI?.logDiagnostic?.('save',[id,Number(auto),(packed<0?now():packed)-start,
        writing<0?-1:written-writing,bytes,code,route]);}catch{/* A disconnected log must never fail a save. */}
    }
  };
}

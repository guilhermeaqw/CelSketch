import {open,readdir,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {batchNames} from './batchNames';

export type BatchFile={name:string;bytes:Uint8Array};
export async function writeBatch(directory:string,files:BatchFile[]){
  const paths:string[]=[];
  const names=files.map(f=>f.name);
  const parsed=batchNames(names.join('\n'));
  if(parsed.error||!names.length||names.length!==parsed.names.length||
    files.some((f,i)=>parsed.names[i]!==f.name||!(f.bytes instanceof Uint8Array)||!f.bytes.length))
    return {paths,error:parsed.error||'Confira os nomes dos projetos.'};
  const existing=new Set((await readdir(directory)).map(n=>n.normalize('NFC').toLowerCase()));
  for(const name of names){
    if(existing.has(name.normalize('NFC').toLowerCase()+'.celsketch'))
      return {paths,error:'Já existe um arquivo chamado “'+name+'”. Escolha outro nome ou outra pasta.'};
  }
  for(const {name,bytes} of files){
    const path=join(directory,name+'.celsketch');
    try{
      const handle=await open(path,'wx');
      try{
        try{await handle.writeFile(bytes)}finally{await handle.close()}
      }catch(error){
        await unlink(path).catch(()=>{});
        throw error;
      }
      paths.push(path);
    }catch{return {paths,error:'Não foi possível criar “'+name+'”. Verifique a pasta e o espaço disponível.'}}
  }
  return {paths,error:''};
}

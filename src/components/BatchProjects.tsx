import { useState } from 'react';
import { batchNames } from '../../electron/batchNames';
import type { NewSceneSettings } from '../../electron/libraryAction';
import { createDefaultLayers, DEFAULT_SWATCHES } from '../store/storeHelpers';
import { packProjectToZip } from '../utils/projectCodec';
import { libraryKey,readLibrary } from './clientLibrary';

export type Destination={id:string;name:string};
export function useBatchProjects(folder?:Destination){
  const [lines,setLines]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const {names,error}=batchNames(lines);
  async function create(settings:NewSceneSettings){
    const api=window.harmonyAPI;
    if(!folder||busy||error||!names.length)return false;
    setBusy(true);
    setMessage('');
    try{
      if(!api?.createBatch)throw Error();
      const files=[];
      for(const name of names){
        const {width,height,dpi,infiniteCanvas,fps,frames}=settings;
        const bytes=await packProjectToZip({name,width,height,dpi,infiniteCanvas,fps,totalFrames:frames,
          version:'27.2.0',layerPaper:true,playStart:1,playEnd:frames,layers:createDefaultLayers(),swatches:DEFAULT_SWATCHES});
        files.push({name,bytes});
      }
      const result=await api.createBatch(files);
      if(!result)return false;
      if(result.paths.length){
        setLines(names.slice(result.paths.length).join('\n'));
        try{
          const data=readLibrary();
          if(!data.clients.some(c=>c.id===folder.id))throw Error();
          for(const path of result.paths)data.projects[path]=folder.id;
          localStorage.setItem(libraryKey,JSON.stringify(data));
          window.dispatchEvent(new StorageEvent('storage',{key:libraryKey}));
        }catch{
          setMessage('Arquivos salvos no disco, mas a biblioteca não pôde ser atualizada.');
          return false;
        }
      }
      if(result.error)setMessage(result.error);
      return result.paths.length===names.length;
    }catch{
      setMessage('Não foi possível criar os projetos. Verifique a pasta escolhida.');
      return false;
    }finally{setBusy(false)}
  }
  const field=folder&&<label className="batch-names">Nomes dos projetos
    <textarea autoFocus rows={3} value={lines} disabled={busy} placeholder="Digite ou cole um nome por linha"
      onChange={e=>{setLines(e.target.value);setMessage('')}}/>
    <small>Biblioteca · {folder.name} · Escolha a pasta no disco ao confirmar.</small>
    {(error||message)&&<span role="alert">{error||message}</span>}
  </label>;
  return {field,create,busy,disabled:!!folder&&(busy||!!error||!names.length),
    caption:busy?'Criando…':names.length===1?'Criar 1 projeto':'Criar '+(names.length||'')+' projetos'};
}

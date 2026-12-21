import { useEffect, useState } from 'react';
import { activityKey, duration, readActivity } from '../utils/activity';
import { commissionRows, projectPrice, totals, type Commission } from './commissionModel';
import type { Client, Library } from './clientLibrary';
import type { Board } from './boardModel';
import './Commission.css';

const modes={project:'Por projeto',item:'Por tarefa',hour:'Por hora'} as const;
const currencies=['BRL','USD','EUR','GBP','JPY','CAD','AUD','MXN','ARS','CLP','CNY','CHF','INR','KRW','PEN','PLN','UYU'];

export function CommissionFields({value}:{value?:Commission}){
  const [enabled,toggle]=useState(!!value);
  return <div className="commission-fields">
    <label><input type="checkbox" name="work" checked={enabled} onChange={e=>toggle(e.target.checked)}/>Comissão ou trabalho pago</label>
    {enabled && <>
      <select name="mode" aria-label="Cobrança" defaultValue={value?.mode??'project'}>
        {Object.entries(modes).map(([key,text])=><option key={key} value={key}>{text}</option>)}
      </select>
      <div>
        <input name="rate" aria-label="Valor" placeholder="Valor" type="number" required min="0.01" step="0.01"
          max="999999999" defaultValue={value?.rate}/>
        <select name="currency" aria-label="Moeda" defaultValue={value?.currency??'BRL'}>
          {currencies.map(c=><option key={c}>{c}</option>)}
        </select>
      </div>
      {value?.prices && Object.keys(value.prices).length>0 && <p>Trocar a moeda remove os preços individuais.</p>}
      <p>Inclui as subpastas sem comissão própria. Por hora, considera todo o tempo registrado. Por tarefa, usa as listas dos quadros.</p>
    </>}
  </div>;
}

export function readCommission(form:FormData){
  return form.has('work')?{mode:form.get('mode') as Commission['mode'],currency:String(form.get('currency')),
    rate:Number(form.get('rate'))}:null;
}

export function CommissionSummary({folder,byId,projects,groups,toggle,update,setPrice}:{
  folder:Client;byId:Map<string,Client>;projects:Library['projects'];groups:Map<string,Board[]>;
  setPrice:(path:string,price:number|null)=>boolean;
  toggle:(path:string)=>void;update:(board:Board)=>void;
}){
  const config=folder.commission!;
  const [editing,edit]=useState('');
  const [activity,setActivity]=useState(()=>readActivity().projects);
  useEffect(()=>{
    const refresh=(e:StorageEvent)=>{if(e.key===activityKey)setActivity(readActivity().projects)};
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[]);
  const rows=commissionRows(folder.id,byId,projects,groups,activity);
  const {total,done,ms}=totals(config,rows);
  const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:config.currency}).format;
  const hourly=config.mode==='hour';
  return <details className="commission-summary">
    <summary>
      <strong>Comissão</strong> · {money(config.rate)} {modes[config.mode].toLowerCase()}
      <span>{rows.filter(r=>r.done).length}/{rows.length} concluídos</span>
      {hourly?<b>{duration(ms)} · {money(total)} estimados</b>:<b>{money(done)} de {money(total)}</b>}
    </summary>
    <p>{hourly?'Estimativa pelo tempo total registrado, incluindo projetos em andamento.':
      'Valor concluído e previsão total.'} Estes valores não confirmam recebimento.</p>
    {config.mode==="project" && !!rows.length && <p>Clique no preço para alterar só aquele projeto.</p>}
    {!rows.length && <p>{config.mode==='item'?'Adicione tarefas a um quadro nesta pasta.':'Mova projetos para esta pasta.'}</p>}
    <div>{rows.map(({key,name,done,ms,units,board})=>
      <div className="commission-row" key={key}><label title={board?name:key}>
        <input type="checkbox" checked={done} onChange={()=>{
          if(!board)return toggle(key);
          update({...board,lists:board.lists.map(l=>({...l,tasks:l.tasks.map(t=>t.id===key?{...t,done:!done}:t)}))});
        }}/>
        <span>{name}</span>{hourly&&duration(ms)}</label>
        {config.mode!=='project'?<strong>{money(config.rate*units)}</strong>:editing===key?
          <form onSubmit={e=>{
            e.preventDefault();
            if(setPrice(key,Number(new FormData(e.currentTarget).get('price'))))edit('');
          }} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();edit('')}}}>
            <input name="price" type="number" required min="0" step="0.01" max="999999999"
              aria-label={'Preço de '+name} autoFocus defaultValue={projectPrice(config,key)}/>
            <button type="submit">Salvar</button>
            <button type="button" onClick={()=>edit('')}>Cancelar</button>
          </form>:
          <button className="commission-price" title={'Editar preço de '+name} onClick={()=>edit(key)}>
            {money(projectPrice(config,key))}
          </button>}
        {config.mode==='project' && config.prices?.[key]!=null &&
          <button title="Usar o preço da pasta" onClick={()=>{if(setPrice(key,null))edit('')}}>Restaurar padrão</button>}
      </div>)}</div>
  </details>;
}

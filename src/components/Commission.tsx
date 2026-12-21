import { useEffect, useState } from 'react';
import { activityKey, duration, readActivity } from '../utils/activity';
import { commissionRows, projectPrice, totals, type Commission } from './commissionModel';
import type { Client, Library } from './clientLibrary';
import type { Board } from './boardModel';
import './Commission.css';

const modes={project:'Por arquivo',item:'Por item do checklist',hour:'Por hora'} as const;
const hints={
  project:'Você pode ajustar o preço de cada arquivo no resumo da comissão.',
  item:'Cada tarefa dos quadros da pasta conta como um item do checklist.',
  hour:'O cálculo inclui todo o tempo registrado nos arquivos, mesmo em andamento.',
};
const currencies=['BRL','USD','EUR','GBP','JPY','CAD','AUD','MXN','ARS','CLP','CNY','CHF','INR','KRW','PEN','PLN','UYU'];

export function CommissionFields({value}:{value?:Commission}){
  const [enabled,toggle]=useState(!!value);
  const [mode,setMode]=useState(value?.mode??'project');
  const [currency,setCurrency]=useState(value?.currency??'BRL');
  return <div className="commission-fields">
    <label><input type="checkbox" name="work" checked={enabled} onChange={e=>toggle(e.target.checked)}/>Ativar comissão</label>
    {!enabled && value && <p role="status">Ao salvar, você remove a comissão e os preços personalizados da pasta.</p>}
    <fieldset hidden={!enabled} disabled={!enabled}>
      <label>Cobrança
      <select name="mode" aria-label="Cobrança" value={mode} onChange={e=>setMode(e.target.value as Commission['mode'])}>
        {Object.entries(modes).map(([key,text])=><option key={key} value={key}>{text}</option>)}
      </select></label>
      <div>
        <label>Valor
        <input name="rate" aria-label="Valor" placeholder="Valor" type="number" required min="0.01" step="0.01"
          max="999999999" defaultValue={value?.rate}/></label>
        <label>Moeda
        <select name="currency" aria-label="Moeda" value={currency} onChange={e=>setCurrency(e.target.value)}>
          {currencies.map(c=><option key={c}>{c}</option>)}
        </select></label>
      </div>
      {value?.prices && currency!==value.currency && Object.keys(value.prices).length>0 &&
        <p role="status">Salvar com outra moeda remove os preços personalizados.</p>}
      <p aria-live="polite">{hints[mode]}</p>
      <details><summary>Quais pastas entram no cálculo?</summary>
        <p>Esta pasta e suas subpastas. A partir de uma subpasta com comissão própria, o cálculo é separado.</p>
      </details>
    </fieldset>
  </div>;
}

export function readCommission(form:FormData){
  return form.has('work')?{mode:form.get('mode') as Commission['mode'],currency:String(form.get('currency')),
    rate:Number(form.get('rate'))}:null;
}

export function CommissionSummary({folder,byId,projects,groups,toggle,update,setPrice,onEdit}:{
  folder:Client;byId:Map<string,Client>;projects:Library['projects'];groups:Map<string,Board[]>;
  onEdit:()=>void;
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
  const unit=config.mode==='item'?(rows.length===1?'item':'itens'):(rows.length===1?'arquivo':'arquivos');
  return <details className="commission-summary">
    <summary>
      <strong>Comissão</strong> · {money(config.rate)} {modes[config.mode].toLowerCase()}
      <span>{rows.filter(r=>r.done).length}/{rows.length} {unit}</span>
      {hourly?<b>{duration(ms)} · Estimativa de {money(total)}</b>:<b>Concluído · {money(done)} de {money(total)}</b>}
    </summary>
    <button type="button" className="edit-commission" onClick={onEdit}>Editar cobrança</button>
    {!rows.length ? <p>{config.mode==='item'?'Adicione tarefas a um quadro nesta pasta.':'Mova arquivos para esta pasta.'}</p> :
      <p>{hourly?hints.hour:config.mode==='item'?'Marcar um item também conclui a tarefa no quadro.':
        'Clique no preço para ajustá-lo por arquivo.'} Os valores não indicam pagamento.</p>}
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
        {config.mode==='project' && editing!==key && config.prices?.[key]!=null &&
          <button title="Usar o preço da pasta" onClick={()=>{if(setPrice(key,null))edit('')}}>Restaurar padrão</button>}
      </div>)}</div>
  </details>;
}

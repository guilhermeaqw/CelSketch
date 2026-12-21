import type { Client, Library } from './clientLibrary';
import type { Board } from './boardModel';

export type Commission={
  mode:'project'|'item'|'hour';
  rate:number;
  currency:string;
  completed:string[];
  prices?:Record<string,number>;
};

export function commissionRows(id:string,byId:Map<string,Client>,projects:Library['projects'],
  groups:Map<string,Board[]>,activity:Record<string,{ms:number}>){
  const config=byId.get(id)?.commission;
  if(!config)return [];
  const included=new Set([id]);
  for(const folder of byId.keys()){
    let current=folder;
    while(current && current!==id && !byId.get(current)?.commission){
      current=byId.get(current)?.parentId??'';
    }
    if(current===id)included.add(folder);
  }
  const rows:{key:string;name:string;done:boolean;ms:number;units:number;board?:Board}[]=[];
  if(config.mode==='item'){
    for(const folder of included)for(const board of groups.get(folder)??[]){
      for(const list of board.lists)for(const task of list.tasks){
        rows.push({key:task.id,name:(board.title||'Quadro')+' / '+task.text,done:task.done,ms:0,units:1,board});
      }
    }
  }else{
    const completed=new Set(config.completed);
    for(const [key,folder] of Object.entries(projects)){
      if(!included.has(folder))continue;
      const ms=activity['file:'+key]?.ms||0;
      rows.push({key,name:key.split(/[\\/]/).pop()||key,done:completed.has(key),ms,
        units:config.mode==='hour'?ms/3600000:1});
    }
  }
  return rows;
}

export function projectPrice(config:Commission,key:string){
  return config.mode==='project' && config.prices && Object.prototype.hasOwnProperty.call(config.prices,key)
    ?config.prices[key]:config.rate;
}

export function totals(config:Commission,rows:ReturnType<typeof commissionRows>){
  let total=0,done=0,ms=0;
  for(const row of rows){
    const amount=row.units*projectPrice(config,row.key);
    total+=amount;
    ms+=row.ms;
    if(row.done)done+=amount;
  }
  return {total,done,ms};
}

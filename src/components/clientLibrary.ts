export const libraryKey = 'celsketch_library_v1';
import type { Commission } from './commissionModel';
export type Client = { commission?:Commission; id: string; name: string; parentId?: string };
export type Library = { manualOrder?:boolean; clients: Client[]; projects: Record<string, string> };
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function readLibrary(): Library {
  const raw = localStorage.getItem(libraryKey);
  if (!raw) return { clients: [], projects: {} };
  const data = JSON.parse(raw);
  if (!Array.isArray(data?.clients) || !data.clients.every((c: Client) =>
    typeof c?.id === 'string' && typeof c.name === 'string') ||
    !data.projects || typeof data.projects !== 'object' || Array.isArray(data.projects) ||
    !Object.values(data.projects).every(id => typeof id === 'string')) {
    throw Error('Não foi possível ler as pastas salvas.');
  }
  folderIndex(data.clients);
  return data;
}

export function folderIndex(clients: Client[]) {
  const byId = new Map(clients.map(c => [c.id,c]));
  const children = new Map<string,Client[]>();
  if (byId.size !== clients.length) throw Error('Há pastas duplicadas na biblioteca.');
  for (const c of clients) {
    const parent = c.parentId ?? '';
    if (!c.id || typeof parent !== 'string' || (parent && !byId.has(parent)))
      throw Error('Pasta de origem inválida.');
    const list = children.get(parent) ?? [];
    list.push(c);
    children.set(parent,list);
  }
  const paths = new Map<string,string>();
  const stack = [...(children.get('') ?? [])].reverse();
  while (stack.length) {
    const c = stack.pop()!;
    paths.set(c.id,c.parentId ? paths.get(c.parentId) + ' / ' + c.name : c.name);
    const list = children.get(c.id) ?? [];
    for (let i=list.length-1;i>=0;i--) stack.push(list[i]);
  }
  if (paths.size !== clients.length) throw Error('Uma pasta não pode ficar dentro de si mesma.');
  return {byId,children,paths};
}

function folder(id:string,name:string,parentId:string):Client {
  return parentId ? {id,name,parentId} : {id,name};
}

export type FolderPlacement = { anchor:string; side:'before'|'after' };
export type Action =
  | { kind: 'sync' }
  | { kind: 'forget'; path: string }
  | { kind:'price'; id:string; path:string; price:number|null }
  | { kind:'complete'; id:string; path:string }
  | { kind: 'create' | 'rename'; commission?:Omit<Commission,'completed'>|null; id: string; name: string; parentId?: string }
  | { kind: 'reparent'; id:string; parentId:string; placement?:FolderPlacement }
  | { kind: 'remove'; id: string }
  | { kind: 'move'; id: string; path: string };

export function updateLibrary(data: Library, paths: string[], action: Action): Library {
  let { clients, projects } = data;
  const missing = paths.filter(path => !Object.prototype.hasOwnProperty.call(projects, path));
  if (missing.length) projects = { ...projects, ...Object.fromEntries(missing.map(path => [path, ''])) };
  if (action.kind === 'forget') {
    const copy = { ...projects };
    delete copy[action.path];
    return {...data,clients, projects:copy};
  }
  if (action.kind !== 'sync') {
    const { id, kind } = action;
    if (kind !== 'create' && id && !clients.some(c => c.id === id)) throw Error('A pasta não existe mais.');
    if(kind==='price'){
      const {price,path}=action;
      if(price!==null&&(!Number.isFinite(price)||price<0||price>999999999))throw Error('Confira o preço.');
      clients=clients.map(c=>{
        if(c.id!==id||c.commission?.mode!=='project')return c;
        const prices={...c.commission.prices};
        if(price===null)delete prices[path];
        else prices[path]=price;
        return {...c,commission:{...c.commission,prices}};
      });
    }else if(kind==='complete'){
      clients=clients.map(c=>{
        if(c.id!==id||!c.commission)return c;
        const paths=new Set(c.commission.completed);
        if(!paths.delete(action.path))paths.add(action.path);
        return {...c,commission:{...c.commission,completed:[...paths]}};
      });
    } else if (kind === 'move') {
      projects = { ...projects, [action.path]: id };
    } else if (kind === 'remove') {
      const parent = clients.find(c=>c.id===id)?.parentId ?? '';
      const siblings = new Set(clients.filter(c=>c.id!==id && (c.parentId??'')===parent).map(c=>normalize(c.name)));
      clients = clients.filter(c => c.id !== id).map(c=>{
        if(c.parentId!==id) return c;
        if(siblings.has(normalize(c.name))) throw Error('Renomeie a subpasta “'+c.name+'” antes de remover. Já existe outra com esse nome no destino.');
        return {...folder(c.id,c.name,parent),...(c.commission?{commission:c.commission}:{})};
      });
      projects = Object.fromEntries(Object.entries(projects).map(([path, folder]) => [path, folder === id ? parent : folder]));
    } else {
      const name = kind==='reparent' ? clients.find(c=>c.id===id)!.name : action.name.trim();
      if (!normalize(name)) throw Error('Informe o nome da pasta.');
      const existing = clients.find(c=>c.id===id);
      if(kind==='create' && existing) throw Error('A pasta já existe.');
      const parent = action.parentId ?? existing?.parentId ?? '';
      if (clients.some(c => c.id !== id && (c.parentId??'')===parent && normalize(c.name) === normalize(name))) {
        throw Error('Já existe uma pasta com esse nome.');
      }
      const next=folder(id,name,parent);
      const old=existing?.commission;
      if(kind==='reparent'||action.commission===undefined){
        if(old)next.commission=old;
      }else if(action.commission){
        const {mode,rate,currency}=action.commission;
        if(!Number.isFinite(rate)||rate<=0||!/^[A-Z]{3}$/.test(currency))throw Error('Confira o valor e a moeda.');
        next.commission={mode,rate,currency,completed:old?.completed??[]};
        if(old?.prices&&old.currency===currency)next.commission.prices=old.prices;
      }
      clients = kind === 'create' ? [...clients,next] : clients.map(c => c.id === id ? next : c);
      folderIndex(clients);
      if(kind==='reparent' && action.placement) {
        const {anchor,side}=action.placement;
        const ordered=clients.filter(c=>c.id!==id);
        const index=ordered.findIndex(c=>c.id===anchor && (c.parentId??'')===parent);
        if(index<0) throw Error('O destino mudou. Tente arrastar a pasta novamente.');
        ordered.splice(index+(side==='after'?1:0),0,next);
        return {...data,clients:ordered,projects,manualOrder:true};
      }
      if(!data.manualOrder) clients.sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
  }
  return clients === data.clients && projects === data.projects ? data : { ...data, clients, projects };
}

export function folderContents(index:ReturnType<typeof folderIndex>,filter:string,
  all:string[],projects:Library['projects'],query:string) {
  const counts=new Map<string,number>();
  const matches=new Set<string>();
  for(const path of all) {
    const id=projects[path] || '';
    counts.set(id,(counts.get(id)??0)+1);
    if(query && normalize(path).includes(query)) matches.add(id);
  }
  // Children precede their parent in reverse traversal. Count each project once.
  for(const id of [...index.paths.keys()].reverse()){
    const parent=index.byId.get(id)?.parentId;
    if(query && normalize(index.paths.get(id)!).includes(query)) matches.add(id);
    if(!parent) continue;
    counts.set(parent,(counts.get(parent)??0)+(counts.get(id)??0));
    if(matches.has(id)) matches.add(parent);
  }
  const folders=filter && index.byId.has(filter)
    ? (index.children.get(filter)??[]).filter(c=>!query || matches.has(c.id)) : [];
  return {counts,folders};
}

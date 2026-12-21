export type Task = { id:string; text:string; done:boolean };
export type List = { id:string; title:string; tasks:Task[] };
export type Board = {
  id:string; title:string; description:string; notes:string; lists:List[];
  folder:string; project:string;
};
export type Count = { done:number; total:number };
export function countTasks(board:Board):Count {
  let done=0,total=0;
  for(const list of board.lists) for(const task of list.tasks){
    total++;
    if(task.done) done++;
  }
  return {done,total};
}
export function organize(boards:Board[], folders:Map<string,{parentId?:string}>, projects:Record<string,string>) {
  const groups=new Map<string,Board[]>(), progress=new Map<string,Count>();
  const seen=new Set<string>();
  for(const board of boards){
    if(seen.has(board.id))continue;
    seen.add(board.id);
    const location=board.project ? projects[board.project] : board.folder;
    let id=folders.has(location)?location:'';
    const group=groups.get(id)??[];
    group.push(board);
    groups.set(id,group);
    const {done,total}=countTasks(board);
    if(!total)continue;
    const visited=new Set<string>();
    while(id && !visited.has(id)){
      visited.add(id);
      const old=progress.get(id);
      progress.set(id,{done:(old?.done??0)+done,total:(old?.total??0)+total});
      id=folders.get(id)?.parentId??'';
    }
  }
  return {groups,progress};
}

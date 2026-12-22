// No text from the document, stack, hardware identifiers or keyboard input crosses
// this channel. The renderer supplies counts, timings and fixed numeric codes.
const ms=(n:number)=>n<0?'n/d':n.toFixed(1).replace('.',',')+' ms';
const mib=(n:number)=>n<0?'n/d':(n/1048576).toFixed(1).replace('.',',')+' MiB';
const steps=['—','Cena','Composição','Pincel','Borracha','Reprodução de traços','Sobreposições'];
const presets=['outro','caneta','tinta','Fio de Nanquim','Kuro','aerógrafo suave','lápis','pixel',
  'linha','esboço','grafite','aerógrafo','pincel','água','marcador','Mina','Trama','Sumi','caneta de opacidade',
  'Arrasto','Nuvem','esfumar'];
const modes=['inicial','atualização','filtros','reprodução'];
const routes=['interface','segundo plano','retomado na interface'];
const outcomes=['falha','concluído','cancelado','recuperação'];
const types=['outro','TypeError','RangeError','ReferenceError','SyntaxError','DOMException','Error'];
const actions=['','Trocar cena','Redimensionar','Desfazer','Histórico / nova edição','Alterar pilha','Selecionar','Trocar ferramenta ou ponta','Visibilidade','Editar camada'];
const tools=['Seleção','Contorno','Laço','Laço poligonal','Preencher laço','Preencher polígono','Seleção retangular','Seleção elíptica','Varinha','Pincel','Lápis','Borracha','Liquify','Balde','Preencher','Gradiente','Linha','Retângulo','Elipse','Polígono','Estrela','Seta','Texto','Conta-gotas','Mão','Zoom'];
const sizes=new Map([['step',11],['begin',2],['stroke',12],['progress',5],['navigator',9],['save',7],['sample',27],['frame',6],['fault',5],['view',6]]);
export type Detail={message:string;slow?:boolean;error?:boolean;rank?:number;group?:string};

export function diagnosticLine(name:unknown,values:unknown):Detail|undefined {
  if(typeof name!=='string' || !Array.isArray(values) || (name==='path' ? values.length<5 || values.length>41 || values.length%4!==1 : sizes.get(name)!==values.length))return;
  for(const n of values)if(!Number.isFinite(n) || n< -1 || n>Number.MAX_SAFE_INTEGER)return;
  const v:number[]=values;
  switch(name){
    case 'path': {
      if(!v.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&(i===0 || i%4===1 || n<=1000)))return;
      return {message:'Traço #'+v[0]+' · amostras [ms, x‰, y‰, pressão‰] '+v.slice(1).join(',')};
    }
    case 'step': {
      const [id,action,tool,index,count,selected,frame,zoom,w,h,folder]=v;
      if(!actions[action] || index>count || !Number.isInteger(id))return;
      return {message:'Passo #'+id+' · '+actions[action]+' · '+(tools[tool]??'outra ferramenta')+
        ' · '+(folder?'pasta':'camada')+' '+index+'/'+count+' · seleção '+selected+' · quadro '+frame+
        ' · '+w+' × '+h+' · zoom '+(zoom*100).toFixed(2)+'%'};
    }
    case 'begin':{
      const items=['Navegador','Salvamento automático','Salvamento manual'];
      if(!items[v[1]])return;
      return {message:items[v[1]]+' #'+v[0]+' · início'};
    }
    case 'stroke':{
      const [id,points,frames,first,last,gaps,severe,at,firstFrame,delay,after,preset]=v;
      return {message:'Traço #'+id+' · '+(presets[preset]??'outro')+' · '+points+' pontos · '+frames+' quadros'+
        ' · 1º quadro '+ms(firstFrame)+' · pico nos 1º e último segundos '+ms(first)+' / '+ms(last)+
        ' · pausas ≥50 / ≥100 ms '+gaps+' / '+severe+' · pior intervalo aos '+ms(at)+
        ' · maior espera de entrada '+ms(delay)+' · 1º quadro após soltar '+ms(after),
        slow:after>=50 || delay>=100,rank:after,group:'Após soltar'};
    }
    case 'progress':{
      const [id,duration,points,gap,pauses]=v;
      return {message:'Traço #'+id+' em andamento · '+ms(duration)+' · '+points+' pontos · pico '+ms(gap)+' · pausas ≥50 ms '+pauses};
    }
    case 'navigator':{
      const [id,wall,busy,peak,slices,w,h,paused,mode]=v;
      return {message:'Navegador #'+id+' · '+(modes[mode]??'outro')+' · '+w+' × '+h+' · total '+ms(wall)+
        ' · desenho síncrono '+ms(busy)+' · '+slices+' etapas · pior etapa '+ms(peak)+' · adiado por traço '+ms(paused),
        slow:peak>=50 || wall-paused>=500,rank:wall,group:'Navegador (tempo total)'};
    }
    case 'save':{
      const [id,auto,pack,write,bytes,result,route]=v;
      return {message:(auto?'Salvamento automático':'Salvamento manual')+' #'+id+' · '+(outcomes[result]??'outro')+
        ' · compactação '+ms(pack)+' ('+(routes[route]??'outro')+') · gravação e comunicação '+ms(write)+' · '+mib(bytes),
        error:result===0,slow:pack+write>=1000,rank:pack+write,group:'Salvar (compactar e gravar)'};
    }
    case 'sample':{
      const [w,h,infinite,zoom,frame,layers,masks,effects,undo,redo,fps,gap,block,step,peak,tiles,unique,full,cached,updated,bytes,budget,freed,post,rec,adopted,replays]=v;
      return {message:(infinite?'Tela infinita':w+' × '+h)+' · zoom '+String(Number((zoom*100).toFixed(2))).replace('.',',')+'% · quadro '+frame+
        ' · '+layers+' camadas · '+masks+' com máscara · '+effects+' ajustes ativos · desfazer/refazer '+undo+'/'+redo+
        ' · pós '+(post?'ligada':'desligada')+' · REC '+(rec?'ligado':'desligado')+
        '\r\n                '+fps+' FPS · intervalo '+ms(gap)+' · tarefa longa '+ms(block)+' · etapa mais lenta '+
        (steps[step]??'—')+' '+ms(peak)+(tiles===-1?'':' · tiles recentes '+tiles+' / únicos '+unique+' · quadros inteiros '+full)+
        (cached<0?'':' · tiles em cache '+cached+' / atualizados '+updated)+
        '\r\n                Caches estimados '+mib(bytes)+' de '+mib(budget)+' · liberado na sessão '+mib(freed)+
        ' · traços reaproveitados / recalculados na sessão '+adopted+'/'+replays,
        slow:gap>=50 || peak>=50,rank:gap,group:'Intervalo amostrado'};
    }
    case 'frame':{
      const [duration,blocking,scripts,render,focus,drawing]=v;
      return {message:'Quadro longo · '+ms(duration)+' · bloqueio '+ms(blocking)+' · scripts observados '+ms(scripts)+
        ' · fase final de renderização '+ms(render)+' · '+(focus?'em foco':'sem foco')+(drawing?' · desenhando ao registrar':''),
        slow:true,rank:duration,group:'Quadro longo'};
    }
    case 'view':{
      const [zoom,from,to,count,duration,gap]=v;
      const pct=(scale:number)=>String(Number((scale*100).toFixed(2))).replace('.',',')+'%';
      const name=zoom?'Zoom '+pct(from)+' → '+pct(to):'Deslocamento a '+pct(to);
      return {message:name+(count===1?' · 1 alteração':' · '+count+' alterações em '+ms(duration))+' · maior intervalo até estabilizar '+ms(gap),
        slow:gap>=50,rank:gap,group:'Navegação'};
    }
    case 'fault':{
      const [promise,kind,line,column,asset]=v;
      return {message:(promise?'Falha assíncrona':'Erro na interface')+' · '+(types[kind]??'outro')+
        (asset?' · recurso local':'')+(line>0?' · linha '+line+' · coluna '+column:''),error:true};
    }
  }
}

export function sessionPeaks(){
  const peaks=new Map<string,{duration:number;line:string}>();
  return {
    add(group:string,duration:number,line:string){
      if(duration>0 && duration>(peaks.get(group)?.duration??0))peaks.set(group,{duration,line});
    },
    lines(){
      return [...peaks].map(([name,{duration,line}])=>name+' · '+ms(duration)+'\r\n    '+line);
    }
  };
}

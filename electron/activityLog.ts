import { app, ipcMain, shell, type WebContents } from 'electron';
import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { diagnosticLine, sessionPeaks } from './diagnosticLines';
import { lastIncidents, resourceSnapshot, systemSummary } from './sessionReport';
import { totalmem } from 'node:os';

const labels:Record<string,string>={
  focus:'Janela em foco', blur:'Janela perdeu o foco', minimize:'Janela minimizada',
  restore:'Janela restaurada', maximize:'Janela maximizada', unmaximize:'Janela em tamanho normal',
  unresponsive:'Janela sem resposta', responsive:'Janela voltou a responder', close:'Fechando janela',
  'main:delay':'Atraso do temporizador do aplicativo', 'renderer:longTask':'Tarefa longa', 'renderer:longTaskDrawing':'Tarefa longa desenhando',
  'renderer:longTaskUnfocused':'Tarefa longa sem foco', 'renderer:error':'Erro na interface',
  'renderer:rejection':'Falha em tarefa assíncrona', 'frame:gap':'Maior intervalo entre quadros',
  'wand:trace':'Varinha · leitura da imagem e contornos', 'wand:select':'Varinha · aplicação da seleção',
  'scene:change':'Troca de cena', 'layer:select':'Seleção de camada',
  'layers:countChanged':'Quantidade de camadas alterada',
  'timeline:play':'Reprodução iniciada', 'timeline:stop':'Reprodução parada',
  'file:getLaunchFile':'Verificar arquivo inicial','file:pickSaveTarget':'Escolher destino',
  'file:saveImageCopy':'Salvar cópia da imagem','file:saveBinaryCopy':'Salvar cópia PSD','file:saveProjectAs':'Salvar projeto como',
  'file:autoSave':'Salvamento automático','file:listRecoveries':'Listar cópias de recuperação',
  'file:checkRecovery':'Verificar recuperação','file:clearRecovery':'Limpar cópia de recuperação',
  'file:openProjectByPath':'Abrir arquivo de projeto','file:importExternal':'Importar arquivo',
  'file:importAudio':'Importar áudio','file:readAudioByPath':'Carregar áudio',
  'file:exportPng':'Exportar PNG','file:pickDirectory':'Escolher pasta',
  'file:getNextStepNumber':'Verificar sequência','file:saveBinaryFile':'Salvar arquivo',
  'launcher:getPrefs':'Ler preferências','launcher:setPrefs':'Salvar preferências',
  'launcher:takeAction':'Verificar ação inicial','launcher:launchEditor':'Abrir editor',
  'launcher:openLauncher':'Abrir biblioteca','launcher:pickProjectFile':'Escolher projeto',
  'updater:check':'Procurar atualizações','updater:getLastCheck':'Consultar última verificação',
  'updater:download':'Baixar atualização','updater:cancelDownload':'Cancelar download',
  'updater:install':'Instalar atualização','ref:openPopout':'Abrir referências',
  'ref:closePopout':'Fechar referências','tool:brush':'Pincel','tool:eraser':'Borracha',
  'tool:lasso':'Laço','tool:select':'Seleção','tool:paint':'Balde de tinta',
  'stage:Composicao':'Pico na composição','stage:Sobreposicoes':'Pico nas sobreposições',
  'stage:Reproducaodetracos':'Pico ao redesenhar traços',
  'file:openProject':'Abrir projeto', 'file:saveProject':'Salvar projeto'
};
const clock=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const date=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short'});
function describe(event:string,data:Record<string,unknown>={}):string{
  if(event==='stroke'||event==='detail')return String(data.message);
  if(event.startsWith('penup:')) return 'Redesenho completo ao soltar — '+event.slice(6);
  if(event.startsWith('adoption:')) return 'Traço recalculado ao soltar — '+event.slice(9);
  if(event==='tiles:live') return Number(data.ms)<0?'Traço em quadro inteiro':'Tiles do traço — '+data.ms;
  if(event==='tiles:cached') return Number(data.ms) < 0 ? 'Sem projeção por tiles' : 'Tiles em cache — '+data.ms;
  if(event==='tiles:updated') return 'Tiles na última atualização — '+data.ms;
  if(event==='frame:pauses') return 'Pausas de 50 ms ou mais no intervalo — '+data.ms;
  if(event==='Desempenho'){
    const percentage=(value:unknown)=>typeof value==='number'?value.toFixed(1).replace('.',',')+'%':'sem leitura';
    return ['CPU '+percentage(data.cpu),'GPU '+percentage(data.gpu),
      data.ram==null?'RAM sem leitura':'RAM '+data.ram+' MiB',
      'RAM livre '+data.availableRam+' MiB', data.accelerated?'Canvas acelerado':'Canvas por software'].join(' | ');
  }
  if(event.startsWith('error:'))return 'Falha em '+describe(event.slice(6),data);
  const name=labels[event] ?? event.replace(/^error:/,'Falha em ').replace(/^tool:/,'Ferramenta ').replace(/^stage:/,'Pico em ');
  if(data.code!=null)return name+' (código '+data.code+')';
  return data.ms ? name+' | '+data.ms+' ms' : name;
}

export function installActivityLog() {
  const file = join(app.getPath('userData'),'atividade.txt');
  const buffer:string[] = [];
  const peaks=sessionPeaks(),resources=resourceSnapshot();
  const started=new Date().toLocaleString('pt-BR');
  let context='', lost=0,strokes=0,slowStrokes=0;
  const windows=new WeakMap<WebContents,number>();
  let serial=0;
  const version = app.getVersion();
  let day='', latest='', alerts=0, errors=0;
  const highlights:string[]=[],recent:string[]=[];
  function flush(){
    if(!buffer.length)return true;
    const text=buffer.splice(0).join('');
    try {
      if(existsSync(file) && statSync(file).size + Buffer.byteLength(text)>2*1024*1024)
        {
          renameSync(file,join(app.getPath('userData'),'atividade-anterior.txt'));
          day='';
        }
      appendFileSync(file,text,{mode:0o600});
      return true;
    } catch { lost+=text.split('\r\n').length-1;return false; }
  }
  function record(event:string, sender?:WebContents, data?:Record<string,unknown>){
    if(buffer.length>=256){lost++;return;}
    let area='Aplicativo';
    if(sender && !sender.isDestroyed()){
      const url=sender.getURL();
      area=url.includes('mode=launcher')?'Launcher':url.includes('mode=reference')?'Referências':'Editor';
    }
    if(sender){
      if(!windows.has(sender))windows.set(sender,++serial);
      area+=' #'+windows.get(sender);
    }
    const now=new Date();
    if(day!==date.format(now)){
      day=date.format(now);
      buffer.push('\r\n=== CelSketch '+version+'   |   '+day+' ===\r\n\r\n');
    }
    const error=data?.error===true || event.startsWith('error:') || ['renderer:error','renderer:rejection','Falha ao carregar'].includes(event);
    const slow=data?.slow===true||event==='unresponsive'||event.startsWith('renderer:longTask')||
      ((event==='frame:gap'||event.startsWith('stage:')) && Number(data?.ms)>=50);
    const flag=error?'[ERRO] ':slow?'[LENTIDÃO] ':'';
    const line=clock.format(now)+','+String(now.getMilliseconds()).padStart(3,'0')+'  '+area.padEnd(12)+'  '+flag+describe(event,data);
    if(typeof data?.rank==='number' && typeof data.group==='string')peaks.add(data.group,data.rank,line);
    if(event.startsWith('renderer:longTask'))peaks.add('Tarefa longa',Number(data?.ms),line);
    const snapshot=slow || error ? resources(sender) : undefined;
    if(error||slow){
      if(error)errors++;else alerts++;
      highlights.unshift(line);
      highlights.length=Math.min(6,highlights.length);
    }
    if(event==='Desempenho') latest=line;
    else if(event==='detail' && data?.group==='Intervalo amostrado')context=line;
    else if(!flag && event!=='frame:gap' && !event.startsWith('stage:') && event!=='Abrir logs'){
      recent.unshift(line);
      recent.length=Math.min(recent.length,12);
    }
    buffer.push(line+'\r\n');
    if(snapshot)buffer.push('                '+snapshot+'\r\n');
  }
  record('Início');
  // Chromium can report software rendering until the GPU process is ready.
  app.once('gpu-info-update',()=>record('detail',undefined,{message:'Inicialização gráfica · '+systemSummary()[1]}));
  ipcMain.on('log:diagnostic',(e,name,values)=>{
    const detail=diagnosticLine(name,values);
    if(detail)record('detail',e.sender,detail);
  });
  let tick=performance.now();
  setInterval(()=>{
    const now=performance.now(),delay=now-tick-2000;
    tick=now;
    if(delay>=150)record('main:delay',undefined,{ms:Math.round(delay),slow:true,rank:delay,group:'Temporizador do aplicativo'});
    flush();
  },2000).unref();
  app.once('will-quit',()=>{record('Saída');flush();});
  app.on('browser-window-created',(_,win)=>{
    const wc=win.webContents;
    wc.on('did-finish-load',()=>record('Carregado',wc));
    wc.on('did-fail-load',(_,code)=>record('Falha ao carregar',wc,{code}));
    for(const key of ['focus','blur','minimize','restore','maximize','unmaximize','unresponsive','responsive','close'] as const)
      win.on(key as 'focus',()=>record(key,wc));
  });
  ipcMain.on('log:stroke',(e,phase,values,tool,input)=>{
    if(!Array.isArray(values)||values.length>7||!values.every(Number.isFinite))return;
    const [id,down,a,b,up,gap,duration]=values;
    const ms=(n:number)=>n.toFixed(1).replace('.',',')+' ms';
    const title='Traço #'+id+' · ';
    if(phase==='start' && values.length===4){
      const device=input==='pen'?'caneta':input==='mouse'?'mouse':'toque';
      const brush=tool==='eraser'?'Borracha':tool==='pencil'?'Lápis':'Pincel';
      record('stroke',e.sender,{slow:down>=50,message:title+brush+' com '+device+' · '+Math.round(a)+' px · opacidade '+Math.round(b*100)+'% · início '+ms(down)});
    } else if(values.length===7 && (phase==='end'||phase==='cancel')){
      strokes++;
      const slow=Math.max(down,b,up,gap)>=50;
      if(slow)slowStrokes++;
      record('stroke',e.sender,{slow,rank:gap,group:'Durante o traço',message:title+
        (phase==='end'?'Finalizado':'Cancelado')+' · duração '+ms(duration)+' · '+a+
        ' movimentos · movimento mais lento '+ms(b)+' · fim '+ms(up)+' · maior intervalo visual '+ms(gap)});
    }
  });
  ipcMain.on('log:event',(e,name,ms)=>{
    if(typeof name==='string' && /^[a-zA-Z:_-]{1,64}$/.test(name) && Number.isFinite(ms))
      record(name,e.sender,{ms:Math.round(ms)});
  });
  ipcMain.handle('log:open',async e=>{
    record('Abrir logs',e.sender);
    if(!flush())return false;
    const report=join(app.getPath('userData'),'CelSketch - Registro.txt');
    try {
      const lines=(await readFile(file,'utf8')).split(/\r?\n/);
      const incidents=await lastIncidents();
      const summary=[
        'CELSKETCH  '+version+'     '+new Date().toLocaleString('pt-BR'),
        '', 'RESUMO DESTA SESSÃO',
        'Início                '+started,
        'Traços encerrados     '+strokes+' · com pausa de 50 ms ou mais '+slowStrokes,
        'Erros registrados     '+errors,
        'Avisos de lentidão    '+alerts,
        ...(lost?['Registros perdidos    '+lost]:[]),
        '', 'SISTEMA AO ABRIR O REGISTRO', ...systemSummary(),
        ...(context?['','ÚLTIMA AMOSTRA DA CENA',context]:[]),
        ...(latest?[latest]:[]),
        '', 'MAIORES TEMPOS DA SESSÃO', ...peaks.lines(),
        'Os tempos podem se sobrepor. Uma espera longa pode incluir trabalho em segundo plano.',
        'n/d indica que não houve medição. A leitura de uso da GPU depende do F9 aberto.',
        '', 'AVISOS MAIS RECENTES',
        ...(highlights.length?highlights:['Nenhum aviso nesta sessão.']),
        '', 'ÚLTIMAS AÇÕES  ·  mais recentes primeiro',
        ...recent,
        ...(incidents.length?['','INCIDENTES LOCAIS RECENTES  ·  inclui sessões anteriores',...incidents]:[]),
        '', 'HISTÓRICO DETALHADO  ·  em ordem de horário',
        ...lines
      ];
      await writeFile(report,summary.join('\r\n'),{mode:0o600});
      return (await shell.openPath(report)) === '';
    } catch { return (await shell.openPath(file)) === ''; }
  });
  return (sender:WebContents,metrics:Record<string,unknown>)=>{
    record('Desempenho',sender,metrics);
    return Math.round(totalmem()/1048576);
  };
}

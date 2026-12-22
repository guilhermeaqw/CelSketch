import { liveTiles, penUpStats } from '../tiles/paintStats';
import { readBackdropTiles } from './canvas/tileBackdrop';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { getPerfSnapshot, setPerfMonitorOpen, startPerfCollector, subscribePerf, type PerfSample as Sample } from './perfCollector';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, ChevronDown, Cpu, FolderOpen, Grid2X2, GripHorizontal, MemoryStick, MonitorPlay, Pause, TriangleAlert, X } from 'lucide-react';
import './PerformanceMonitor.css';

function level(key:'fps'|'gap'|'cpu'|'gpu'|'ram', sample?:Sample) {
  const v=sample?.[key];
  if(v==null)return undefined;
  if(key==='fps')return v>=55?'bom':v>=30?'médio':'ruim';
  if(key==='gap')return v<=20?'bom':v<=50?'médio':'ruim';
  if(key==='ram' && !sample?.totalRam)return undefined;
  const percent=key==='ram'?v*100/sample!.totalRam!:v;
  const [warn,high]=key==='ram'?[20,40]:[70,90];
  return percent<warn?'bom':percent<high?'médio':'ruim';
}

export function PerformanceMonitor() {
  const [open,setOpen] = useState(false);
  // Collection starts with the app and keeps counting while closed;
  // opening F9 shows the history already collected.
  useEffect(() => { startPerfCollector(); }, []);
  useEffect(() => { setPerfMonitorOpen(open); }, [open]);
  useEffect(() => {
    const toggle = () => setOpen(v => !v);
    window.addEventListener('celsketch:monitor', toggle);
    return () => window.removeEventListener('celsketch:monitor', toggle);
  }, []);
  return open ? <Monitor close={() => setOpen(false)} /> : null;
}

function Monitor({ close }: { close:()=>void }) {
  const snapshot = useSyncExternalStore(subscribePerf, getPerfSnapshot);
  const samples = snapshot.samples;
  const [logError,setLogError] = useState(false);
  const [details,setDetails] = useState(false);
  const [technical,setTechnical] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(()=>{
    const node = panel.current!;
    function fit() {
      const box = node.getBoundingClientRect();
      node.style.top = Math.max(0,Math.min(box.top,innerHeight-box.height))+'px';
      node.style.left = Math.max(0,Math.min(box.left,innerWidth-box.width))+'px';
    }
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    window.addEventListener('resize',fit);
    return ()=>{ observer.disconnect(); window.removeEventListener('resize',fit); };
  },[]);
  const offset = useRef<{x:number;y:number} | undefined>(undefined);
  const tiles = technical && details ? readBackdropTiles() : undefined;
  const sample = samples[samples.length-1];
  // Totals count the whole session, including while the monitor was closed.
  const stalls=snapshot.stalls;
  const slowest=snapshot.slowest;
  const peak=snapshot.peakHot;
  const memoryPeak=snapshot.memoryPeak;
  const levels=(['fps','gap','cpu','gpu','ram'] as const).map(key=>level(key,sample));
  const overall=!sample?undefined:levels.includes('ruim')?'ruim':levels.includes('médio')?'médio':'bom';
  const overallLabel=!sample?'Coletando…':overall==='ruim'?'Crítico':overall==='médio'?'Alerta':'OK';
  return <aside className="perf-monitor" aria-label="Monitor de desempenho" ref={panel}>
    <header onPointerDown={e=>{
      if (e.button || (e.target as Element).closest('button')) return;
      const r = panel.current!.getBoundingClientRect();
      offset.current = {x:e.clientX-r.left,y:e.clientY-r.top};
      e.currentTarget.setPointerCapture(e.pointerId);
    }} onPointerMove={e=>{
      const p = panel.current, d = offset.current;
      if (!p || !d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      p.style.left = Math.max(0,Math.min(innerWidth-p.offsetWidth,e.clientX-d.x))+'px';
      p.style.top = Math.max(0,Math.min(innerHeight-p.offsetHeight,e.clientY-d.y))+'px';
    }}><span className="perf-title" title="Arraste para mover"><GripHorizontal size={15} aria-hidden="true"/>Desempenho</span>
      <span className="perf-status" data-level={overall} title="Estado dos indicadores atuais">{overallLabel}</span>
      <button className="perf-close" aria-label="Fechar monitor" title="Fechar monitor" onClick={close}><X size={15}/></button>
      <button className="perf-toggle" aria-expanded={details} onClick={()=>setDetails(v=>!v)}
        title={details?'Recolher detalhes':'Detalhes de uso e diagnóstico'}>
        <span className="perf-sr">{details?'Menos detalhes':'Detalhes'}</span><ChevronDown size={16}/>
      </button>
    </header>
    <div className="perf-plots">
      <Plot samples={samples} metric="fps"/>
      <Plot samples={samples} metric="gap"/>
    </div>
    {details && <section className="perf-summary" aria-label="Detalhes de desempenho">
      <div className="perf-resources">{resources.map(({key,label,icon:Icon,help})=>{
        const value=sample?.[key];
        const max=key==='ram'?sample?.totalRam:100;
        const ratio=value!=null && max ? Math.min(1,value/max) : undefined;
        const text=value==null?'—':key==='ram'?Math.round(value)+' MiB':Math.round(value)+'%';
        const state=level(key,sample);
        return <div key={key} data-metric={key} title={help+(value==null?' · Sem leitura':'')}>
          <svg viewBox="0 0 72 40" aria-hidden="true">
            <path d="M5 36a31 31 0 0 1 62 0"/>
            {ratio!=null && ratio>0 && <path data-level={state} d="M5 36a31 31 0 0 1 62 0"
              pathLength="100" strokeDasharray={100*ratio+' 100'}/>}
          </svg>
          <span><Icon size={13}/>{label}</span>
          <output aria-label={label+', '+(value==null?'sem leitura':text)+(state?', '+state:'')}>{text}</output>
        </div>;
      })}</div>
      <div className="perf-pair">
        <span title="Intervalos de pelo menos 50 ms na sessão"><Pause size={13}/>Pausas <b>{stalls}</b></span>
        <span title="Maior intervalo da sessão"><Activity size={14}/>Máx. <b>{slowest} ms</b></span>
      </div>
      <div className="perf-scene">{sample?.scene ?? 'Coletando dados…'}</div>
      {sample && <div className="perf-info">
        <span role="status">{sample.accelerated==null?'Aceleração —':sample.accelerated?'Canvas acelerado':'Canvas por software'}</span>
        {sample.block>=50 && <span data-level="médio" title="Tempo de bloqueio da interface"><TriangleAlert size={12}/> {sample.block} ms</span>}
      </div>}
      <div className="perf-tools">
        <button aria-expanded={technical} onClick={()=>setTechnical(!technical)}>
          <Grid2X2 size={14}/>Diagnóstico<ChevronDown size={14}/>
        </button>
        <button onClick={async()=>{
          try { setLogError(!await window.harmonyAPI?.openLogs?.()); }
          catch { setLogError(true); }
        }} title="Abrir a pasta de registros do CelSketch"><FolderOpen size={14}/>Abrir logs</button>
      </div>
      {technical && <div className="perf-tech" data-tiles>
        <StrokeCounters/>
        <Stat label="Tiles em cache">{tiles?.cached ?? 0}</Stat>
        {tiles && <>
          <Stat label="Cache de fundo">{(tiles.bytes/1048576).toFixed(2).replace('.',',')} MiB · {tiles.size} px</Stat>
          <Stat label="Atualizados">{tiles.updated} / {tiles.total}</Stat>
          <Stat label="Traços redesenhados">{tiles.strokes}</Stat>
        </>}
        <Stat label="Pico de RAM">{memoryPeak ? memoryPeak+' MiB':'—'}</Stat>
        <Stat label="RAM livre">{sample?.available!=null?(sample.available/1024).toFixed(1).replace('.',',')+' GiB':'—'}</Stat>
        <Stat label="Amostras">{samples.length} / {snapshot.totalSamples}</Stat>
        {peak && <Stat label="Etapa mais lenta">{peak.step} · {peak.peak.toFixed(1).replace('.',',')} ms</Stat>}
      </div>}
      {logError && <div data-level="ruim" role="alert">Não foi possível abrir os registros.</div>}
    </section>}
  </aside>;
}

const resources = [
  {key:'cpu',label:'CPU',icon:Cpu,help:'Processador usado pelo aplicativo'},
  {key:'gpu',label:'GPU',icon:MonitorPlay,help:'Motor mais ocupado do processo gráfico'},
  {key:'ram',label:'RAM',icon:MemoryStick,help:'Memória do editor em relação à RAM total'}
] as const;

function Stat({label,children}:{label:string; children:React.ReactNode}) {
  return <div><span>{label}</span><b>{children}</b></div>;
}

// Fixed reference levels. Compress the range beyond 60 FPS or 50 ms so
// one long stall doesn't flatten the surrounding history.
function Plot({samples,metric}:{samples:Sample[];metric:'fps'|'gap'}) {
  const fps=metric==='fps';
  const latest=samples[samples.length-1];
  const value=latest?.[metric];
  const state=level(metric,latest);
  const label=fps?'Quadros por segundo da interface':'Maior intervalo entre quadros na última amostra';
  const help=label+(fps?' · Linha em 60 FPS':' · Linha em 20 ms')+' · Até 60 amostras';
  const y=(v:number)=>{
    const n=Math.max(0,v)/(fps?60:50);
    return +(38-26*Math.min(1,n)-Math.min(9,Math.log2(Math.max(1,n))*3)).toFixed(2);
  };
  const paths={'bom':'','médio':'','ruim':''};
  let trace='';
  let prev='';
  for(let i=0;i<samples.length;i++){
    const s=samples[i], x=118-2*(samples.length-1-i);
    const p=x+' '+y(s[metric]);
    trace+=(i?'L':'M')+p;
    const bucket=level(metric,s)!;
    if(!fps) paths[bucket]+='M'+x+' 38V'+y(s[metric]);
    else if(i) paths[bucket]+='M'+prev+'L'+p;
    prev=p;
  }
  return <div className="perf-plot" title={help} data-metric={metric}>
    <div><output data-level={state} aria-label={label+', '+(value==null?'sem leitura':value+(fps?' FPS':' ms')+', '+state)}>
      {value??'—'}</output><span>{fps?'FPS':'ms'}</span></div>
    <svg viewBox="0 0 120 40" aria-hidden="true">
      {fps && trace && <path className="perf-fill" d={trace+'V38H'+(120-2*samples.length)+'Z'}/>}
      <path className="perf-guide" d={'M0 '+y(fps?60:20)+'H120'}/>
      {Object.entries(paths).map(([key,d])=>d && <path key={key} data-level={key} d={d}/>)}
      {fps && value!=null && <circle data-level={state} cx="118" cy={y(value)} r="2"/>}
    </svg>
  </div>;
}

function StrokeCounters() {
  const [,refresh]=useState(0);
  useEffect(()=>{
    let previous=liveTiles.time+penUpStats.time;
    const timer=setInterval(()=>{
      if(previous===liveTiles.time+penUpStats.time)return;
      previous=liveTiles.time+penUpStats.time;
      refresh(n=>n+1);
    },100);
    return ()=>clearInterval(timer);
  },[]);
  const stats=liveTiles;
  const valid=stats.time>0 && stats.scene===useHarmonyStore.getState().activeSceneId;
  return <>
    <Stat label="Tiles em uso"><span data-live-tiles>{valid ? stats.count : 0}</span>
      {valid && (stats.partial ? ' / '+stats.total : ' · quadro inteiro')}</Stat>
    <Stat label="Únicos no traço"><span data-unique-tiles>{valid ? stats.unique : 0}</span></Stat>
    <Stat label="Quadros do traço"><span data-stroke-frames>{valid ? stats.frames : 0}</span></Stat>
    <Stat label="Quadros inteiros">{valid ? stats.full : 0}</Stat>
    <Stat label="Soltura local / integral"><span data-penup-local>{penUpStats.local}</span> / <span data-penup-fallback>{penUpStats.fallback}</span></Stat>
    <Stat label="Reuso / redesenho"><span data-adoption-taken>{penUpStats.adopted}</span> / <span data-adoption-replay>{penUpStats.replay}</span></Stat>
    {penUpStats.lastReason && <Stat label="Último motivo"><span data-penup-reason>{penUpStats.lastReason}</span></Stat>}
  </>;
}

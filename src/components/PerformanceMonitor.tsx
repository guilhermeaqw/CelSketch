import { liveTiles, penUpStats } from '../tiles/paintStats';
import { readBackdropTiles } from './canvas/tileBackdrop';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { getPerfSnapshot, setPerfMonitorOpen, startPerfCollector, subscribePerf, type PerfSample as Sample } from './perfCollector';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FolderOpen, GripHorizontal, TriangleAlert, X } from 'lucide-react';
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
  const tiles = readBackdropTiles();
  const sample = samples[samples.length-1];
  // Totals count the whole session, including while the monitor was closed.
  const stalls=snapshot.stalls;
  const slowest=snapshot.slowest;
  const peak=snapshot.peakHot;
  const memoryPeak=snapshot.memoryPeak;
  const levels=(['fps','gap','cpu','gpu','ram'] as const).map(key=>level(key,sample));
  const overall=!sample?undefined:levels.includes('ruim')?'ruim':levels.includes('médio')?'médio':'bom';
  const overallLabel=!sample?'Coletando…':overall==='ruim'?'Travando':overall==='médio'?'Alerta':'OK';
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
    }}><span className="perf-title" title="Arraste para mover o monitor"><GripHorizontal size={14} aria-hidden="true"/>Monitor de desempenho</span>
      <span className="perf-status" data-level={overall} title="Estado geral a partir dos indicadores abaixo"><i aria-hidden="true"/>{overallLabel}</span>
      <button className="perf-close" aria-label="Fechar monitor" title="Fechar monitor" onClick={close}><X size={14}/></button></header>
    {details && <small className="perf-scene">{sample?.scene ?? 'Coletando dados…'}</small>}
    {(details?(['fps','gap','cpu','gpu','ram'] as const):(['fps','gap'] as const)).map((key)=>{
      const i = ['fps','gap','cpu','gpu','ram'].indexOf(key);
      const label = ['FPS da interface','Maior intervalo','CPU do app','GPU do app','RAM do editor'][i];
      const unit = ['',' ms','%','%',' MiB'][i];
      const help = [
        'Quadros por segundo da interface. 55 ou mais: bom · 30 a 54: médio · abaixo de 30: ruim',
        'Maior espera entre quadros no último segundo. Até 20 ms: bom · 21 a 50 ms: médio · acima de 50 ms: ruim',
        'Uso do processador pelo app. Abaixo de 70%: bom · 70 a 89%: médio · 90% ou mais: ruim',
        'Motor mais ocupado do processo gráfico no Windows. Abaixo de 70%: bom · 70 a 89%: médio · 90% ou mais: ruim',
        'Memória do editor em relação à RAM total. Abaixo de 20%: bom · 20 a 39%: médio · 40% ou mais: ruim'
      ][i];
      const max = key==='gpu'||key==='cpu'?100:Math.max(1,...samples.map(s=>s[key]??0));
      const value = sample?.[key];
      const state = level(key,sample);
      return <div className="perf-row" data-metric={key} key={key} title={help}>
        <span className="perf-label"><i data-level={state} aria-hidden="true"/>{label}</span>
        <svg width="118" height="28" viewBox="0 0 118 28" aria-hidden="true">
          {samples.map((s,j)=>{
            const prev = samples[j-1]?.[key], v = s[key];
            if (prev==null || v==null) return null;
            const x = 118-2*(samples.length-1-j);
            return <line data-level={level(key,s)} key={j} x1={x-2} x2={x} y1={26-24*prev/max} y2={26-24*v/max}/>;
          })}
          {value!=null && <circle className="perf-now" data-level={state} cx="116" cy={26-24*value/max} r="2.2"/>}
        </svg>
        <output data-level={state} aria-label={label+': '+(value==null?'sem leitura':Math.round(value)+unit)+(state?', '+state:'')}>{value==null?'—':Math.round(value)+unit}</output>
      </div>;
    })}
    {details && sample && <section className="perf-summary" aria-labelledby="perf-summary-title">
      <h2 id="perf-summary-title">Diagnóstico recente</h2>
      <small role="status">{sample.accelerated==null?'Aceleração sem leitura':sample.accelerated?'Canvas acelerado':'Canvas por software'} · {samples.length} recentes · {snapshot.totalSamples} coletadas desde a abertura</small>
      <small title="Intervalos de pelo menos 50 ms entre quadros da interface. A janela oculta não entra na medição.">
        Pausas ≥ 50 ms <b data-level={stalls?'médio':'bom'}>{stalls}</b> · Maior intervalo <b data-level={slowest>=50?'ruim':slowest>20?'médio':'bom'}>{slowest} ms</b>
      </small>
      <small title="Maior tempo de uma chamada de desenho na CPU. A espera pela GPU fica fora da medição.">
        {peak ? <>Etapa mais lenta <b>{peak.step} · {peak.peak.toFixed(1).replace('.',',')} ms</b></> : 'Desenhe para medir as etapas da cena'}
      </small>
      <small data-tiles title="Tiles de 64 px no último quadro da pincelada. O total do traço conta cada tile uma vez. O cache abaixo é da composição de fundo. Memória estimada dos pixels em cache, sem incluir a imagem final.">
        <StrokeCounters />
        Tiles em cache <b>{tiles?.cached ?? 0}</b>
        {tiles ? <> · {(tiles.bytes/1048576).toFixed(2).replace('.',',')} MiB · {tiles.size} px<br/>
          Última atualização <b>{tiles.updated} de {tiles.total}</b> tiles · {tiles.strokes} desenhos de traço</>
          : ' · Fundo sem cache por tiles'}
      </small>
      <small>Pico do editor <b>{memoryPeak?memoryPeak+' MiB':'—'}</b>
        {sample.available!=null && <> · RAM livre <b>{(sample.available/1024).toFixed(1).replace('.',',')} GiB</b></>}
      </small>
      {(sample.block>=50 || sample.gpu==null || (sample.gpu??0)>=95 || (sample.cpu??0)>=90) &&
        <small className="perf-alert" data-level="médio"><TriangleAlert size={13} aria-hidden="true"/>{sample.block>=50?'Interface ocupada por '+sample.block+' ms':
          (sample.cpu??0)>=90?'CPU com carga alta':sample.gpu==null?'GPU sem leitura disponível':'GPU com carga alta'}</small>}
    </section>}
    <button className="open-logs" aria-expanded={details} onClick={()=>setDetails(v=>!v)}
      title={details?'Esconder CPU, GPU, RAM, tiles e diagnóstico':'Mostrar CPU, GPU, RAM, tiles e diagnóstico'}>{details?'Menos detalhes':'Detalhes'}</button>
    {details && <button className="open-logs" onClick={async()=>{
      try { setLogError(!await window.harmonyAPI?.openLogs?.()); }
      catch { setLogError(true); }
    }} title="Abrir a pasta de registros do CelSketch"><FolderOpen size={14} aria-hidden="true"/>Abrir logs</button>}
    {logError && <small className="perf-error" data-level="ruim" role="alert"><TriangleAlert size={13} aria-hidden="true"/>Não foi possível abrir os registros. Tente de novo.</small>}
  </aside>;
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
    Tiles em uso: <b data-live-tiles>{valid ? stats.count : 0}</b>
    {valid && (stats.partial ? ' de '+stats.total : ' · quadro inteiro')}<br/>
    Tiles únicos no traço: <b data-unique-tiles>{valid ? stats.unique : 0}</b><br/>
    Quadros do traço: <b data-stroke-frames>{valid ? stats.frames : 0}</b>
    {valid && <> · Inteiros: <b>{stats.full}</b></>}<br/>
    Pen-up local: <b data-penup-local>{penUpStats.local}</b>
    {' · quadro inteiro: '}<b data-penup-fallback>{penUpStats.fallback}</b><br/>
    Adoção do buffer: <b data-adoption-taken>{penUpStats.adopted}</b>
    {' · replay: '}<b data-adoption-replay>{penUpStats.replay}</b>
    {penUpStats.lastReason && <> · último motivo: <b data-penup-reason>{penUpStats.lastReason}</b></>}<br/>
  </>;
}

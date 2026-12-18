import { EditorBenchmark } from './EditorBenchmark';
import { observeStage } from '../utils/stageMeter';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import './PerformanceMonitor.css';

type Sample = { hot?:ReturnType<ReturnType<typeof observeStage>["take"]>[number]; block:number; fps:number; gap:number; cpu:number|null; gpu:number|null; ram:number|null; accelerated?:boolean };

export function PerformanceMonitor() {
  const [open,setOpen] = useState(false);
  useEffect(() => {
    const toggle = () => setOpen(v => !v);
    window.addEventListener('celsketch:monitor', toggle);
    return () => window.removeEventListener('celsketch:monitor', toggle);
  }, []);
  return open ? <Monitor close={() => setOpen(false)} /> : null;
}

function Monitor({ close }: { close:()=>void }) {
  const [samples,setSamples] = useState<Sample[]>([]);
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
  useEffect(() => {
    const meter = observeStage();
    let request = 0, stopped = false, pending = false;
    let start = performance.now(), last = start, frames = 0, gap = 0;
    let block = 0;
    const observer = new PerformanceObserver(list => {
      for (const task of list.getEntries()) if (!document.hidden) block = Math.max(block, task.duration);
    });
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) observer.observe({entryTypes:['longtask']});
    function tick(now:number) {
      request = requestAnimationFrame(tick);
      if (document.hidden) return;
      frames++;
      gap = Math.max(gap, now-last);
      last = now;
      if (now-start < 1000 || pending) return;
      const fps = Math.round(frames*1000/(now-start)), worst = Math.round(gap);
      const longest = Math.round(block);
      block = frames = gap = 0;
      start = now;
      const hot = meter.take()[0];
      pending = true;
      Promise.resolve(window.harmonyAPI?.monitorSample?.()).catch(()=>undefined).then(data => {
        pending = false;
        if (!stopped) setSamples(prev => [...prev.slice(-59), {
          hot, fps, block:longest, gap:worst, cpu:data?.cpu ?? null, gpu:data?.gpu ?? null,
          ram:data?.ram ?? null, accelerated:data?.accelerated
        }]);
      });
    }
    function reset() { meter.take(); block = 0; last = start = performance.now(); frames = gap = 0; }
    document.addEventListener('visibilitychange', reset);
    request = requestAnimationFrame(tick);
    return () => {
      meter.stop();
      observer.disconnect();
      stopped = true;
      document.removeEventListener('visibilitychange', reset);
      cancelAnimationFrame(request);
    };
  }, []);
  const sample = samples[samples.length-1];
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
    }}>Desempenho e benchmark<button aria-label="Fechar monitor" onClick={close}><X size={14}/></button></header>
    {(['fps','gap','cpu','gpu','ram'] as const).map((key,i)=>{
      const label = ['FPS da interface','Maior intervalo','CPU do app','GPU do app','RAM do editor'][i];
      const unit = ['',' ms','%','%',' MiB'][i];
      const max = key==='gpu'||key==='cpu'?100:Math.max(1,...samples.map(s=>s[key]??0));
      const value = sample?.[key];
      return <div key={key} title={key==='gpu'?'Motor mais ocupado do processo gráfico no Windows':label}>
        {label}
        <svg width="118" height="28" viewBox="0 0 118 28" aria-hidden="true">
          {samples.map((s,j)=>{
            const prev = samples[j-1]?.[key], v = s[key];
            if (prev==null || v==null) return null;
            const x = 118-2*(samples.length-1-j);
            return <line key={j} x1={x-2} x2={x} y1={26-24*prev/max} y2={26-24*v/max}/>;
          })}
        </svg>
        <output>{value==null?'—':Math.round(value)+unit}</output>
      </div>;
    })}
    <small>{sample?.accelerated==null?'Coletando dados…':sample.accelerated?'Canvas acelerado':'Canvas por software'} · 60 amostras</small>
    {sample && <small role="status">{sample.block >= 50 ? 'Interface ocupada · '+sample.block+' ms' :
      (sample.gpu ?? 0) >= 95 ? 'GPU com carga alta' : (sample.cpu ?? 0) >= 90 ? 'CPU com carga alta' :
      sample.gap >= 50 ? 'Intervalo longo entre quadros' : 'Sem pico nesta amostra'}</small>}
    {sample?.gpu==null && <small>GPU sem leitura disponível</small>}
    <small title="Tempo de execução no editor, sem a espera da GPU. Etapas internas são medidas separadamente.">
      {sample?.hot ? 'Maior custo · '+sample.hot.step+' · '+sample.hot.total.toFixed(1)+' ms em '+sample.hot.count+' chamadas · pico '+sample.hot.peak.toFixed(1)+' ms' : 'Desenhe para medir as etapas da cena'}
    </small>
    <EditorBenchmark/>
  </aside>;
}

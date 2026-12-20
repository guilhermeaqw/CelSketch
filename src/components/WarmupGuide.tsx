import { ArrowLeft, ArrowRight, Check, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { exercises, guideId, sheetLayer } from '../store/warmupSheets';
import './WarmupGuide.css';

export function WarmupGuide() {
  const scene = useHarmonyStore(s=>s.activeSceneId);
  return <SheetGuide key={scene}/>;
}

function SheetGuide() {
  const frame = useHarmonyStore(s=>s.currentFrame);
  const layers = useHarmonyStore(s=>s.layers);
  const go = useHarmonyStore(s=>s.setCurrentFrame);
  const [notice,setNotice] = useState<{frame:number;final:boolean}>();
  const guide = layers.find(l=>l.id===guideId);
  const finished = new Set(guide?.completedSheets?.filter(n=>n>=1 && n<=exercises.length));
  const done = finished.has(frame);
  const canFinish = !!guide && !!sheetLayer(layers,frame)?.frames[frame]?.some(s=>s.tool!=='eraser' && s.tool!=='erase_poly');
  const name = exercises[frame-1] ?? 'Folha adicional';

  useEffect(()=>{
    if (!notice) return;
    if (notice.frame!==frame) { setNotice(undefined); return; }
    const timer=window.setTimeout(()=>setNotice(undefined),2100);
    return ()=>window.clearTimeout(timer);
  },[frame,notice]);

  function toggleDone() {
    if (!guide || (!done && !canFinish)) return;
    if (done) finished.delete(frame);
    else finished.add(frame);
    const completedSheets = Array.from(finished);
    useHarmonyStore.setState(s=>({
      layers:s.layers.map(l=>l===guide?{...l,completedSheets}:l),
      isDirty:true
    }));
    setNotice(done ? undefined : {frame,final:finished.size===exercises.length});
  }

  return <nav className="warmup-guide" aria-label="Guia de aquecimento">
    <button type="button" title="Exercício anterior (←)" aria-label="Exercício anterior" disabled={frame<=1}
      onClick={()=>go(frame-1)}><ArrowLeft size={15}/></button>
    <strong aria-live="polite">{name} <span>{frame}/{exercises.length}</span></strong>
    <button type="button" title="Próximo exercício (→)" aria-label="Próximo exercício" disabled={frame>=exercises.length}
      onClick={()=>go(frame+1)}><ArrowRight size={15}/></button>
    <div className="sheet-progress" aria-label={finished.size+' de '+exercises.length+' folhas concluídas'}>
      {exercises.map((label,i)=><button type="button" key={label} aria-current={frame===i+1?'step':undefined}
        aria-label={label+(finished.has(i+1)?', concluída':'')} title={label}
        data-done={finished.has(i+1)} onClick={()=>go(i+1)}>
        {finished.has(i+1)?<Check size={13}/>:i+1}
      </button>)}
    </div>
    <button className="sheet-finish" type="button" onClick={toggleDone} aria-pressed={done}
      title={done?'Reabrir folha':canFinish?'Marcar como concluída':'Faça um traço nesta folha para concluir'}
      disabled={!done && !canFinish}>
      <Check size={14}/>{done?'Concluída':'Concluir folha'}
    </button>
    {notice && notice.frame===frame && <div className="sheet-celebration" role="status">
      <Sparkles size={18}/>
      {notice.final?'Aquecimento completo!':name+' · Folha concluída!'}
    </div>}
  </nav>;
}

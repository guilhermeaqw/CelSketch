import { useEffect, useState } from 'react';
import { Clock3, X } from 'lucide-react';
import { projectTimeMs } from '../store/useActivityClock';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './ProjectTime.css';

const key = 'celsketch.showProjectTime';

export function useProjectTimeVisibility() {
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem(key) !== 'off'; }
    catch { return true; }
  });
  return [visible, (value:boolean) => {
    setVisible(value);
    try { localStorage.setItem(key, value ? 'on' : 'off'); }
    catch { /* A preferência continua válida durante esta sessão. */ }
  }] as const;
}

function time() {
  const seconds = Math.floor(projectTimeMs()/1000);
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
    .map(value => String(value).padStart(2,'0')).join(':');
}

export function ProjectTime({hide}:{hide:()=>void}) {
  const scene = useHarmonyStore(s=>s.activeSceneId);
  const [label,setLabel] = useState(time);
  useEffect(()=>{
    const refresh = () => setLabel(time());
    const first = requestAnimationFrame(refresh);
    const timer = window.setInterval(refresh,1000);
    return () => { cancelAnimationFrame(first); clearInterval(timer); };
  }, [scene]);
  if (!scene) return null;
  return <button type="button" className="project-time no-drag" onClick={hide}
    aria-label={'Tempo ativo do projeto: ' + label + '. Ocultar contador'}
    title="Tempo ativo do projeto · Clique para ocultar. Reative em Layout → Janela.">
    <Clock3 size={12} aria-hidden="true"/><X size={12} aria-hidden="true"/>{label}
  </button>;
}

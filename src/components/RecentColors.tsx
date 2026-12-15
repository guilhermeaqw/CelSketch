import './RecentColors.css';
import { Plus } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

export function RecentColors(){
  const colors=useHarmonyStore(s=>s.recentColors);
  const active=useHarmonyStore(s=>s.activeColor);
  const {setActiveColor,pushRecentColor}=useHarmonyStore.getState();
  return <div className="recent-colors" role="group" aria-label="Cores recentes">
    {colors.map(hex=><button type="button" key={hex}
      title={hex.toUpperCase()} aria-label={'Selecionar cor '+hex.toUpperCase()}
      aria-pressed={hex.toLowerCase()===active.toLowerCase()}
      onClick={()=>setActiveColor(hex)}>
      <span style={{backgroundColor:hex}}/>
    </button>)}
    <button type="button" className="recent-colors-add" title="Adicionar cor atual às recentes" onClick={()=>pushRecentColor(active)}><Plus size={14} aria-hidden="true"/></button>
  </div>;
}

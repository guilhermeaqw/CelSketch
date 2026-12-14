import { Plus } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

export function RecentColors(){
  const colors=useHarmonyStore(s=>s.recentColors);
  const active=useHarmonyStore(s=>s.activeColor);
  const {setActiveColor,pushRecentColor}=useHarmonyStore.getState();
  return <div className="recent-grid">
    {colors.map(hex=><button key={hex} className="recent-swatch"
      title={hex.toUpperCase()} aria-label={'Selecionar cor '+hex.toUpperCase()}
      aria-pressed={hex.toLowerCase()===active.toLowerCase()}
      style={{background:hex}} onClick={()=>setActiveColor(hex)}/>)}
    <button title="Adicionar cor atual às recentes" onClick={()=>pushRecentColor(active)}><Plus size={14}/></button>
  </div>;
}

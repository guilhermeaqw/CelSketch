import type { CSSProperties } from 'react';
import { Eye, EyeOff, Plus, Paintbrush } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useStudio } from '../store/illustration';
import { brushLabel } from './rightpanel/BrushGalleryTab';

export function BrushPicker() {
  const favorites = useStudio(s => s.favorites);
  const preset = useHarmonyStore(s => s.activeBrushPreset);
  const { selectBrushPreset, setRightTab } = useHarmonyStore.getState();
  return <div className="illustration-brushes">
    <button className="icon-btn" title="Abrir galeria de pincéis" onClick={() => setRightTab('brushes')}><Paintbrush size={14}/>{brushLabel(preset)}</button>
    {favorites.length > 0 && <select className="harmony-input" aria-label="Pincéis favoritos" value={favorites.includes(preset) ? preset : ''} onChange={e => {
      const id = favorites.find(item => item === e.target.value);
      if (id) selectBrushPreset(id);
    }}><option value="" disabled>Favoritos</option>{favorites.map(id => <option key={id} value={id}>{brushLabel(id)}</option>)}</select>}
  </div>;
}
export function IllustrationShelf() {
  const layers = useHarmonyStore(s => s.layers);
  const active = useHarmonyStore(s => s.activeLayerId);
  const { addLayer, setActiveLayer, toggleLayerVisibility } = useHarmonyStore.getState();
  const activeIndex = layers.findIndex(layer => layer.id === active);
  return <section className="illustration-shelf">
    <BrushPicker/>
    <header>Camadas<button className="icon-btn" title="Nova camada" onClick={() => addLayer()}><Plus size={14}/></button></header>
    <div className="illustration-layers"><div className="layer-stack" style={{'--active-index':activeIndex} as CSSProperties}>
      {activeIndex >= 0 && <i className="layer-highlight" aria-hidden="true"/>}
      {layers.map(layer => <div className="layer-entry" key={layer.id} data-visible={layer.visible} data-active={layer.id === active}>
      <button className="icon-btn" title={'Visibilidade · ' + layer.name} aria-pressed={layer.visible} onClick={() => toggleLayerVisibility(layer.id)}>{layer.visible ? <Eye size={14}/> : <EyeOff size={14}/>}</button>
      <button aria-pressed={layer.id === active} style={{paddingLeft: layer.parentId ? 16 : 4}} onClick={() => setActiveLayer(layer.id)}>{layer.name}</button>
    </div>)}</div></div>
  </section>;
}

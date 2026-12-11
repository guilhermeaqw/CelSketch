import { useRef, useState, type CSSProperties } from 'react';
import { Eye, EyeOff, Plus, Paintbrush, Folder, FolderOpen, Layers, Camera, Lock, Unlock, Copy, Trash2, CornerDownRight } from 'lucide-react';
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
const blendModes = {
  'source-over':'Normal', multiply:'Multiplicar', screen:'Trama', overlay:'Sobrepor',
  darken:'Escurecer', lighten:'Clarear', 'color-dodge':'Subexposição de cor',
  'color-burn':'Superexposição de cor', 'hard-light':'Luz intensa', 'soft-light':'Luz suave', difference:'Diferença'
};

export function IllustrationShelf() {
  const layers = useHarmonyStore(s => s.layers);
  const activeId = useHarmonyStore(s => s.activeLayerId);
  const active = layers.find(layer => layer.id === activeId);
  const actions = useHarmonyStore.getState();
  const drag = useRef<string | null>(null);
  const [editing,setEditing] = useState<string | null>(null);
  const [dropTarget,setDropTarget] = useState<string | null>(null);
  function endDrag() {
    drag.current = null;
    setDropTarget(null);
  }
  function canDrop(id:string) {
    const moving = drag.current && layers.find(layer=>layer.id===drag.current);
    return !!moving && moving.id!==id && !(moving.type==='folder' && layers.find(layer=>layer.id===id)?.parentId===moving.id);
  }
  const optionsButton = useRef<HTMLButtonElement>(null);
  const [more,setMore] = useState(false);
  const folders = layers.filter(layer => layer.type === 'folder');
  const collapsed = new Set(folders.filter(folder=>folder.collapsed).map(folder=>folder.id));
  const rows = layers.filter(layer => !layer.parentId || !collapsed.has(layer.parentId));
  const activeIndex = rows.findIndex(layer => layer.id === activeId);
  const drawing = active?.type === 'drawing';
  function rename(id:string,name:string) {
    if (name.trim()) actions.renameLayer(id,name.trim());
    setEditing(null);
  }
  return <section className="illustration-shelf">
    <header><strong>Camadas</strong><div className="layer-actions">
      <button className="icon-btn" title="Nova camada" onClick={()=>actions.addLayer()}><Plus size={15}/></button>
      <button className="icon-btn" title="Nova pasta" onClick={()=>actions.addFolderLayer()}><Folder size={14}/></button>
      <button className="icon-btn" ref={optionsButton} title={more?"Recolher opções":"Opções da camada"} aria-label="Opções da camada" aria-controls="layer-options" aria-expanded={more} onClick={()=>setMore(!more)}><svg className="options-glyph" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 8h.1 M8 8h.1 M13 8h.1"/><path d="m4 4 8 8m0-8-8 8"/>
      </svg></button>
    </div></header>
    {active && <div className="layer-properties">
      <select aria-label="Modo de mesclagem" disabled={!drawing} value={active.blendMode || 'source-over'} onChange={e=>actions.setLayerBlendMode(activeId,e.target.value as GlobalCompositeOperation)}>
        {Object.entries(blendModes).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
      <label title="Opacidade da camada"><input aria-label="Opacidade da camada" type="range" min={0} max={100} disabled={active.type==='camera'} value={Math.round(active.opacity*100)} onChange={e=>actions.setLayerOpacity(activeId,+e.target.value/100)}/><output>{Math.round(active.opacity*100)}%</output></label>
    </div>}
    {active && <div className="layer-disclosure" id="layer-options" data-open={more}
      ref={node=>{if(node)node.inert=!more;}} onKeyDown={e=>{
        if(e.key==='Escape'){e.stopPropagation();setMore(false);optionsButton.current?.focus();}
      }}><div className="layer-disclosure-clip"><div className="layer-options">
      <button onClick={()=>actions.duplicateLayer(activeId)} disabled={!drawing}><Copy size={13}/>Duplicar</button>
      <button disabled={drawing && layers.filter(l=>l.type==='drawing').length===1} onClick={()=>actions.deleteLayer(activeId)}><Trash2 size={13}/>Excluir</button>
      {drawing && <>
        <label><input type="checkbox" checked={!!active.alphaLock} onChange={()=>actions.toggleLayerAlphaLock(activeId)}/>Travar alfa</label>
        <label><input type="checkbox" checked={!!active.clippingMask} onChange={()=>actions.toggleLayerClippingMask(activeId)}/>Recorte</label>
        {folders.length>0 && <select aria-label="Pasta da camada" value={active.parentId||''} onChange={e=>actions.setLayerParent(activeId,e.target.value||null)}>
          <option value="">Sem pasta</option>{folders.map(f=><option value={f.id} key={f.id}>{f.name}</option>)}
        </select>}
      </>}
    </div></div></div>}
    <div className="illustration-layers"><div className="layer-stack" onDragLeave={e=>{
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDropTarget(null);
    }} style={{'--active-index':activeIndex} as CSSProperties}>
      {activeIndex >= 0 && <i className="layer-highlight" aria-hidden="true"/>}
      {rows.map(layer => <div className="layer-entry" key={layer.id} data-visible={layer.visible} data-active={layer.id===activeId}
        data-drop-edge={dropTarget===layer.id && drag.current ? (layers.findIndex(l=>l.id===drag.current)<layers.indexOf(layer)?'after':'before') : undefined}
        draggable={editing!==layer.id} onDragStart={e=>{drag.current=layer.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',layer.name);}}
        onDragEnd={endDrag} onDragOver={e=>{
          if (!canDrop(layer.id)) { setDropTarget(null); return; }
          e.preventDefault(); e.dataTransfer.dropEffect='move'; setDropTarget(layer.id);
        }}
        onDrop={e=>{if(!canDrop(layer.id))return;e.preventDefault();actions.reorderLayer(layers.findIndex(l=>l.id===drag.current),layers.indexOf(layer));endDrag();}}>
        <button className="icon-btn" title={(layer.visible?'Ocultar · ':'Mostrar · ')+layer.name} aria-pressed={layer.visible} onClick={()=>actions.toggleLayerVisibility(layer.id)}>{layer.visible?<Eye size={14}/>:<EyeOff size={14}/>}</button>
        <button className="icon-btn layer-lock" title={(layer.locked?'Desbloquear · ':'Bloquear · ')+layer.name} aria-pressed={layer.locked} onClick={()=>actions.toggleLayerLock(layer.id)}>{layer.locked?<Lock size={12}/>:<Unlock size={12}/>}</button>
        {layer.type==='folder'?<button className="icon-btn" title={layer.collapsed?'Expandir pasta':'Recolher pasta'} aria-expanded={!layer.collapsed} onClick={()=>actions.toggleFolderCollapse(layer.id)}>{layer.collapsed?<Folder size={14}/>:<FolderOpen size={14}/>}</button>
          : layer.type==='camera'?<Camera size={14}/>:layer.parentId||layer.clippingMask?<CornerDownRight size={14}/>:<Layers size={14}/>}
        {editing===layer.id?<input className="layer-name-input" aria-label="Nome da camada" autoFocus defaultValue={layer.name} onFocus={e=>e.target.select()}
          onBlur={e=>rename(layer.id,e.target.value)} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.currentTarget.value=layer.name;setEditing(null);}if(e.key==='Enter')e.currentTarget.blur();}}/>:
          <button className="layer-name" title={layer.name+' · Duplo clique para renomear'} aria-pressed={layer.id===activeId} onClick={()=>actions.setActiveLayer(layer.id)} onDoubleClick={()=>setEditing(layer.id)}>{layer.name}</button>}
      </div>)}
    </div></div>
    <BrushPicker/>
  </section>;
}

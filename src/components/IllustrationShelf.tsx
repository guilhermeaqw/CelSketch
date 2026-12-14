import { LayerMenu, sizeKey } from './LayerMenu';
import { editLayers } from '../store/editLayers';
import './LayerPanel.css';
import { LayerThumbnail } from './LayerThumbnail';
import { useRef, useState, type CSSProperties } from 'react';
import { Eye, EyeOff, Plus, Paintbrush, Folder, FolderOpen, Layers, Camera, Lock, Unlock, Blend, Shield, CornerDownRight } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useStudio } from '../store/illustration';
import { brushLabel } from './rightpanel/BrushGalleryTab';

export function BrushPicker() {
  const favorites = useStudio(s => s.favorites);
  const preset = useHarmonyStore(s => s.activeBrushPreset);
  const { selectBrushPreset, setRightTab } = useHarmonyStore.getState();
  return <div className="illustration-brushes" role="group" aria-label="Pincéis">
    <button className="icon-btn" title="Abrir galeria de pincéis" onClick={() => setRightTab('brushes')}><Paintbrush size={14}/><span>{brushLabel(preset)}</span></button>
    {favorites.length > 0 && <select className="harmony-input" aria-label="Pincéis favoritos" value={favorites.includes(preset) ? preset : ''} onChange={e => {
      const id = favorites.find(item => item === e.target.value);
      if (id) selectBrushPreset(id);
    }}><option value="" disabled>Favoritos</option>{favorites.map(id => <option key={id} value={id}>{brushLabel(id)}</option>)}</select>}
  </div>;
}
const blendModes = {
  'source-over':'Normal', multiply:'Multiplicar', screen:'Trama', overlay:'Sobrepor',
  darken:'Escurecer', lighten:'Clarear', 'color-dodge':'Subexposição de cor',
  'color-burn':'Superexposição de cor', 'hard-light':'Luz intensa', 'soft-light':'Luz suave', difference:'Diferença', exclusion:'Exclusão', hue:'Matiz', saturation:'Saturação', color:'Cor', luminosity:'Luminosidade'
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
  const selectedIds = useHarmonyStore(s=>s.selectedLayerIds);
  const selected = layers.filter(l=>selectedIds.includes(l.id) || l.id===activeId);
  const [size,setSize] = useState(()=>Number(localStorage.getItem(sizeKey)??1));
  const select = (id:string,e:React.MouseEvent)=>actions.toggleSelectLayer(id,e.ctrlKey||e.metaKey,e.shiftKey);
  const folders = layers.filter(layer => layer.type === 'folder');
  const collapsed = new Set(folders.filter(folder=>folder.collapsed).map(folder=>folder.id));
  const rows = layers.filter(layer => !layer.parentId || !collapsed.has(layer.parentId));
  const activeIndex = rows.findIndex(layer => layer.id === activeId);
  const drawing = selected.every(l=>l.type==='drawing');
  function rename(id:string,name:string) {
    if (name.trim()) actions.renameLayer(id,name.trim());
    setEditing(null);
  }
  return <section className="illustration-shelf" data-size={size} aria-label="Camadas">
    <header><strong>Camadas{selected.length>1 && <small>{selected.length}</small>}</strong><div className="layer-actions" role="group" aria-label="Ações de camada">
      <div className="layer-create">
        <button className="icon-btn" title="Nova camada" onClick={()=>actions.addLayer()}><Plus size={15}/></button>
        <button className="icon-btn" title="Nova pasta" onClick={()=>actions.addFolderLayer()}><Folder size={14}/></button>
      </div>
      {active && <LayerMenu active={active} selected={selected} size={size} resize={n=>{setSize(n);localStorage.setItem(sizeKey,String(n));}}/>}
    </div></header>
    {active && <div className="layer-properties" role="group" aria-label={`Propriedades de ${active.name}`}>
      <select aria-label="Modo de mesclagem" disabled={!drawing} value={selected.every(l=>(l.blendMode||'source-over')===(active.blendMode||'source-over')) ? active.blendMode || 'source-over' : 'mixed'} onChange={e=>editLayers(selected.map(l=>l.id),{blendMode:e.target.value as GlobalCompositeOperation})}>
        {selected.length>1 && <option value="mixed" disabled>Vários</option>}
        {Object.entries(blendModes).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
      <label title="Opacidade da camada"><input aria-label="Opacidade da camada" type="range" min={0} max={100} disabled={selected.some(l=>l.type==='camera')} value={Math.round(active.opacity*100)} onChange={e=>actions.setSelectedLayersOpacity(+e.target.value/100)}/><output>{selected.every(l=>l.opacity===active.opacity)?Math.round(active.opacity*100)+'%':'—'}</output></label>
    </div>}
    <div className="illustration-layers"><div className="layer-stack" onDragLeave={e=>{
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDropTarget(null);
    }} style={{'--active-index':activeIndex} as CSSProperties}>
      {activeIndex >= 0 && <i className="layer-highlight" aria-hidden="true"/>}
      {rows.map(layer => <div className="layer-entry" key={layer.id} data-selected={selectedIds.includes(layer.id)} data-folder={layer.type==='folder'} data-visible={layer.visible} data-active={layer.id===activeId}
        data-drop-edge={dropTarget===layer.id && drag.current ? (layers.findIndex(l=>l.id===drag.current)<layers.indexOf(layer)?'after':'before') : undefined}
        draggable={editing!==layer.id} onDragStart={e=>{drag.current=layer.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',layer.name);}}
        onDragEnd={endDrag} onDragOver={e=>{
          if (!canDrop(layer.id)) { setDropTarget(null); return; }
          e.preventDefault(); e.dataTransfer.dropEffect='move'; setDropTarget(layer.id);
        }}
        onDrop={e=>{if(!canDrop(layer.id))return;e.preventDefault();const moving=layers.find(l=>l.id===drag.current);
          if(layer.type==='folder' && moving?.type==='drawing') {
            const group=selectedIds.includes(moving.id)&&drawing?selectedIds:[moving.id];
            editLayers(group,{folderId:layer.id});
          } else actions.reorderLayer(layers.findIndex(l=>l.id===drag.current),layers.indexOf(layer));endDrag();}}>
        <button className="icon-btn" title={(layer.visible?'Ocultar · ':'Mostrar · ')+layer.name} aria-pressed={layer.visible} onClick={()=>actions.toggleLayerVisibility(layer.id)}>{layer.visible?<Eye size={14}/>:<EyeOff size={14}/>}</button>
        <button className="icon-btn layer-lock" title={(layer.locked?'Desbloquear · ':'Bloquear · ')+layer.name} aria-pressed={layer.locked} onClick={()=>actions.toggleLayerLock(layer.id)}>{layer.locked?<Lock size={12}/>:<Unlock size={12}/>}</button>
        {layer.type==='folder'?<button className="icon-btn" title={layer.collapsed?'Expandir pasta':'Recolher pasta'} aria-expanded={!layer.collapsed} onClick={()=>actions.toggleFolderCollapse(layer.id)}>{layer.collapsed?<Folder size={14}/>:<FolderOpen size={14}/>}</button>
          : layer.type==='camera'?<Camera size={14}/>:layer.type==='drawing'?<>
            {(layer.parentId||layer.clippingMask)&&<CornerDownRight size={12}/>}
            <button className="layer-preview" aria-label={'Selecionar '+layer.name} onClick={e=>select(layer.id,e)}><LayerThumbnail layer={layer}/></button>
          </>:<Layers size={14}/>}
        {layer.maskLayerId && layers.some(l=>l.id===layer.maskLayerId) && <span title={'Máscara · '+layers.find(l=>l.id===layer.maskLayerId)?.name}><Blend size={12}/></span>}
        {layer.alphaLock && <span title="Alfa travado"><Shield size={12}/></span>}
        {editing===layer.id?<input className="layer-name-input" aria-label="Nome da camada" autoFocus defaultValue={layer.name} onFocus={e=>e.target.select()}
          onBlur={e=>rename(layer.id,e.target.value)} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.currentTarget.value=layer.name;setEditing(null);}if(e.key==='Enter')e.currentTarget.blur();}}/>:
          <button className="layer-name" title={layer.name+' · Duplo clique para renomear'} aria-pressed={selectedIds.includes(layer.id)} onClick={e=>select(layer.id,e)} onDoubleClick={()=>setEditing(layer.id)}>{layer.name}</button>}
      </div>)}
    </div></div>
    <BrushPicker/>
  </section>;
}

import { OpacityValue } from './OpacityValue';
import { getInterpolatedLayerTransform } from '../utils/layerResolver';
import { PostOpacity, useOpacityDrag } from './PostOpacity';
import { useLayerReveal } from './layerReveal';
import { useLayerRow } from './useLayerRow';
import { layerClips } from './layerClips';
import { layerTree } from '../store/layerMove';
import { LayerAdjustments } from './LayerAdjustments';
import { useLayerDrag } from './useLayerDrag';
import { selectPixels, useLayerSelectionReady } from './useLayerSelection';
import { SelectionResizeDialog } from './SelectionResizeDialog';
import { LayerMenu, sizeKey } from './LayerMenu';
import { editLayers } from '../store/editLayers';
import './PanelContents.css';
import './LayerPanel.css';
import { LayerThumbnail, usePanelLayers } from './LayerThumbnail';
import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { addPaintMask } from '../store/paintMask';
import { CircleDot, SquareDashed, Eye, EyeOff, Plus, Contrast, Folder, FolderOpen, Layers, Camera, Lock, Unlock, Blend, Shield, Trash2, CornerDownRight } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

const blendModes = {
  'source-over':'Normal', multiply:'Multiplicar', screen:'Trama', overlay:'Sobrepor',
  darken:'Escurecer', lighten:'Clarear', 'color-dodge':'Subexposição de cor',
  'color-burn':'Superexposição de cor', 'hard-light':'Luz intensa', 'soft-light':'Luz suave', difference:'Diferença', exclusion:'Exclusão', hue:'Matiz', saturation:'Saturação', color:'Cor', luminosity:'Luminosidade'
};

export const IllustrationShelf = memo(function IllustrationShelf() {
  const opacityDrag = useOpacityDrag();
  const listRef = useRef<HTMLDivElement>(null);
  useLayerReveal(listRef);
  const layers = usePanelLayers('layers');
  const activeId = useHarmonyStore(s => s.activeLayerId);
  const active = layers.find(layer => layer.id === activeId);
  const actions = useHarmonyStore.getState();
  const beginMove = useLayerDrag();
  const ready = useLayerSelectionReady();
  const canSelect = useHarmonyStore(s => !s.isPlaying && !s.cropMode) && ready;
  const hasSelection = useHarmonyStore(s => !!s.activeSelectionPolys?.length);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [resizing, setResizing] = useState<boolean | null>(null);
  const [editing,setEditing] = useState<string | null>(null);
  const selectedIds = useHarmonyStore(s=>s.selectedLayerIds);
  const clips = useMemo(() => layerClips(layers), [layers]);
  const names = useMemo(()=>new Map(layers.map(l=>[l.id,l])),[layers]);
  const selectedSet = useMemo(()=>new Set(selectedIds),[selectedIds]);
  const selected = layers.filter(l=>selectedSet.has(l.id) || l.id===activeId);
  const animated = selected.some(l => l.keyframes);
  const frame = useHarmonyStore(s => animated ? s.currentFrame : 1);
  const opacity = active ? getInterpolatedLayerTransform(active, frame).opacity : 0;
  const [size,setSize] = useState(()=>Number(localStorage.getItem(sizeKey)??1));

  // Preserve mounted thumbnails across disclosure in bounded lists. Large
  // projects still discard collapsed subtrees to avoid retaining hidden rows.
  const rows = useMemo(() => {
    const tree = layerTree(layers);
    return tree.length <= 72 ? tree : tree.filter(row => !row.hidden);
  }, [layers]);
  // Keep short lists flat. Chromium can skip entire offscreen blocks in long lists.
  const blocks = useMemo(() => rows.length <= 72 ? [rows] :
    Array.from({length: Math.ceil(rows.length / 24)}, (_, i) => rows.slice(24*i, 24*i+24)), [rows]);
  const activeIndex = rows.filter(row => !row.hidden).findIndex(row => row.layer.id === activeId);

  // Skip the trip across offscreen rows. Preserve the short slide for
  // neighboring selections and the flash on the destination itself.
  const highlight = useRef<HTMLElement>(null);
  const priorIndex = useRef(activeIndex);
  useLayoutEffect(() => {
    if (Math.abs(activeIndex - priorIndex.current) > 4) {
      for (const animation of highlight.current?.getAnimations() ?? []) {
        if (animation instanceof CSSTransition && animation.transitionProperty === 'transform') animation.finish();
      }
    }
    priorIndex.current = activeIndex;
  }, [activeIndex]);

  const outline=active?.effects?.outline;
  const drawing = selected.every(l=>l.type==='drawing');

  return <section className="illustration-shelf panel-layers" data-size={size} aria-label="Camadas">
    <header><strong>Camadas{selected.length>1 && <small>{selected.length}</small>}</strong><div className="layer-actions" role="group" aria-label="Ações de camada">
      {active && outline && selected.length===1 && !active.adjustment && !active.paintMask &&
        <button className="icon-btn" aria-label="Contorno externo" aria-pressed={outline.enabled}
          title={outline.enabled?'Ocultar contorno':'Mostrar contorno'} disabled={active.locked}
          onClick={()=>actions.setLayerEffects(active.id,{outline:{...outline,enabled:!outline.enabled}})}>
          <CircleDot size={15}/>
        </button>}
      <div className="layer-create">
        <button className="icon-btn" title="Nova camada" aria-label="Nova camada" onClick={()=>actions.addLayer()}><Plus size={15}/></button>
        <button className="icon-btn" title="Nova pasta" aria-label="Nova pasta" onClick={()=>actions.addFolderLayer()}><Folder size={14}/></button>
      </div>
      <button className="icon-btn" title={hasSelection?'Criar máscara a partir da seleção':'Criar máscara de camada'}
        aria-label="Criar máscara de camada" disabled={!active || !drawing || selected.length!==1 || active.locked || active.paintMask || !!(active.maskLayerId && names.has(active.maskLayerId))}
        onClick={addPaintMask}><svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M1 3H19V17H1Z M14 10a4 4 0 1 0-8 0a4 4 0 1 0 8 0"/></svg></button>
      <button className="icon-btn" title="Nova camada de ajuste" aria-label="Nova camada de ajuste"
        onClick={()=>{const id=actions.addAdjustmentLayer();if(id)setAdjustId(id);}}><Contrast size={15}/></button>
    </div></header>
    {active && <div className="layer-properties" role="group" aria-label={`Propriedades de ${active.name}`}>
      {!active.postProcess && <select aria-label="Modo de mesclagem" disabled={!drawing} value={selected.every(l=>(l.blendMode||'source-over')===(active.blendMode||'source-over')) ? active.blendMode || 'source-over' : 'mixed'} onChange={e=>editLayers(selected.map(l=>l.id),{blendMode:e.target.value as GlobalCompositeOperation})}>
        {selected.length>1 && <option value="mixed" disabled>Vários</option>}
        {Object.entries(blendModes).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>}
      {active.postProcess && selected.length <= 1 ? <PostOpacity layer={active}/> : <div className="layer-opacity" title="Opacidade da camada">
        <input aria-label="Opacidade da camada" type="range" style={{'--layer-level':Math.round(opacity*100)+'%'} as CSSProperties} min={0} max={100}
          disabled={selected.some(l=>l.type==='camera')} value={Math.round(opacity*100)}
          {...opacityDrag}/>
        <OpacityValue key={active.id+':'+frame} label="Opacidade da camada" value={opacity}
          mixed={selected.some(l=>getInterpolatedLayerTransform(l,frame).opacity!==opacity)}
          disabled={selected.some(l=>l.type==='camera')||selected.every(l=>l.locked)}
          commit={v=>actions.setSelectedLayersOpacity(v)}/>
      </div>}
    </div>}
    {canSelect && hasSelection && <div role="group" aria-label="Tamanho da seleção" style={{display:'flex',alignItems:'center',gap:6,fontSize:12}}>
      <span>Seleção</span>
      <button className="icon-btn" title="Contrair seleção…" aria-label="Contrair seleção…" aria-haspopup="dialog" onClick={()=>setResizing(false)}>Contrair…</button>
      <button className="icon-btn" title="Expandir seleção…" aria-label="Expandir seleção…" aria-haspopup="dialog" onClick={()=>setResizing(true)}>Expandir…</button>
    </div>}
    {resizing !== null && <SelectionResizeDialog expand={resizing} close={()=>setResizing(null)} />}
    <div ref={listRef} className="illustration-layers" data-layer-list><div className="layer-stack">
      {activeIndex >= 0 && <i ref={highlight} className="layer-highlight" style={{'--active-index':activeIndex} as CSSProperties} aria-hidden="true"/>}
      {blocks.map((block, index) => {
        const lazy = blocks.length > 1;
        // A long-list block has 24 rows, so its selection fits in one number.
        const selection = lazy ? block.reduce((bits, {layer}, i) =>
          selectedSet.has(layer.id) ? bits | (1 << i) : bits, 0) : selectedSet;
        return <LayerBlock key={index} block={block} lazy={lazy} selection={selection}
          activeId={block.some(row => row.layer.id === activeId) ? activeId : null}
          clips={clips} names={names} editing={editing} canSelect={canSelect}
          beginMove={editing===null?beginMove:undefined} setEditing={setEditing} setAdjustId={setAdjustId}/>;
      })}
    </div></div>
      {active && <LayerMenu adjust={setAdjustId} active={active} selected={selected} size={size} resize={n=>{setSize(n);localStorage.setItem(sizeKey,String(n));}}/>}
  {adjustId && <LayerAdjustments key={adjustId} id={adjustId} close={() => setAdjustId(null)} />}
  </section>;
});

interface EntryProps {
  hidden: boolean;
  lazy: boolean;
  layer: ReturnType<typeof usePanelLayers>[number];
  depth: number;
  active: boolean;
  selected: boolean;
  editing: boolean;
  clipBase?: string | null;
  maskName?: ReturnType<typeof usePanelLayers>[number];
  canSelect: boolean;
  beginMove?: ReturnType<typeof useLayerDrag>;
  setEditing: (id:string|null)=>void;
  setAdjustId: (id:string|null)=>void;
}

type BlockProps = Pick<EntryProps, 'lazy' | 'canSelect' | 'beginMove' | 'setEditing' | 'setAdjustId'> & {
  block: ReturnType<typeof layerTree>;
  selection: number | Set<string>;
  activeId: string | null;
  editing: string | null;
  clips: ReturnType<typeof layerClips>;
  names: Map<string, EntryProps['layer']>;
};

const LayerBlock = memo(function LayerBlock({block, lazy, selection, activeId, editing, clips, names,
  canSelect, beginMove, setEditing, setAdjustId}: BlockProps) {
  return <div className={lazy ? "layer-block" : undefined}>
      {block.map(({layer,depth,hidden}, i) => <LayerEntry hidden={hidden} lazy={lazy} key={layer.id} layer={layer} depth={depth}
        active={layer.id===activeId} selected={typeof selection === 'number' ? !!(selection & (1 << i)) : selection.has(layer.id)} editing={editing===layer.id}
        clipBase={layer.clippingMask ? clips.byChild.get(layer.id)?.name ?? null : undefined}
        maskName={layer.maskLayerId ? names.get(layer.maskLayerId) : undefined} canSelect={canSelect}
        beginMove={beginMove} setEditing={setEditing} setAdjustId={setAdjustId}/>)}
  </div>;
});

// Keep the unchanged controls and thumbnails mounted across selection changes.
const LayerEntry = memo(function LayerEntry({hidden,lazy,beginMove,...controls}: EntryProps) {
  const { layer, depth, selected, active, editing } = controls;
  const row = useLayerRow(lazy);
  return <div ref={row.ref} hidden={hidden} style={{display:hidden?'none':undefined,'--layer-depth':depth} as CSSProperties} className="layer-entry" key={layer.id} data-selected={selected} data-folder={layer.type==='folder'} data-visible={layer.visible} data-active={active}
        data-move-layer={layer.id} data-child={depth>0} onDragStart={e=>e.preventDefault()}
        onPointerDown={beginMove}>
    <LayerControls {...controls} show={row.show || active || editing} />
  </div>;
});

// Folder disclosure changes visibility only. Keep the row's controls and
// thumbnail untouched until a value they actually display changes.
type Controls = Omit<EntryProps,'hidden'|'lazy'|'beginMove'> & {show:boolean};
const LayerControls = memo(function LayerControls({
  layer, depth, selected, editing, maskName, clipBase, canSelect, setEditing, setAdjustId, show
}: Controls) {
  const actions = useHarmonyStore.getState();
  const clipLabel = clipBase === undefined ? '' : clipBase === null ? 'Sem base' : 'Base · ' + clipBase;
  const select = (id:string,e:React.MouseEvent)=>actions.toggleSelectLayer(id,e.ctrlKey||e.metaKey,e.shiftKey);
  function rename(id:string,name:string) {
    if (name.trim()) actions.renameLayer(id,name.trim());
    setEditing(null);
  }
  return <>
        {show && <>
        {layer.paintMask ? <span title="Máscara de camada · Preto oculta, branco revela"><SquareDashed size={14}/></span> :
        <button className="icon-btn" title={(layer.visible?'Ocultar · ':'Mostrar · ')+layer.name} aria-pressed={layer.visible} onClick={()=>actions.toggleLayerVisibility(layer.id)}>{layer.visible?<Eye size={14}/>:<EyeOff size={14}/>}</button>}
        <button className="icon-btn layer-lock" title={(layer.locked?'Desbloquear · ':'Bloquear · ')+layer.name} aria-pressed={layer.locked} onClick={()=>actions.toggleLayerLock(layer.id)}>{layer.locked?<Lock size={12}/>:<Unlock size={12}/>}</button>
        {depth>0 && <i className="layer-indent" aria-hidden="true"/>}
        {layer.type==='folder'?<button className="icon-btn" title={(layer.collapsed?'Expandir pasta':'Recolher pasta') + (canSelect ? ' · Ctrl+clique para selecionar o conteúdo visível' : '')}
          aria-expanded={!layer.collapsed}
          onPointerDown={e=>{if(e.ctrlKey || e.metaKey) e.stopPropagation();}}
          onClick={e=>{
            if (e.ctrlKey || e.metaKey) {
              e.stopPropagation();
              if (canSelect) void selectPixels({layerId:layer.id});
            } else actions.toggleFolderCollapse(layer.id);
          }}>{layer.collapsed?<Folder size={14}/>:<FolderOpen size={14}/>}</button>
          : layer.type==='camera'?<Camera size={14}/>:layer.type==='drawing'?<>
            <button className="layer-preview" title={layer.adjustment ? 'Camada de ajuste · Duplo clique para editar' :
              (layer.locked ? layer.name : 'Duplo clique para ajustar a camada') + (canSelect ? ' · Ctrl+clique para selecionar a silhueta' : '')}
              onPointerDown={e=>{if(canSelect && !layer.adjustment && (e.ctrlKey || e.metaKey)) e.stopPropagation();}}
              onDoubleClick={e=>{if(!layer.locked && !e.ctrlKey && !e.metaKey)setAdjustId(layer.id);}}
              aria-label={'Selecionar '+layer.name} onClick={e=>{
                if(canSelect && !layer.adjustment && (e.ctrlKey || e.metaKey)) void selectPixels({layerId:layer.id});
                else select(layer.id,e);
              }}><LayerThumbnail layer={layer}/></button>
          </>:<Layers size={14}/>}
        {maskName && (maskName.paintMask ?
          <button className="layer-preview paint-mask-preview" title="Editar máscara · Preto oculta, branco revela" aria-label={'Editar máscara de '+layer.name}
            onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();actions.setActiveLayer(maskName.id)}}>
            <LayerThumbnail layer={maskName}/>
          </button> : <span title={'Máscara · '+maskName.name}><Blend size={12}/></span>)}
        {layer.type==='drawing' && <>
          <button className="icon-btn layer-quick" aria-pressed={!!layer.alphaLock}
            title={layer.alphaLock?'Destravar alfa':'Travar alfa'} aria-label={'Travar alfa · '+layer.name}
            onClick={()=>actions.toggleLayerAlphaLock(layer.id)}><Shield size={14}/></button>
          <button className="icon-btn layer-quick" aria-pressed={!!layer.clippingMask}
            title={layer.clippingMask?clipLabel+' · Remover máscara de recorte':'Máscara de recorte'} aria-label={'Máscara de recorte · '+layer.name}
            onClick={()=>actions.toggleLayerClippingMask(layer.id)}><CornerDownRight size={14}/></button>
        </>}
        <button className="icon-btn layer-trash"
          aria-label={'Excluir '+layer.name}
          title={layer.type==='folder'?'Excluir pasta e manter camadas':'Excluir '+layer.name+' · Ctrl+Z para desfazer'}
          onPointerDown={e=>e.stopPropagation()}
          onClick={e=>{e.stopPropagation();actions.deleteLayer(layer.id)}}><Trash2 size={14}/></button>
        </>}
        {editing?<input className="layer-name-input" aria-label="Nome da camada" autoFocus defaultValue={layer.name} onFocus={e=>e.target.select()}
          onBlur={e=>rename(layer.id,e.target.value)} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.currentTarget.value=layer.name;setEditing(null);}if(e.key==='Enter')e.currentTarget.blur();}}/>:
          <button className="layer-name" title={layer.name + (clipLabel ? " · " + clipLabel : "") + (layer.adjustment ? ' · Duplo clique para editar o ajuste · Alt + duplo clique para renomear' : ' · Duplo clique para renomear')} aria-pressed={selected} onClick={e=>select(layer.id,e)} onDoubleClick={e=>layer.adjustment && !layer.locked && !e.altKey ? setAdjustId(layer.id) : setEditing(layer.id)}><span>{layer.name}</span>{clipLabel && <small className="layer-base" data-base={clipBase ? '↳ ' + clipBase : clipLabel} aria-label={clipLabel}/>}</button>}
  </>;
});

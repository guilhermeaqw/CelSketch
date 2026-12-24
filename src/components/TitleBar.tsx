import { formatShortcutLabel } from '../utils/shortcuts';
import { ProjectTime, useProjectTimeVisibility } from './ProjectTime';
import { LayerAdjustments } from './LayerAdjustments';
import {deleteReel} from '../store/recordings';
import './TimelapseStudio.css';
import { createPortal } from 'react-dom';
import { LayoutDialog } from './LayoutDialog';
import { Check, Images, Video } from 'lucide-react';
import { useMenuCommands } from './useCommandShortcuts';
import { useLayoutStore,type ProfileEdit } from '../store/panelLayout';
import './SceneActions.css';
import { RecentProjectsDialog } from './RecentProjectsDialog';
import { choices as designs } from './DesignPicker';
import { useDesignPreview, selectDesign } from '../designPreview';
import { TitleMenu } from './TitleMenu';
import { CommandPalette } from './CommandPalette';
import React, { useState, useEffect } from 'react';
import {
  Minus,
  Square,
  X,
  Undo2,
  Redo2,
  CheckSquare
} from 'lucide-react';
import { TitleBarPopovers } from './TitleBarPopovers';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { renderProjectMenus } from './renderProjectMenus';
import { renderWorkspaceMenus } from './renderWorkspaceMenus';

import { useTitleBarStatus } from './useTitleBarStatus';
import { useStudio } from '../store/illustration';

import { useTitleBarMenus } from './useTitleBarMenus';
import { useTitleProjectFiles } from './useTitleProjectFiles';

const ArtworkView=React.lazy(()=>import('./ArtworkView'));
const ArtworkTools=React.lazy(()=>import('./ArtworkTools'));
const HistoryViewer=React.lazy(()=>import('./HistoryViewer'));
const CopyrightDialog=React.lazy(()=>import('./CopyrightDialog'));
const TimelapseStudio=React.lazy(()=>import('./TimelapseStudio'));
export const TitleBar: React.FC<{
  onOpenWheel: () => void;
  onToggleFocus: () => void;
  actionsHost: HTMLDivElement | null;
  commandsBlocked: boolean;
}> = ({ onOpenWheel, onToggleFocus, commandsBlocked, actionsHost }) => {
  const design = useDesignPreview() ?? 'classic';
  const shortcuts = useHarmonyStore(s => s.customShortcuts);
  const hasStudy = useHarmonyStore(s => Boolean(s.study));
  const [views,setViews]=useState<number[]>([]);
  const [tool,openTool]=useState<'tips'|'shapes'>();
  useEffect(()=>{
    const launch=(e:Event)=>openTool((e as CustomEvent).detail);
    window.addEventListener('celsketch:art-tool',launch);
    return ()=>window.removeEventListener('celsketch:art-tool',launch);
  },[]);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [showTime, setShowTime] = useProjectTimeVisibility();
  const [adjustId, setAdjustId] = useState<string>();
  const filterLayer = useHarmonyStore(s => {
    const l = s.layers.find(l => l.id === s.activeLayerId);
    return (l?.type === 'drawing'||l?.type === 'folder') && !l.locked && !l.paintMask ? l.id : undefined;
  });
  const [editingLayout,setEditingLayout] = useState<ProfileEdit>();
  const profiles=useLayoutStore(s=>s.profiles);
  const activeLayout=useLayoutStore(s=>s.active);
  const saveError=useLayoutStore(s=>s.saveError);
  const workspace = useStudio(s => s.workspace);
  const [recProgress, setRecProgress] = useState<number | null>(null);
  const timelapseBusy = recProgress !== null;

  const hidden = useLayoutStore(s=>s[workspace].hidden);

  const status = useTitleBarStatus();
  const {
    projectName, infiniteCanvas, canvasWidth, canvasHeight, showGrid, perspectiveMode,
    symmetryMode, rotation, timelapseRecording, timelapseRootDir, timelapseCount,
    referenceWindowOpen, notesPanelOpen, pendingSceneTasks, canUndo, canRedo
  } = status;

  const {
    undo,
    redo,
    toggleTimelapseRecording,
    setTimelapseRootDir,
    toggleReferenceWindow,
    toggleNotesPanel,
    toggleSymmetry,
    setPerspectiveMode,
    resetRotation,
    toggleGrid,
  } = useHarmonyStore.getState();

  const {
    openMenu, setOpenMenu, openPopover, setOpenPopover, menuRef, layoutRef,
    referenceButton, restoreButton, recordingButton, refMenu, refDelay,
    hideRefs, revealRefs, leaveRefs, toggleRecordingMenu, referenceAction
  } = useTitleBarMenus(actionsHost, commandsBlocked, referenceWindowOpen);
  const files = useTitleProjectFiles(openMenu, () => setOpenMenu(null));
  const { recentProjects, showRecents, setShowRecents, handleOpenRecent } = files;

  const editLayout=(operation:ProfileEdit)=>{ setOpenMenu(null); setEditingLayout(operation) };

  const [copyright,setCopyright] = useState(false);
  const [preview,setPreview]=useState(false);
  useEffect(()=>{setPreview(false)},[projectName]);

  const bindCommand=useMenuCommands(commandsBlocked || showRecents || copyright || historyOpen || !!tool,()=>{setOpenMenu(null);setOpenPopover(null)});
  // Search-only commands use the same binding, validation and dispatch as menus.
  bindCommand('menu:search','Pesquisar comandos',()=>window.dispatchEvent(new Event('celsketch:open-search')));
  bindCommand('menu:invert','Inverter seleção',()=>useHarmonyStore.getState().requestInvertSelection());
  bindCommand('menu:clipping','Máscara de recorte',()=>{
    const state=useHarmonyStore.getState();
    state.toggleLayerClippingMask(state.activeLayerId);
  });
  bindCommand('menu:next','Próximo quadro',()=>useHarmonyStore.getState().nextFrame());
  bindCommand('menu:previous','Quadro anterior',()=>useHarmonyStore.getState().prevFrame());
  bindCommand('menu:extend','Estender exposição',()=>useHarmonyStore.getState().extendExposureF5());
  bindCommand('menu:reduce','Reduzir exposição',()=>useHarmonyStore.getState().reduceExposureShiftF5());
  bindCommand('menu:gray','Escala de cinza',()=>useHarmonyStore.getState().toggleGrayscaleMode());
  bindCommand('menu:visualAttention','Mapa de calor',()=>useHarmonyStore.getState().toggleAttentionMode());
  const bindings = { openMenu, setOpenMenu, bindCommand };
  return (
    <>
      {views.map(index=><React.Suspense key={index} fallback={null}>
        <ArtworkView index={index} close={()=>setViews(v=>v.filter(id=>id!==index))}/>
      </React.Suspense>)}
      {tool&&<React.Suspense fallback={null}><ArtworkTools mode={tool} close={()=>openTool(undefined)}/></React.Suspense>}
      {adjustId && <LayerAdjustments create key={adjustId} id={adjustId} close={() => setAdjustId(undefined)}/>}
      {/* Native-style Harmony 27.1 Title + Menu Bar */}
      <div className="title-bar drag-region">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} className="no-drag" ref={menuRef}>
          <img
            src="./icon.png"
            alt="CelSketch"
            style={{ width: 18, height: 18, borderRadius: 4, objectFit: 'cover' }}
          />
          <span style={{ fontWeight: 600, color: '#e5e5e5', marginRight: 8 }}>
            CelSketch
          </span>

          {renderProjectMenus(bindings, status, files, () => setCopyright(true))}
          {renderWorkspaceMenus(bindings, status, workspace, hidden, shortcuts, hasStudy, onOpenWheel, filterLayer ? () => setAdjustId(filterLayer) : undefined)}
        </div>

        {/* Center Scene Title */}
        <div className="scene-title" style={{ fontSize: 11.5, color: '#999' }}>
          <span>{projectName}.celsketch — {infiniteCanvas ? 'Tela infinita' : canvasWidth+'×'+canvasHeight}</span>
          {showTime && <ProjectTime hide={() => setShowTime(false)} />}
        </div>

        <div className="no-drag" style={{display:'flex',alignItems:'center'}}>
          <CommandPalette blocked={commandsBlocked || showRecents || copyright || historyOpen || !!tool}
            prepare={()=>{setOpenMenu(null);setOpenPopover(null)}}
            wheel={onOpenWheel} focus={onToggleFocus}/>
          <div ref={layoutRef} className="layout-trigger">
            <TitleMenu name="layout" label="Layout" openMenu={openMenu} setOpenMenu={setOpenMenu} width={224}>
              <TitleMenu label="Janela" width={210}>
                <button role="menuitem" className="dropdown-item" disabled={views.length>=3}
                  {...bindCommand('menu:newView','Nova vista',()=>{
                    setOpenMenu(null);setViews(v=>v.length>=3?v:[...v,[0,1,2].find(i=>!v.includes(i))!]);
                  },views.length>=3)}>Nova vista</button>
                <button role="menuitem" className="dropdown-item"
                  {...bindCommand('menu:visualHistory','Histórico visual',()=>{setOpenMenu(null);setHistoryOpen(true)})}>
                  Histórico visual
                </button>
                <button role="menuitemcheckbox" className="dropdown-item" aria-checked={showTime}
                  {...bindCommand('menu:projectTime','Tempo do projeto',()=>{setShowTime(!showTime);setOpenMenu(null)})}>
                  <span>Tempo do projeto</span>{showTime && <Check size={14}/>}
                </button>
              </TitleMenu>
              <TitleMenu label="Temas" width={175}>
                {designs.map(([id,name])=><button className="dropdown-item" role="menuitemradio"
                  key={id} aria-checked={design===id} onClick={()=>{selectDesign(id);setOpenMenu(null)}}>
                  <span>{name}</span>{design===id&&<Check size={14}/>}
                </button>)}
              </TitleMenu>
              <div className="dropdown-sep" />
              {(['animation','illustration'] as const).map(space => <button role="menuitemradio" key={space}
                aria-checked={!activeLayout&&workspace===space} data-layout-id={space}
                className="dropdown-item" {...bindCommand('menu:'+space, space==='animation'?'Animação':'Ilustração', () => {
                  useLayoutStore.getState().select(space);setOpenMenu(null);
                })}>
                <span>{space==='animation'?'Animação':'Ilustração'}</span>{!activeLayout&&workspace===space&&<Check size={14}/>}
              </button>)}
              <div className="dropdown-sep" />
              {profiles.map(p=><button key={p.id} className="dropdown-item" role="menuitemradio"
                data-layout-id={p.id} aria-checked={activeLayout===p.id}
                title={p.name+' · '+(p.space==='illustration'?'Ilustração':'Animação')}
                onClick={()=>{useLayoutStore.getState().select(p.space,p.id);setOpenMenu(null)}}>
                <span>{p.name}</span>{activeLayout===p.id&&<Check size={14}/>}
              </button>)}
              <button className="dropdown-item" role="menuitem" data-layout-create onClick={()=>editLayout('create')}>
                <span>Criar novo layout…</span><span aria-hidden="true">+</span>
              </button>
              {activeLayout&&<>
                <button className="dropdown-item" role="menuitem" onClick={()=>editLayout('rename')}>Renomear layout…</button>
                <button className="dropdown-item" role="menuitem" onClick={()=>editLayout('delete')}>Excluir layout…</button>
              </>}
              {saveError&&<div className="layout-error" role="alert">Não foi possível salvar a disposição dos painéis.</div>}
              <div className="dropdown-sep" />
              {!activeLayout&&<button role="menuitem" className="dropdown-item" {...bindCommand('menu:resetLayout', 'Restaurar layout', ()=>{useLayoutStore.getState().reset(workspace);setOpenMenu(null)})}>Restaurar layout</button>}
            </TitleMenu>
          </div>
          <button className="win-ctrl-btn" onClick={() => window.harmonyAPI?.minimize()} title="Minimize">
            <Minus size={13} />
          </button>
          <button className="win-ctrl-btn" onClick={() => window.harmonyAPI?.maximize()} title="Maximize">
            <Square size={11} />
          </button>
          <button className="win-ctrl-btn close" onClick={() => window.harmonyAPI?.close()} title="Close">
            <X size={14} />
          </button>
        </div>
      </div>

      {actionsHost && createPortal(<>
        <button className="scene-history" onClick={undo} disabled={!canUndo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer"><Undo2 size={14}/></button>
        <button className="scene-history" onClick={redo} disabled={!canRedo} title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer"><Redo2 size={14}/></button>
        {Math.round(rotation)!==0 && <button onClick={resetRotation} title="Zerar rotação">{Math.round(rotation)}°</button>}
        <button ref={referenceButton} data-ref-btn aria-label="Referências" aria-pressed={window.harmonyAPI?.refOpenPopout ? undefined : referenceWindowOpen}
          title={['Referências',formatShortcutLabel(shortcuts.toggle_ref)].filter(Boolean).join(' · ')} aria-controls={refMenu ? "reference-options" : undefined} aria-expanded={!!refMenu}
          onPointerEnter={e=>{
            if (!openPopover && !refMenu) revealRefs(e.currentTarget,280);
            else clearTimeout(refDelay.current);
          }}
          onPointerLeave={leaveRefs}
          onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();revealRefs(e.currentTarget,0)}}}
          onContextMenu={e=>{e.preventDefault();revealRefs(e.currentTarget,0)}}
          onClick={()=>{hideRefs();setOpenPopover(null);toggleReferenceWindow()}}><Images size={14}/></button>
        <button data-notes-btn aria-label="Notas" aria-pressed={notesPanelOpen}
          title={pendingSceneTasks?'Notas · '+pendingSceneTasks+' pendentes':'Notas'}
          onClick={()=>{hideRefs();setOpenPopover(null);toggleNotesPanel()}}><CheckSquare size={14}/></button>
        <button ref={recordingButton} data-recording={timelapseRecording} data-live={timelapseRecording||timelapseBusy||undefined}
          aria-label="Gravação" aria-expanded={openPopover?.kind==='rec'} onClick={toggleRecordingMenu}
          title={timelapseBusy?'Exportando · '+recProgress+'%':timelapseRecording?'Gravando · '+timelapseCount+' quadros':'Gravação'}>
          <Video size={15}/></button>
      </>, actionsHost)}
      {refMenu && createPortal(<div className="scene-reference-options" id="reference-options"
          role="group" aria-label="Janela de referências" style={{left:refMenu.left,top:refMenu.top}}
          onKeyDown={e=>{
            if (e.key==='Escape') {
              e.stopPropagation();
              hideRefs();
              referenceButton.current?.focus();
            }
          }}
          onPointerEnter={()=>clearTimeout(refDelay.current)} onPointerLeave={leaveRefs}
          onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))hideRefs()}}>
          <button ref={restoreButton} autoFocus={refMenu.focus} onClick={()=>void referenceAction(true)}>Restaurar ao centro</button>
          <button onClick={()=>void referenceAction(false)}>Fechar janela</button>
        </div>,document.body)}
      {editingLayout&&<LayoutDialog operation={editingLayout} close={()=>setEditingLayout(undefined)}/>}
      {historyOpen && <React.Suspense fallback={null}><HistoryViewer close={()=>setHistoryOpen(false)}/></React.Suspense>}
      {copyright && <React.Suspense fallback={null}><CopyrightDialog close={() => setCopyright(false)} /></React.Suspense>}
      {showRecents && <RecentProjectsDialog paths={recentProjects} onOpen={handleOpenRecent} onClose={() => setShowRecents(false)} />}
      {preview && <React.Suspense fallback={null}><TimelapseStudio name={projectName} close={()=>setPreview(false)} progress={recProgress} setProgress={setRecProgress}/></React.Suspense>}
      <TitleBarPopovers
        openPopover={openPopover}
        onClose={() => setOpenPopover(null)}
        showGrid={showGrid}
        symmetryMode={symmetryMode}
        perspectiveMode={perspectiveMode}
        onToggleGrid={toggleGrid}
        onToggleSymmetry={toggleSymmetry}
        onSetPerspectiveMode={setPerspectiveMode}
        timelapseRecording={timelapseRecording}
        timelapseRootDir={timelapseRootDir}
        timelapseCount={timelapseCount}
        timelapseBusy={timelapseBusy}
        onToggleRecording={toggleTimelapseRecording}
        onSetTimelapseRootDir={setTimelapseRootDir}
        onExportTimelapse={()=>setPreview(true)}
        onClearTimelapse={deleteReel}
      />
    </>
  );
};

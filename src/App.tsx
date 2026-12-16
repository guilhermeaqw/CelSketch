import { useAutoSave } from './useAutoSave';
import { watchImages } from './components/canvasImages';
import { watchCopies } from './components/editorClipboard';
import { watchRecordings } from './store/recordings';
import { NodeView } from './components/NodeView';
import { useCommandShortcuts } from './components/useCommandShortcuts';
import { RecentColors } from './components/RecentColors';
import { QuickBrush } from './components/QuickBrush';
import { EditorUpdateOffer } from './components/UpdateOffer';
import { useActivityClock } from './store/useActivityClock';
import { isWarmup } from './store/isWarmup';
import { discardSceneRecovery } from './utils/projectSave';
import type { RecoveryEntry } from './types/harmony';
import { useStudio } from './store/illustration';
import { IllustrationShelf } from './components/IllustrationShelf';
import { FocusBrushControls } from './components/FocusBrushControls';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import './DrawingChrome.css';
import { Maximize2, Plus, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { TitleBar } from './components/TitleBar';
import { ToolsBar } from './components/ToolsBar';
import { WarmupGuide } from './components/WarmupGuide';
import { CanvasStage } from './components/CanvasStage';
import { PanelWorkspace } from './components/PanelWorkspace';
import { ColorPanel, PropertiesPanel, BrushesPanel } from './components/RightPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { DockablePanel } from './components/DockablePanel';
import { useHarmonyStore } from './store/useHarmonyStore';
import { hasAnyBlockingModal } from './store/storeHelpers';
import { isTextEditingTarget, decodeAudioBufferTrack } from './utils/appUtils';
import { ToolWheel, type WheelOrigin } from './components/ToolWheel';
import { LazyModalHost, NewProjectModal, UnsavedCloseModal } from './LazyModalHost';
import { StatusBarFrame } from './EditorStatus';
import { useEditorKeyboard } from './useEditorKeyboard';
import { RecoveryBanner } from './RecoveryBanner';
import { useEditorWindow } from './useEditorWindow';
import { useEditorLaunch } from './useEditorLaunch';
import { useReferenceSync } from './useReferenceSync';

export { isTextEditingTarget, decodeAudioBufferTrack };

// Lazy-load modals & overlays on demand so Editor startup is lean and instant!
const WelcomeScreen = lazy(() =>
  import('./components/WelcomeScreen').then((m) => ({ default: m.WelcomeScreen }))
);

const NavigatorPanel = lazy(() => import('./components/NavigatorPanel'));
const PostProcessModal = lazy(() =>
  import('./components/PostProcessModal').then((m) => ({ default: m.PostProcessModal }))
);

const NotesChecklistPanel = lazy(() =>
  import('./components/NotesChecklistPanel').then((m) => ({ default: m.NotesChecklistPanel }))
);

export const App: React.FC = () => {
  const [startingFromLibrary, setStartingFromLibrary] = useState(true);
  const startupStarted=React.useRef(false);
  useActivityClock();
  useEffect(watchCopies,[]);
  useEffect(watchImages,[]);
  React.useEffect(watchRecordings,[]);
  const warmup = useHarmonyStore(isWarmup);
  const workspace = useStudio(s => s.workspace);
  const pointer = React.useRef<{ x: number; y: number } | null>(null);
  const shortcutEditor=useCommandShortcuts();
  const [graphOpen,setGraphOpen]=useState(false);
  useEffect(()=>{
    const show=()=>setGraphOpen(true);
    window.addEventListener('celsketch:layer-graph',show);
    return ()=>window.removeEventListener('celsketch:layer-graph',show);
  },[]);
  const [wheelOrigin,setWheelOrigin] = useState<WheelOrigin | null>(null);
  useEffect(() => {
    const track = (e: PointerEvent) => {
      if (e.isPrimary) pointer.current = { x:e.clientX, y:e.clientY };
    };
    const leave = (e: PointerEvent) => {
      if (e.isPrimary && !e.relatedTarget) pointer.current = null;
    };
    window.addEventListener('pointermove',track,true);
    window.addEventListener('pointerout',leave,true);
    return () => {
      window.removeEventListener('pointermove',track,true);
      window.removeEventListener('pointerout',leave,true);
    };
  }, []);
  const [actionsHost,setActionsHost] = React.useState<HTMLDivElement|null>(null);
  const sceneStrip = React.useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([]);
  const [recovering, setRecovering] = useState(false);
  const recoveryOffer = recoveries[0];
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const closeConfirmOpenRef = React.useRef(false);
  closeConfirmOpenRef.current = closeConfirmOpen;
  const savingRef = React.useRef(false);

  useEditorWindow(closeConfirmOpenRef,setCloseConfirmOpen);

  const {
    showWelcome,
    openScenes,
    activeSceneId,
    isDirty,
    switchSceneTab,
    closeSceneTab,
    activeTool,
    activeLayerName,
    lastAutoSaveTime,
    notesPanelOpen,
    toggleNotesPanel
  } = useHarmonyStore(
    useShallow((s) => ({
      showWelcome: s.showWelcome,
      openScenes: s.openScenes,
      activeSceneId: s.activeSceneId,
      isDirty: s.isDirty,
      switchSceneTab: s.switchSceneTab,
      closeSceneTab: s.closeSceneTab,
      activeTool: s.activeTool,
      activeLayerName: s.layers.find(layer => layer.id === s.activeLayerId)?.name,
      lastAutoSaveTime: s.lastAutoSaveTime,
      notesPanelOpen: s.notesPanelOpen,
      toggleNotesPanel: s.toggleNotesPanel
    }))
  );

  React.useLayoutEffect(() => {
    const strip = sceneStrip.current;
    const active = strip?.querySelector<HTMLElement>('.panel-tab.active');
    if (!strip || !active || focused) return;

    const position = () => {
      strip.style.setProperty('--scene-x', active.offsetLeft + 'px');
      strip.style.setProperty('--scene-width', active.offsetWidth + 'px');
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(strip);
    strip.querySelectorAll('.panel-tab').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [activeSceneId, focused, openScenes.length, showWelcome]);

  useReferenceSync(showWelcome, activeSceneId);

  useEditorLaunch(startupStarted,setStartingFromLibrary,setRecoveries);

  useAutoSave();

  // Global Keyboard Shortcuts (reads live store state via getState() — zero stale closures!)
  useEditorKeyboard(pointer, workspace, focused, warmup, setFocused, setWheelOrigin, closeConfirmOpenRef, savingRef);

  const recoveryBanner = <RecoveryBanner recoveryOffer={recoveryOffer} setRecoveries={setRecoveries} recovering={recovering} setRecovering={setRecovering} />;
  const [returningToLibrary, setReturningToLibrary] = useState(false);
  if (showWelcome && returningToLibrary) return null;
  if (showWelcome && startingFromLibrary) return (
    <div role="status" style={{display:'grid',placeItems:'center',height:'100vh',background:'var(--bg-app)',color:'var(--text-muted)',fontSize:13}}>
      Abrindo o CelSketch…
    </div>
  );
  if (showWelcome) {
    return (
      <Suspense fallback={<div style={{ width: '100vw', height: '100vh', background: '#171920' }} />}>
        <WelcomeScreen />
        <NewProjectModal />
        {recoveryBanner}
        {closeConfirmOpen && (
          <UnsavedCloseModal open={closeConfirmOpen} onClose={() => setCloseConfirmOpen(false)} />
        )}
      </Suspense>
    );
  }

  return (
    <div className="app-shell" data-workspace={workspace} data-drawing-focus={focused}>
      {shortcutEditor}
      {graphOpen&&<NodeView close={()=>setGraphOpen(false)}/>}
      <EditorUpdateOffer />
      <TitleBar actionsHost={focused ? null : actionsHost} commandsBlocked={closeConfirmOpen || !!wheelOrigin} onToggleFocus={()=>setFocused(value=>!value)}
        onOpenWheel={() => setWheelOrigin({x:window.innerWidth/2,y:window.innerHeight/2})} />
      {wheelOrigin && <ToolWheel origin={wheelOrigin} onClose={()=>setWheelOrigin(null)} />}

      <PanelWorkspace workspace={workspace} focused={focused} contents={{
        navigator:<Suspense fallback={null}><NavigatorPanel /></Suspense>,
        post:<Suspense fallback={null}><PostProcessModal /></Suspense>,
        tools:<ToolsBar />, color:<ColorPanel />, recent:<RecentColors />, properties:<PropertiesPanel />, brushes:<BrushesPanel />,
        layers:<IllustrationShelf />, timeline:<TimelinePanel hidden={focused} />
      }} notes={notesPanelOpen && (
          <DockablePanel
            key={workspace + "Tarefas & Notas"}
            workspace={workspace}
            title="Tarefas & Notas"
            dockSide="right"
            defaultDockedSize={295}
            minDockedSize={220}
            maxDockedSize={520}
            defaultFloatPos={{ x: 650, y: 90 }}
            defaultFloatSize={{ w: 320, h: 480 }}
            onClose={toggleNotesPanel}
          >
            <Suspense fallback={null}>
              <NotesChecklistPanel />
            </Suspense>
          </DockablePanel>
      )}>
        <div className="center-pane">
          <div className="panel-tabs scene-header">
            <div className="scene-strip" ref={sceneStrip} role="group" aria-label="Cenas abertas">
              {openScenes.map((scene) => {
                const isActive = scene.id === activeSceneId;
                const tabDirty = isActive ? isDirty : scene.isDirty;
                return (
                  <div
                    key={scene.id}
                    onClick={() => switchSceneTab(scene.id)}
                    className={`panel-tab ${isActive ? 'active' : ''}`}
                  >
                    <button
                      className="scene-name"
                      aria-pressed={isActive}
                      title={scene.name + '.celsketch'}
                    >
                      <span>{scene.name}</span>
                      {tabDirty && <b aria-label="Alterações não salvas">*</b>}
                    </button>
                    <button
                      className="scene-close"
                      aria-label={'Fechar cena ' + scene.name}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (tabDirty) {
                          const ok = window.confirm(
                            `A cena "${scene.name}" tem alterações não salvas. Deseja fechar mesmo assim?`
                          );
                          if (!ok) return;
                        }
                        const api = window.harmonyAPI;
                        const last = openScenes.length === 1 && api?.openLauncher && api.confirmClose;
                        if (last) setReturningToLibrary(true);
                        await (await import('./components/canvas/useTimelapseCapture')).flushRecording();
                        closeSceneTab(scene.id);
                        void discardSceneRecovery(scene.id).catch(console.warn).then(async () => {
                          if (!last || useHarmonyStore.getState().openScenes.length) return;
                          const result = await api.openLauncher!();
                          if (result.ok && !useHarmonyStore.getState().openScenes.length) {
                            await api.confirmClose!(false);
                          }
                        }).catch(console.warn).finally(() => setReturningToLibrary(false));
                      }}
                      title="Fechar cena"
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
              <button
                onClick={() => useHarmonyStore.getState().setNewProjectModalOpen(true)}
                title="Nova cena em nova aba (Ctrl+N)"
                className="scene-add"
              >
                <Plus size={13} />
              </button>
            </div>
            <div className="scene-actions" ref={setActionsHost}/>
            {!focused && <QuickBrush />}
            <button className="icon-btn focus-enter" onClick={() => setFocused(true)} title="Modo de desenho focado (F8)">
              <Maximize2 size={14} />
            </button>
          </div>

          {focused && <FocusBrushControls onExit={() => setFocused(false)} />}
          {warmup && <WarmupGuide />}
          <CanvasStage onOpenWheel={origin=>{
            const state = useHarmonyStore.getState();
            if (!state.showWelcome && !hasAnyBlockingModal(state) && !closeConfirmOpen) setWheelOrigin(origin);
          }} />
        </div>

      </PanelWorkspace>
      <Suspense fallback={null}>
        <LazyModalHost closeConfirmOpen={closeConfirmOpen} onCloseConfirm={() => setCloseConfirmOpen(false)} />
      </Suspense>
      {recoveryBanner}

      <div className="status-bar drawing-status">
        <span className="drawing-context">
          <strong>{activeTool}</strong>
          <span title={activeLayerName}>{activeLayerName || 'Sem camada'}</span>
        </span>
        <span className="drawing-timing">
          {lastAutoSaveTime && <span>Autossalvo às {lastAutoSaveTime}</span>}
          <StatusBarFrame />
        </span>
      </div>
    </div>
  );
};

export default App;

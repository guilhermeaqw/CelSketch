import { BoardPreview } from './reference/BoardPreview';
import { usedGroups } from './reference/groupTree';
import { RecentReferenceBoards } from './reference/RecentReferenceBoards';
import { useRecentBoards } from './reference/useRecentBoards';
import { ReferenceSurface } from './reference/ReferenceSurface';
import { ReferenceFrame } from './reference/ReferenceFrame';
import { useReferenceFeedback } from './reference/useReferenceFeedback';
import { useBoardGestures } from './reference/useBoardGestures';
import { useReferenceHost } from './reference/useReferenceHost';
import { useBoardNotes } from './reference/useBoardNotes';
import { useReferenceWindowGestures } from './reference/useReferenceWindowGestures';
import { useReferenceImport } from './reference/useReferenceImport';
import { useReferenceSelection } from './reference/useReferenceSelection';
import { useReferenceViewport } from './reference/useReferenceViewport';
import './reference/Reference.css';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useReferenceBoardSync } from './reference/useReferenceBoardSync';
import { useReferenceKeyboard } from './reference/useReferenceKeyboard';
import { ReferenceFeedback } from './reference/ReferenceFeedback';
import { createReferenceVideos } from './reference/referenceVideos';
import { RefToolbar } from './reference/RefToolbar';

export const ReferenceWindow: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
  const showBoard = useReferenceHost(standalone);
  return showBoard ? <ReferenceBoard standalone={standalone} /> : null;
};

function BoardSyncNotice({status}:{status:string}) {
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    setVisible(status==='synced');
    if(status!=='synced')return;
    const timer=window.setTimeout(()=>setVisible(false),1600);
    return ()=>window.clearTimeout(timer);
  },[status]);
  return visible && status==='synced'
    ? <div className="ref-sync" role="status">Referências sincronizadas com o editor</div> : null;
}

const ReferenceBoard: React.FC<{ standalone: boolean }> = ({ standalone }) => {
  const referenceWindowOpen = useHarmonyStore((s) => s.referenceWindowOpen);
  const toggleReferenceWindow = useHarmonyStore((s) => s.toggleReferenceWindow);
  const projectName = useHarmonyStore((s) => s.projectName);
  const feedback = useReferenceFeedback(standalone);
  const { showToast, emitPickedColor, pickedHex, statusToast } = feedback;

  const isVisible = standalone || referenceWindowOpen;

  const [winOpacity, setWinOpacity] = useState(1);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);

  const [boardTool,setBoardTool]=useState<'select'|'draw'|'erase'|'connect'>('select');
  const [linkFrom,setLinkFrom]=useState<string|null>(null);
  function chooseTool(t:typeof boardTool){
    setEditingNoteId(null);setDropperMode(false);setLinkFrom(null);setBoardTool(t);
    if(t==='connect')showToast('Clique na origem e no destino. Repita para remover a seta.');
    if(t==='erase')showToast('Arraste para apagar as marcações · Esc para selecionar');
    if(t==='draw')showToast('Arraste para desenhar · Esc para selecionar');
  }
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);

  const [dropperMode, setDropperMode] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDomFocused, setIsDomFocused] = useState(false);
  const isFocused = standalone || isHovered || isDomFocused;
  const boardRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeCleanupRef = useRef<(() => void) | null>(null);
  const [videos] = useState(createReferenceVideos);
  useEffect(() => videos.reset, [videos]);
  const resetInteraction = useCallback(() => {
    activeCleanupRef.current?.();
    setLinkFrom(null);
    setBoardTool('select');
    videos.reset();
    setSelectedIds([]);
    setEditingNoteId(null);
    setEditingGroupId(null);
  }, [videos]);

  const board = useReferenceBoardSync(standalone, resetInteraction);
  const {
    items, setItems, groups, setGroups, grayscaleBoard, setGrayscaleBoard,
    boardVersion, boardZoomRef, boardPanRef,
    setBoardZoom, setBoardPan, handlePopOutToMonitor
  } = board;
  useEffect(() => videos.sync(items), [videos, items]);

  const itemsRef = useRef(items);
  const groupsRef = useRef(groups);
  const selectedIdsRef = useRef(selectedIds);
  itemsRef.current = items;
  groupsRef.current = groups;
  selectedIdsRef.current = selectedIds;

  useEffect(() => {
    if (standalone || !isVisible || !isDomFocused) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target?.closest('[data-ref-window]')) {
        if (document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-ref-window]')) {
          document.activeElement.blur();
        }
        setIsDomFocused(false);
        setEditingNoteId(null);
        setEditingGroupId(null);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => window.removeEventListener('pointerdown', onOutsidePointerDown, true);
  }, [standalone, isVisible, isDomFocused]);

  const { winPos, setWinPos, winSize, startWindowDrag, startWindowResize } =
    useReferenceWindowGestures(standalone, activeCleanupRef, handlePopOutToMonitor);

  useEffect(() => () => activeCleanupRef.current?.(), [standalone]);

  const { getSpawnPos, fitAllItems, autoPackGrid } = useReferenceViewport({
    boardVersion:board.boardVersion.current, isVisible, boardRef, boardZoomRef, boardPanRef, setBoardZoom, setBoardPan,
    groupsRef, itemsRef, selectedIdsRef, setItems, showToast
  });

  const { readFiles, importDrop } = useReferenceImport({
    boardVersion, videos, getSpawnPos, showToast, items, setItems, setGroups, setSelectedIds, fitAllItems
  });

  const { addTextNote, addChecklist } = useBoardNotes({
    getSpawnPos, setItems, setSelectedIds, setEditingNoteId
  });

  const selection = useReferenceSelection({
    itemsRef, selectedIdsRef, setItems, setSelectedIds, showToast, groupsRef, setGroups, videos
  });

  const {
    groupSelected, ungroupSelected, flipActiveOrAll, rotateSelectedBy, resetRotationSelected
  } = selection;

  const deleteSelected = useCallback(() => {
    const deleted = new Set(selectedIdsRef.current);
    const remaining = itemsRef.current
      .filter(item => !deleted.has(item.id))
      .map(item => item.links ? { ...item, links: item.links.filter(id => !deleted.has(id)) } : item);
    setItems(remaining);
    setGroups(prev => usedGroups(prev,remaining));
    setSelectedIds([]);
  }, [setItems, setGroups]);

  const cancelTool = useCallback(() => {
    setBoardTool('select');
    setLinkFrom(null);
    setDropperMode(false);
  }, []);
  const keyboard = useReferenceKeyboard({
    isVisible, standalone, isFocused, isDomFocused, itemsRef, selectedIdsRef,
    boardRef, boardPanRef, setBoardPan, boardZoomRef, setBoardZoom, setSelectedIds, setDropperMode, cancelTool,
    deleteSelected, readFiles, addTextNote, fitAllItems, selection
  });

  const { spaceHeld, rHeld } = keyboard;
  const gestures = useBoardGestures({
    groupsRef, setGroups,
    itemsRef, selectedIdsRef, setItems, setSelectedIds, showToast, activeCleanupRef,
    boardRef, boardZoomRef, boardPanRef, setBoardPan, setEditingNoteId, setEditingGroupId,
    spaceHeld, rHeld, dropperMode
  });

  const recent = useRecentBoards(board,isVisible,fitAllItems,resetInteraction,showToast);
  if (!isVisible) return null;

  const selectedSet = new Set(selectedIds);
  const selectedHasGrouped = items.some((it) => selectedSet.has(it.id) && it.groupId);
  const firstSelectedItem = selectedIds.length > 0 ? items.find((it) => it.id === selectedIds[0]) || null : null;
  const selectedRotation = firstSelectedItem ? firstSelectedItem.rotation || 0 : null;
  const singleSelectedText =
    selectedIds.length === 1 ? items.find((it) => it.id === selectedIds[0] && it.kind === 'text') || null : null;

  return (
    <ReferenceFrame
      standalone={standalone}
      isFocused={isFocused}
      setIsHovered={setIsHovered}
      setIsDomFocused={setIsDomFocused}
      winPos={winPos}
      setWinPos={setWinPos}
      winSize={winSize}
      winOpacity={winOpacity}
      startWindowDrag={startWindowDrag}
      importDrop={importDrop}
    >
      <RefToolbar
        boardTool={boardTool}
        onBoardTool={chooseTool}
        onChecklist={()=>{
          chooseTool('select');
          addChecklist();
        }}
        standalone={standalone}
        sceneName={standalone ? undefined : projectName}
        selectedCount={selectedIds.length}
        selectedHasGrouped={selectedHasGrouped}
        selectedRotation={selectedRotation}
        singleSelectedText={singleSelectedText}
        dropperMode={dropperMode}
        grayscaleBoard={grayscaleBoard}
        winOpacity={winOpacity}
        alwaysOnTop={alwaysOnTop}
        fileInputRef={fileInputRef}
        onStartWindowDrag={startWindowDrag}
        onReadFiles={readFiles}
        onAddTextNote={() => {chooseTool("select");addTextNote()}}
        onToggleDropper={() => {setBoardTool("select");setLinkFrom(null);setDropperMode(d=>!d)}}
        onToggleGrayscale={() => setGrayscaleBoard((g) => !g)}
        onGroupSelected={groupSelected}
        onUngroupSelected={ungroupSelected}
        onFlipSelected={flipActiveOrAll}
        onRotateSelected={rotateSelectedBy}
        onResetRotationSelected={resetRotationSelected}
        onDeleteSelected={deleteSelected}
        onAutoPackGrid={autoPackGrid}
        onFitAll={fitAllItems}
        onChangeOpacity={(v) => {
          setWinOpacity(v);
          if (standalone) window.harmonyAPI?.refSetWindowOpacity?.(v);
        }}
        onToggleAlwaysOnTop={() => {
          const next = !alwaysOnTop;
          setAlwaysOnTop(next);
          window.harmonyAPI?.refSetAlwaysOnTop?.(next);
        }}
        onPopOut={handlePopOutToMonitor}
        onCloseDocked={toggleReferenceWindow}
        onUpdateTextNote={(id, patch) =>
          setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)))
        }
      />

      {board.status==='failed' && <div className="ref-sync-warning" role="alert">
        <span>Referências não sincronizadas com o editor.</span>
        <button type="button" onClick={board.retry}>Tentar novamente</button>
      </div>}
      <BoardSyncNotice status={board.status}/>
      <RecentReferenceBoards {...recent} onReadFiles={readFiles}/>
      {recent.preview && <BoardPreview source={recent.preview} merge={recent.mergePreview} close={recent.close}/> }
      <ReferenceSurface
        board={board}
        gestures={gestures}
        keyboard={keyboard}
        boardRef={boardRef}
        boardTool={boardTool}
        linkFrom={linkFrom}
        setLinkFrom={setLinkFrom}
        dropperMode={dropperMode}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        editingNoteId={editingNoteId}
        editingGroupId={editingGroupId}
        setEditingNoteId={setEditingNoteId}
        setEditingGroupId={setEditingGroupId}
        resetRotationSelected={resetRotationSelected}
        emitPickedColor={emitPickedColor}
      >
        <ReferenceFeedback pickedHex={pickedHex} statusToast={statusToast} />

        {!standalone && (
          <div
            onPointerDown={startWindowResize}
            title="Redimensionar janela"
            style={{
              position: 'absolute',
              right: 0,
              bottom: 0,
              width: 14,
              height: 14,
              cursor: 'nwse-resize',
              background: 'linear-gradient(135deg, transparent 50%, #555c6e 50%)',
              touchAction: 'none'
            }}
          />
        )}
      </ReferenceSurface>
    </ReferenceFrame>
  );
};

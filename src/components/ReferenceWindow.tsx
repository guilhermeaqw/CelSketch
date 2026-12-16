import { Connections, InkSurface } from './reference/BoardTools';
import { RefItemFrame } from './reference/RefItemFrame';
import { useBoardGestures } from './reference/useBoardGestures';
import { useReferenceWindowGestures } from './reference/useReferenceWindowGestures';
import { useReferenceImport } from './reference/useReferenceImport';
import { useReferenceSelection } from './reference/useReferenceSelection';
import { useReferenceViewport } from './reference/useReferenceViewport';
import './reference/Reference.css';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ImagePlus } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { useReferenceBoardSync } from './reference/useReferenceBoardSync';
import { useReferenceKeyboard } from './reference/useReferenceKeyboard';
import { ReferenceFeedback } from './reference/ReferenceFeedback';
import type { RefItem } from './reference/types';
import { createReferenceVideos } from './reference/referenceVideos';
import { RefToolbar } from './reference/RefToolbar';
import { RefGroupFrame } from './reference/RefGroupFrame';

export const ReferenceWindow: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
  const [embedded, setEmbedded] = useState(() => !window.harmonyAPI?.refOpenPopout);
  useEffect(() => {
    if (standalone || embedded) return;
    // The editor's existing toggle mounts this component for each open/restore request.
    let cancelled = false;
    queueMicrotask(async () => {
      if (cancelled) return;
      try {
        const result = await window.harmonyAPI?.refOpenPopout?.();
        if (cancelled) return;
        if (result?.ok) useHarmonyStore.setState({ referenceWindowOpen: false });
        else setEmbedded(true);
      } catch {
        if (!cancelled) setEmbedded(true);
      }
    });
    return () => { cancelled = true; };
  }, [standalone, embedded]);

  return standalone || embedded ? <ReferenceBoard standalone={standalone} /> : null;
};

const ReferenceBoard: React.FC<{ standalone: boolean }> = ({ standalone }) => {
  const referenceWindowOpen = useHarmonyStore((s) => s.referenceWindowOpen);
  const toggleReferenceWindow = useHarmonyStore((s) => s.toggleReferenceWindow);
  const projectName = useHarmonyStore((s) => s.projectName);
  const setActiveColor = useHarmonyStore((s) => s.setActiveColor);
  const pushRecentColor = useHarmonyStore((s) => s.pushRecentColor);

  const isVisible = standalone || referenceWindowOpen;

  const [winOpacity, setWinOpacity] = useState(1);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);

  const [boardTool,setBoardTool]=useState<'select'|'draw'|'connect'>('select');
  const [linkFrom,setLinkFrom]=useState<string|null>(null);
  function chooseTool(t:typeof boardTool){
    setEditingNoteId(null);setDropperMode(false);setLinkFrom(null);setBoardTool(t);
    if(t==='connect')showToast('Clique na origem e no destino. Repita para remover a seta.');
    if(t==='draw')showToast('Arraste para desenhar · Esc para selecionar');
  }
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);

  const [dropperMode, setDropperMode] = useState(false);
  const [pickedHex, setPickedHex] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDomFocused, setIsDomFocused] = useState(false);

  const isFocused = standalone || isHovered || isDomFocused;

  const boardRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickedTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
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

  const {
    items, setItems, groups, setGroups, grayscaleBoard, setGrayscaleBoard,
    boardVersion, boardZoom, boardPan, boardZoomRef, boardPanRef,
    setBoardZoom, setBoardPan, handlePopOutToMonitor
  } = useReferenceBoardSync(standalone, resetInteraction);
  useEffect(() => videos.sync(items), [videos, items]);

  const itemsRef = useRef(items);
  const groupsRef = useRef(groups);
  const selectedIdsRef = useRef(selectedIds);
  itemsRef.current = items;
  groupsRef.current = groups;
  selectedIdsRef.current = selectedIds;

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 1600);
  }, []);

  const emitPickedColor = useCallback(
    (hex: string) => {
      if (standalone) {
        window.harmonyAPI?.refPickColor?.(hex);
      } else {
        setActiveColor(hex);
        pushRecentColor(hex);
      }
      setPickedHex(hex);
      if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
      pickedTimerRef.current = window.setTimeout(() => setPickedHex(null), 1300);
    },
    [standalone, setActiveColor, pushRecentColor]
  );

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

  useEffect(() => {
    const onWinResize = () => {
      if (standalone) return;
      setWinPos((p) => ({
        x: Math.max(8, Math.min(Math.max(8, window.innerWidth - 160), p.x)),
        y: Math.max(32, Math.min(Math.max(32, window.innerHeight - 90), p.y))
      }));
    };
    window.addEventListener('resize', onWinResize);
    return () => {
      window.removeEventListener('resize', onWinResize);
      if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      activeCleanupRef.current?.();
    };
  }, [standalone]);

  const { getSpawnPos, fitAllItems, autoPackGrid } = useReferenceViewport({
    isVisible, boardRef, boardZoomRef, boardPanRef, setBoardZoom, setBoardPan,
    itemsRef, selectedIdsRef, setItems, showToast
  });

  const { readFiles, importDrop } = useReferenceImport({
    boardVersion, videos, getSpawnPos, showToast, setItems, setSelectedIds
  });

  const addTextNote = useCallback(
    (initialText = 'Nova nota de referência...\n(Duplo clique para editar)') => {
      setItems((prev) => {
        const pos = getSpawnPos(prev.length);
        const item: RefItem = {
          id: `ref-txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'text',
          text: initialText,
          noteColor: 'slate',
          fontSize: 13,
          x: pos.x,
          y: pos.y,
          w: 210,
          h: 110
        };
        setSelectedIds([item.id]);
        setEditingNoteId(item.id);
        return [...prev, item];
      });
    },
    [getSpawnPos]
  );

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
    const usedGroups = new Set(remaining.map(item => item.groupId).filter(Boolean));
    setItems(remaining);
    setGroups(prev => prev.filter(group => usedGroups.has(group.id)));
    setSelectedIds([]);
  }, [setItems, setGroups]);

  const cancelTool = useCallback(() => {
    setBoardTool('select');
    setLinkFrom(null);
    setDropperMode(false);
  }, []);
  const { rHeld, spaceHeld, stepSignal, togglePlaySignal } = useReferenceKeyboard({
    isVisible, standalone, isFocused, isDomFocused, itemsRef, selectedIdsRef,
    boardZoomRef, setBoardZoom, setSelectedIds, setDropperMode, cancelTool,
    deleteSelected, readFiles, addTextNote, fitAllItems, selection
  });

  const { marqueeBox, handleBoardPointerDown, startItemsDrag, startItemResize, startItemRotate } =
    useBoardGestures({
      itemsRef, selectedIdsRef, setItems, setSelectedIds, showToast, activeCleanupRef,
      boardRef, boardZoomRef, boardPanRef, setBoardPan, setEditingNoteId, setEditingGroupId,
      spaceHeld, rHeld, dropperMode
    });

  if (!isVisible) return null;

  const selectedSet = new Set(selectedIds);
  const selectedHasGrouped = items.some((it) => selectedSet.has(it.id) && it.groupId);
  const firstSelectedItem = selectedIds.length > 0 ? items.find((it) => it.id === selectedIds[0]) || null : null;
  const selectedRotation = firstSelectedItem ? firstSelectedItem.rotation || 0 : null;
  const singleSelectedText =
    selectedIds.length === 1 ? items.find((it) => it.id === selectedIds[0] && it.kind === 'text') || null : null;

  return (
    <div
      tabIndex={0}
      data-ref-window={isFocused ? 'active' : 'idle'}
      onPointerDownCapture={e => {
        if (e.button !== 2 || (e.target as Element).closest('.no-drag')) return;
        e.stopPropagation();
        startWindowDrag(e);
      }}
      onContextMenu={e => e.preventDefault()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsDomFocused(true)}
      onBlur={() => setIsDomFocused(false)}
      style={
        standalone
          ? {
              width: '100vw',
              height: '100vh',
              background: 'var(--bg-panel)',
              border: isDragOver ? '2px dashed #3a86ff' : '1px solid #2b303c',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              outline: 'none'
            }
          : {
              position: 'fixed',
              left: winPos.x,
              top: winPos.y,
              width: winSize.w,
              height: winSize.h,
              zIndex: 900,
              opacity: winOpacity,
              background: 'var(--bg-panel)',
              border: isDragOver ? '2px dashed #3a86ff' : '1px solid #3c4252',
              borderRadius: 8,
              boxShadow: '0 14px 38px rgba(0,0,0,0.68)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              outline: 'none'
            }
      }
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        void importDrop(e.dataTransfer);
      }}
    >
      <RefToolbar
        boardTool={boardTool}
        onBoardTool={chooseTool}
        onChecklist={()=>{
          chooseTool('select');
          const id=crypto.randomUUID();
          setItems(prev=>[...prev,{id,kind:'checklist',...getSpawnPos(prev.length),w:230,h:155,tasks:[{text:'',done:false}]}]);
          setSelectedIds([id]);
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

      {/* PureRef Infinite Canvas Board */}
      <div
        ref={boardRef}
        className="ref-board"
        data-grayscale={grayscaleBoard}
        onPointerDownCapture={e => {
          if(e.button===0&&boardTool==='connect'&&!spaceHeld){
            e.preventDefault();e.stopPropagation();
            const id=(e.target as Element).closest<HTMLElement>('[data-ref-item]')?.dataset.refItem;
            if(!id||linkFrom===id){setLinkFrom(null);setSelectedIds([]);return}
            if(!linkFrom){setLinkFrom(id);setSelectedIds([id]);return}
            setItems(prev=>prev.map(it=>it.id!==linkFrom?it:{...it,links:it.links?.includes(id)?it.links.filter(t=>t!==id):[...(it.links||[]),id]}));
            setLinkFrom(null);setSelectedIds([]);return;
          }
          if (e.button !== 1) return;
          e.stopPropagation();
          if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
          handleBoardPointerDown(e);
        }}
        onPointerDown={handleBoardPointerDown}
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          background: 'var(--bg-panel)',
          cursor: dropperMode ? 'crosshair' : rHeld ? 'alias' : spaceHeld ? 'grab' : 'default',
          touchAction: 'none'
        }}
      >
        {boardTool==='draw'&&!spaceHeld&&<InkSurface key={boardVersion.current} pan={boardPan} zoom={boardZoom}
          finish={it=>{setItems(p=>[...p,it]);setSelectedIds([])}}/>}
        {items.length === 0 && (
          <div className="ref-empty">
            <ImagePlus size={26} strokeWidth={1.5} />
            <strong>Arraste imagens, GIFs ou vídeos</strong>
            <span>Use Ctrl+V para colar ou clique em Adicionar.</span>
            <small>Espaço + arrastar para mover · F para enquadrar</small>
          </div>
        )}

        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `translate(${boardPan.x}px, ${boardPan.y}px) scale(${boardZoom})`,
            transformOrigin: '0 0'
          }}
        >
          <Connections items={items}/>
          {groups.map((grp) => {
            const members = items.filter((it) => it.groupId === grp.id);
            const allSelected = members.length > 0 && members.every((m) => selectedSet.has(m.id));
            return (
              <RefGroupFrame
                key={grp.id}
                group={grp}
                members={members}
                allSelected={allSelected}
                isEditing={editingGroupId === grp.id}
                onStartDrag={startItemsDrag}
                onSelectMembers={(memberIds, additive) =>
                  setSelectedIds(additive ? Array.from(new Set([...selectedIds, ...memberIds])) : memberIds)
                }
                onStartEdit={() => setEditingGroupId(grp.id)}
                onRename={(name) => setGroups((prev) => prev.map((g) => (g.id === grp.id ? { ...g, name } : g)))}
                onFinishEdit={() => setEditingGroupId(null)}
              />
            );
          })}

          {items.map((item) => (
            <RefItemFrame
              key={item.id}
              item={item}
              isSelected={selectedSet.has(item.id)}
              isEditingText={editingNoteId === item.id}
              dropperMode={dropperMode}
              onSampleColor={emitPickedColor}
              stepSignal={stepSignal}
              togglePlaySignal={togglePlaySignal}
              boardZoom={boardZoom}
              boardZoomRef={boardZoomRef}
              setItems={setItems}
              onFinishEditing={() => setEditingNoteId(null)}
              spaceHeld={spaceHeld}
              rHeld={rHeld}
              selectedIds={selectedIds}
              setSelectedIds={setSelectedIds}
              getGroupIds={group => items.filter(it => it.groupId === group).map(it => it.id)}
              setEditingNoteId={setEditingNoteId}
              startItemsDrag={startItemsDrag}
              startItemResize={startItemResize}
              startItemRotate={startItemRotate}
              resetRotationSelected={resetRotationSelected}
            />
          ))}
        </div>

        {marqueeBox && (
          <div
            style={{
              position: 'absolute',
              left: marqueeBox.x,
              top: marqueeBox.y,
              width: marqueeBox.w,
              height: marqueeBox.h,
              background: 'rgba(58, 134, 255, 0.16)',
              border: '1px solid rgba(96, 165, 250, 0.9)',
              borderRadius: 2,
              pointerEvents: 'none',
              zIndex: 40
            }}
          />
        )}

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
      </div>
    </div>
  );
};

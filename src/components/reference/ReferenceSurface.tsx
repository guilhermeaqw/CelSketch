import { annotate, eraseMarks } from './annotations';
import { ReferenceEraser } from './ReferenceEraser';
import React from 'react';
import { ImagePlus } from 'lucide-react';
import { Connections, InkSurface } from './BoardTools';
import { groupFrames, usedGroups } from './groupTree';
import { RefGroupFrame } from './RefGroupFrame';
import { RefItemFrame } from './RefItemFrame';
import type { useBoardGestures } from './useBoardGestures';
import type { useReferenceBoardSync } from './useReferenceBoardSync';
import type { useReferenceKeyboard } from './useReferenceKeyboard';

interface Props {
  children: React.ReactNode;
  board: Pick<ReturnType<typeof useReferenceBoardSync>,
    'items' | 'groups' | 'setItems' | 'setGroups' | 'boardVersion' |
    'boardPan' | 'boardZoom' | 'boardZoomRef' | 'grayscaleBoard'>;
  gestures: ReturnType<typeof useBoardGestures>;
  keyboard: ReturnType<typeof useReferenceKeyboard>;
  boardRef: React.RefObject<HTMLDivElement>;
  boardTool: 'select' | 'connect' | 'draw' | 'erase';
  linkFrom: string | null;
  setLinkFrom: (id: string | null) => void;
  dropperMode: boolean;
  selectedIds: string[];
  setSelectedIds: (ids: string[]) => void;
  editingGroupId: string | null;
  editingNoteId: string | null;
  setEditingGroupId: (id: string | null) => void;
  setEditingNoteId: (id: string | null) => void;
  resetRotationSelected: () => void;
  emitPickedColor: (hex: string) => void;
}

export function ReferenceSurface({
  children, board, gestures, keyboard, boardRef, boardTool, linkFrom, setLinkFrom,
  dropperMode, selectedIds, setSelectedIds, editingGroupId, editingNoteId,
  setEditingGroupId, setEditingNoteId, resetRotationSelected, emitPickedColor
}: Props) {
  const {
    items, groups, setItems, setGroups, boardVersion, boardPan, boardZoom, boardZoomRef, grayscaleBoard
  } = board;
  const { marqueeBox, handleBoardPointerDown, startItemsDrag, startItemResize, startItemRotate } = gestures;
  const { rHeld, spaceHeld, stepSignal, togglePlaySignal } = keyboard;
  const selectedSet = new Set(selectedIds);
  const eraseRef=React.useRef(items);
  eraseRef.current=items;

  function connect(id?: string) {
    if (id && id !== linkFrom) {
      if (!linkFrom) {
        setLinkFrom(id);
        setSelectedIds([id]);
        return;
      }
      setItems(prev => prev.map(item => {
        if (item.id !== linkFrom) return item;
        const links = item.links ?? [];
        return { ...item, links: links.includes(id) ? links.filter(target => target !== id) : [...links, id] };
      }));
    }
    setLinkFrom(null);
    setSelectedIds([]);
  }

  return (
    <div
      ref={boardRef}
      className="ref-board"
      data-grayscale={grayscaleBoard}
      onPointerDownCapture={e => {
        if (e.button === 0 && boardTool === 'connect' && !spaceHeld) {
          e.preventDefault();
          e.stopPropagation();
          connect((e.target as Element).closest<HTMLElement>('[data-ref-item]')?.dataset.refItem);
          return;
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
        finish={(it,points)=>{setItems(p=>annotate(p,points,it));setSelectedIds([])}}/>}
      {boardTool==='erase'&&!spaceHeld&&<ReferenceEraser key={boardVersion.current} pan={boardPan} zoom={boardZoom}
        erase={(points,r)=>{
          const previous = eraseRef.current;
          const next = eraseMarks(previous, points, r);
          if (next === previous) return;
          let clean = next;
          if (next.length !== previous.length) {
            const kept = new Set(next.map(item => item.id));
            clean = next.map(item => item.links ? {...item, links:item.links.filter(id => kept.has(id))} : item);
            setGroups(prev => usedGroups(prev, next));
            setSelectedIds(selectedIds.filter(id => kept.has(id)));
          }
          eraseRef.current = clean;
          setItems(clean);
        }}/>}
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
        {groupFrames(groups,items).map(({group:grp, members, box}) => {
          const allSelected = members.length > 0 && members.every((m) => selectedSet.has(m.id));
          return (
            <RefGroupFrame
              key={grp.id}
              group={grp}
              members={members}
              allSelected={allSelected}
              isEditing={editingGroupId === grp.id}
              box={box}
              target={gestures.dropId === grp.id}
              onColor={color => setGroups(prev => prev.map(g=>g.id===grp.id ? {...g,color} : g))}
              onStartDrag={(ids,e)=>startItemsDrag(ids,e,grp.id)}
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

      {children}
    </div>
  );
}

import { RotateCw } from 'lucide-react';
import { RefItemContent } from './RefItemContent';
import { mapClientToMediaUV, type RefItem } from './types';
import type { useBoardGestures } from './useBoardGestures';

type FrameProps = React.ComponentProps<typeof RefItemContent> &
  Pick<ReturnType<typeof useBoardGestures>, 'startItemsDrag' | 'startItemResize' | 'startItemRotate'> & {
    resetRotationSelected: () => void;
    spaceHeld: boolean;
    rHeld: boolean;
    boardZoomRef: React.MutableRefObject<number>;
    selectedIds: string[];
    setSelectedIds: (ids: string[]) => void;
    getGroupIds: (group: string) => string[];
    setEditingNoteId: (id: string) => void;
  };

export function RefItemFrame({
  item, isSelected: isSel, isEditingText, dropperMode, onSampleColor: emitPickedColor,
  spaceHeld, rHeld, boardZoomRef, selectedIds, setSelectedIds, getGroupIds, setEditingNoteId,
  startItemsDrag, startItemResize, startItemRotate, resetRotationSelected, ...contentProps
}: FrameProps) {
  const sampleFromRefImage = (item: RefItem, imgEl: HTMLImageElement, clientX: number, clientY: number) => {
    if (!imgEl.naturalWidth || !imgEl.naturalHeight) return;
    const z = boardZoomRef.current || 1;
    const uv = mapClientToMediaUV(
      imgEl,
      clientX,
      clientY,
      item.w * z,
      item.h * z,
      imgEl.naturalWidth,
      imgEl.naturalHeight,
      item.rotation || 0,
      Boolean(item.flipX)
    );
    if (!uv) return;
    const px = Math.max(0, Math.min(imgEl.naturalWidth - 1, Math.floor(uv.u * imgEl.naturalWidth)));
    const py = Math.max(0, Math.min(imgEl.naturalHeight - 1, Math.floor(uv.v * imgEl.naturalHeight)));
    const off = document.createElement('canvas');
    off.width = 1;
    off.height = 1;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(imgEl, px, py, 1, 1, 0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    if (d[3] < 10) return;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    emitPickedColor(`#${toHex(d[0])}${toHex(d[1])}${toHex(d[2])}`);
  };

  return (
    <div
      data-ref-item={item.id}
      data-flipx={item.flipX ? 'true' : 'false'}
      data-rotation={Math.round(item.rotation || 0)}
      onPointerDown={(e) => {
        if (spaceHeld) return; // let board handle Space+Drag pan
        if (item.kind === 'image' && (dropperMode || e.altKey)) {
          e.stopPropagation();
          const imgEl = e.currentTarget.querySelector('img');
          if (imgEl) sampleFromRefImage(item, imgEl, e.clientX, e.clientY);
          return;
        }
        if ((item.kind === 'gif' || item.kind === 'video') && (dropperMode || e.altKey)) return;
        if (isEditingText) {
          e.stopPropagation();
          return;
        }

        let nextDragIds: string[];
        if (e.shiftKey) {
          if (isSel) {
            setSelectedIds(selectedIds.filter((id) => id !== item.id));
            return;
          }
          nextDragIds = [...selectedIds, item.id];
          setSelectedIds(nextDragIds);
        } else if (isSel) {
          nextDragIds = selectedIds;
        } else if (item.groupId) {
          nextDragIds = getGroupIds(item.groupId);
          setSelectedIds(nextDragIds);
        } else {
          nextDragIds = [item.id];
          setSelectedIds(nextDragIds);
        }
        if (rHeld) {
          startItemRotate(item, e, nextDragIds);
        } else {
          startItemsDrag(nextDragIds, e);
        }
      }}
      onDoubleClick={(e) => {
        if (item.kind === 'text') {
          e.stopPropagation();
          setSelectedIds([item.id]);
          setEditingNoteId(item.id);
        }
      }}
      style={{
        position: 'absolute',
        left: item.x,
        top: item.y,
        width: item.w,
        height: item.h,
        transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
        transformOrigin: 'center center',
        outline: isSel ? '2px solid #3a86ff' : 'none',
        outlineOffset: 1,
        borderRadius: item.kind === 'text' ? 7 : 3,
        cursor: dropperMode ? 'crosshair' : rHeld ? 'alias' : isEditingText ? 'text' : 'move',
        touchAction: 'none',
        userSelect: isEditingText ? 'text' : 'none'
      }}
    >
      <RefItemContent
        item={item}
        isSelected={isSel}
        dropperMode={dropperMode}
        onSampleColor={emitPickedColor}
        {...contentProps}
        isEditingText={isEditingText}
      />

      {isSel && !dropperMode && !isEditingText && (
        <>
          {/* Top-Center Rotation Handle (drag to rotate freely, Shift = 15° snap, double-click = 0°) */}
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: -12,
              width: 1.5,
              height: 11,
              background: '#3a86ff',
              transform: 'translateX(-50%)',
              pointerEvents: 'none',
              zIndex: 5
            }}
          />
          <div
            data-ref-rotate-handle="true"
            onPointerDown={(e) => startItemRotate(item, e, isSel ? selectedIds : [item.id])}
            onDoubleClick={(e) => {
              e.stopPropagation();
              resetRotationSelected();
            }}
            title="Arraste para rotacionar (Shift = 15° • Duplo clique = 0°)"
            style={{
              position: 'absolute',
              left: '50%',
              top: -27,
              width: 18,
              height: 18,
              transform: 'translateX(-50%)',
              background: '#1f2937',
              border: '1.5px solid #60a5fa',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#e0f2fe',
              cursor: 'grab',
              touchAction: 'none',
              boxShadow: '0 2px 8px rgba(0,0,0,0.55)',
              zIndex: 6
            }}
          >
            <RotateCw size={10} />
          </div>
          <div
            onPointerDown={(e) => startItemResize(item, e)}
            title="Arraste para redimensionar"
            style={{
              position: 'absolute',
              right: -5,
              bottom: -5,
              width: 11,
              height: 11,
              background: '#3a86ff',
              border: '1.5px solid #fff',
              borderRadius: 2,
              cursor: 'nwse-resize',
              touchAction: 'none',
              zIndex: 5
            }}
          />
        </>
      )}
    </div>
  );
}

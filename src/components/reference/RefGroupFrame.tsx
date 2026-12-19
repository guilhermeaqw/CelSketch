import { groupHeader as headerH } from './layout';
import React from 'react';
import './RefGroupFrame.css';
import type { RefGroup, RefItem } from './types';

const palette = ['#94a3b8', '#739ad4', '#9382c9', '#cb879c', '#d7a369', '#79b599'];

export interface RefGroupFrameProps {
  group: RefGroup;
  box: {minX:number;minY:number;maxX:number;maxY:number};
  target: boolean;
  onColor: (color:string)=>void;
  members: RefItem[];
  allSelected: boolean;
  isEditing: boolean;
  onStartDrag: (memberIds: string[], e: React.PointerEvent) => void;
  onSelectMembers: (memberIds: string[], additive: boolean) => void;
  onStartEdit: () => void;
  onRename: (name: string) => void;
  onFinishEdit: () => void;
}

export const RefGroupFrame: React.FC<RefGroupFrameProps> = ({
  group, box, target, onColor,
  members,
  allSelected,
  isEditing,
  onStartDrag,
  onSelectMembers,
  onStartEdit,
  onRename,
  onFinishEdit
}) => {
  const paletteId = React.useId();
  const color = group.color;

  if (members.length === 0) return null;
  const {minX,minY,maxX,maxY} = box;
  const memberIds = members.map((m) => m.id);

  return (
    <div
      className="ref-group-frame"
      style={{
        left: minX,
        top: minY,
        width: maxX - minX,
        height: maxY - minY,
        outline: target ? '2px solid var(--accent)' : undefined,
        background: 'color-mix(in srgb, '+color+' '+(target ? 18 : 6)+'%, transparent)',
        borderColor: allSelected ? '#fff' : color
      }}
    >
      <div className="ref-group-frame__header" style={{ height: headerH }}>
        <input
          className="ref-group-frame__color"
          type="color"
          aria-label="Cor do grupo"
          title="Cor do grupo"
          list={paletteId}
          value={color}
          onChange={(e) => onColor(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <datalist id={paletteId}>
          {palette.map((shade) => <option key={shade} value={shade} />)}
        </datalist>
        {isEditing ? (
          <input
            className="ref-group-frame__name"
            aria-label="Nome do grupo"
            autoFocus
            value={group.name}
            onChange={(e) => onRename(e.target.value)}
            onBlur={onFinishEdit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' || e.key === 'Escape') onFinishEdit();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span
            className="ref-group-frame__title"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              onSelectMembers(memberIds, e.shiftKey);
              onStartDrag(memberIds, e);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onStartEdit();
            }}
          >
            {group.name} ({members.length})
          </span>
        )}
      </div>
    </div>
  );
};

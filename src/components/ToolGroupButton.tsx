import { canEditStrokes } from '../store/slices/celAndStrokeSlice';
import { magicStrokeUpdates } from './canvas/magicStroke';
import { useToolFlyout } from './useToolFlyout';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Wand } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { type ToolId } from '../types/harmony';
import { formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';
import { type ToolItem, TOOL_SHORTCUT_ACTION } from './toolGroups';

interface ToolGroupButtonProps {
  groupId: string;
  groupTitle: string;
  tools: ToolItem[];
  activeTool: ToolId;
  lastTool: ToolId;
  isOpen: boolean;
  onOpen: (groupId: string, rect: DOMRect) => void;
  onScheduleClose: () => void;
  onCancelClose: () => void;
  onClose: () => void;
  flyoutPos: { left: number; top: number } | null;
  onSelect: (id: ToolId) => void;
  onAssign: (action: ShortcutActionId) => void;
  getToolShortcut: (id: ToolId, fallback: string) => string;
}

export const ToolGroupButton: React.FC<ToolGroupButtonProps> = ({
  groupId,
  groupTitle,
  tools,
  activeTool,
  lastTool,
  isOpen,
  onOpen,
  onScheduleClose,
  onCancelClose,
  onClose,
  flyoutPos,
  onSelect,
  onAssign,
  getToolShortcut
}) => {
  const { triggerRef, flyoutRef, triggerOpen, onTriggerKeyDown, onFlyoutKeyDown } =
    useToolFlyout(flyoutPos, rect => onOpen(groupId, rect), onClose);
  const isGroupActive = tools.some((t) => t.id === activeTool);
  const currentObj = tools.find((t) => t.id === (isGroupActive ? activeTool : lastTool)) || tools[0];

  return (
    <div
      ref={triggerRef}
      data-tool-group={groupId}
      onMouseEnter={triggerOpen}
      onMouseLeave={onScheduleClose}
    >
      <button
        aria-pressed={isGroupActive}
        aria-expanded={isOpen}
        aria-controls={isOpen ? 'tools-' + groupId : undefined}
        onKeyDown={onTriggerKeyDown}
        className={`tool-btn ${isGroupActive ? 'active' : ''}`}
        onClick={() => {
          if (isGroupActive && !isOpen) {
            triggerOpen();
          } else {
            onSelect(currentObj.id);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          triggerOpen();
        }}
        title={`${currentObj.label} (${getToolShortcut(currentObj.id, currentObj.shortcut)} • Grupo ${groupTitle} — passe o mouse ou clique direito)`}
      >
        {currentObj.icon}
      </button>

      {isOpen &&
        flyoutPos &&
        createPortal(
          <div
            ref={flyoutRef}
            data-tools-flyout={groupId}
            onMouseEnter={onCancelClose}
            onMouseLeave={onScheduleClose}
            id={'tools-' + groupId}
            className="tools-flyout"
            role="group"
            aria-label={groupTitle}
            style={{ left: flyoutPos.left, top: flyoutPos.top }}
            onKeyDown={onFlyoutKeyDown}
          >
            <div className="tools-flyout-title">{groupTitle}</div>
            {tools.map((st) => {
              const action = TOOL_SHORTCUT_ACTION[st.id];
              return (
                <button
                  key={st.id}
                  data-shortcut-action={action}
                  title={st.label + ' (' + getToolShortcut(st.id, st.shortcut) + ')' + (action ? ' · Clique direito para atribuir atalho' : '')}
                  onContextMenu={action ? event => {
                    event.preventDefault();
                    event.stopPropagation();
                    triggerRef.current?.querySelector('button')?.focus();
                    onAssign(action);
                  } : undefined}
                  data-current={currentObj.id === st.id ? '' : undefined}
                  aria-pressed={activeTool === st.id}
                  onClick={(event) => {
                    onSelect(st.id);
                    if (event.detail === 0) triggerRef.current?.querySelector('button')?.focus();
                    onClose();
                  }}
                >
                  {st.icon}
                  <span>{st.label}</span>
                  <kbd>{getToolShortcut(st.id, st.shortcut)}</kbd>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};

export function MagicStrokeButton() {
  const shortcut=useHarmonyStore(s=>formatShortcutLabel(s.customShortcuts.magic_stroke));
  const enabled = useHarmonyStore(s => {
    const layer = s.layers.find(l => l.id === s.activeLayerId);
    if (s.isPlaying || !canEditStrokes(layer)) return false;
    const strokes = layer.frames[s.currentFrame];
    const last = strokes?.[strokes.length - 1];
    return !!last && last.artLayer === s.activeArtLayer &&
      (last.tool === 'brush' || last.tool === 'pencil') && last.points.length >= 3;
  });
  const apply = () => {
    const s = useHarmonyStore.getState();
    const layer = s.layers.find(l => l.id === s.activeLayerId);
    if (s.isPlaying || !canEditStrokes(layer)) return;
    const changes = magicStrokeUpdates(layer.frames[s.currentFrame] ?? [], s.activeArtLayer);
    if (changes.length) s.replaceStrokes(changes);
  };
  useEffect(()=>{
    window.addEventListener('celsketch:magic-stroke',apply);
    return ()=>window.removeEventListener('celsketch:magic-stroke',apply);
  },[]);
  return (
    <button type="button" className="tool-btn" aria-disabled={!enabled} onClick={apply}
      aria-label="Traço mágico" title={'Traço mágico ('+shortcut+') · Endireitar ou suavizar o último traço de pincel ou lápis'}>
      <Wand size={16} />
    </button>
  );
}

import './ToolsBar.css';
import { useCommandKeys } from './commandKeys';
import { shapeKeys } from './toolShortcutConflict';
import { ToolShortcutDialog } from './ToolShortcutDialog';
import { ToolRail } from './ToolRail';
import { DrawingGuides } from './DrawingGuides';
import React, { useEffect, useRef, useState } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { type ToolId } from '../types/harmony';
import { formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';
import { type ToolItem, TOOL_SHORTCUT_ACTION, SELECTION_TOOLS, FILL_TOOLS, SHAPE_TOOLS, MAGIC_WAND, DRAW_TOOLS, UTILITY_TOOLS } from './toolGroups';
import { ToolGroupButton, MagicStrokeButton } from './ToolGroupButton';

export const ToolsBar: React.FC = () => {
  const activeTool = useHarmonyStore((s) => s.activeTool);
  const lastSelectionTool = useHarmonyStore((s) => s.lastSelectionTool);
  const lastFillTool = useHarmonyStore((s) => s.lastFillTool);
  const setTool = useHarmonyStore((s) => s.setTool);
  const customShortcuts = useHarmonyStore((s) => s.customShortcuts);
  const [openFlyout, setOpenFlyout] = useState<{ groupId: string; left: number; top: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [assigning, setAssigning] = useState<ShortcutActionId | null>(null);

  const commandKeys = useCommandKeys(s => s.keys);
  const getToolShortcut = (toolId: ToolId, fallback: string) => {
    const actionId = TOOL_SHORTCUT_ACTION[toolId];
    if (actionId) return formatShortcutLabel(customShortcuts[actionId]) || 'Sem atalho';
    if (toolId === 'polygon' || toolId === 'star' || toolId === 'arrow') {
      const key = shapeKeys[toolId];
      if (Object.values(commandKeys).includes(key) || Object.values(customShortcuts).includes(key)) return 'Sem atalho';
    }
    return fallback;
  };

  const cancelClose = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleOpenFlyout = (groupId: string, rect: DOMRect) => {
    if (assigning) return;
    cancelClose();
    const menuWidth = 304;
    const left =
      rect.right + 4 + menuWidth > window.innerWidth ? Math.max(8, rect.left - menuWidth - 4) : rect.right + 4;
    const top = rect.top;
    setOpenFlyout({ groupId, left, top: Math.max(8, top) });
  };

  const scheduleCloseFlyout = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      if (!document.activeElement?.matches('[data-tools-flyout] button:focus-visible')) setOpenFlyout(null);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    return () => cancelClose();
  }, []);

  useEffect(() => {
    if (!openFlyout) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.closest('[data-tool-group]') || target.closest('[data-tools-flyout]'))) return;
      setOpenFlyout(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof Element && e.target.closest('[data-tools-flyout]'))) setOpenFlyout(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openFlyout]);

  const assign = (action: ShortcutActionId) => {
    cancelClose();
    setOpenFlyout(null);
    setAssigning(action);
  };
  const renderTool = (t: ToolItem) => (
    <button
      key={t.id}
      data-shortcut-action={TOOL_SHORTCUT_ACTION[t.id]}
      onContextMenu={event => {
        const action = TOOL_SHORTCUT_ACTION[t.id];
        if (!action) return;
        event.preventDefault();
        event.stopPropagation();
        assign(action);
      }}
      aria-pressed={activeTool === t.id}
      className={activeTool === t.id ? 'tool-btn active' : 'tool-btn'}
      onClick={() => setTool(t.id)}
      title={t.label + ' (' + getToolShortcut(t.id, t.shortcut) + ') · Clique direito para atribuir atalho'}
    >
      {t.icon}
    </button>
  );

  return (
    <ToolRail activeTool={activeTool}>
      {assigning && <ToolShortcutDialog action={assigning} close={() => setAssigning(null)} />}
      <div className="tools-section" role="group" aria-label="Seleção">
        <ToolGroupButton
          groupId="selection"
          onAssign={assign}
          groupTitle="Seleção"
          tools={SELECTION_TOOLS}
          activeTool={activeTool}
          lastTool={lastSelectionTool}
          isOpen={openFlyout?.groupId === 'selection'}
          flyoutPos={openFlyout?.groupId === 'selection' ? openFlyout : null}
          onOpen={handleOpenFlyout}
          onScheduleClose={scheduleCloseFlyout}
          onCancelClose={cancelClose}
          onClose={() => setOpenFlyout(null)}
          onSelect={setTool}
          getToolShortcut={getToolShortcut}
        />

        {renderTool(MAGIC_WAND)}
      </div>
      <div className="tools-section" role="group" aria-label="Desenho">
        {DRAW_TOOLS.map(renderTool)}
        <MagicStrokeButton />
      </div>
      <div className="tools-section" role="group" aria-label="Cor, formas e texto">
        <ToolGroupButton
          groupId="fill"
          onAssign={assign}
          groupTitle="Preenchimento"
          tools={FILL_TOOLS}
          activeTool={activeTool}
          lastTool={lastFillTool}
          isOpen={openFlyout?.groupId === 'fill'}
          flyoutPos={openFlyout?.groupId === 'fill' ? openFlyout : null}
          onOpen={handleOpenFlyout}
          onScheduleClose={scheduleCloseFlyout}
          onCancelClose={cancelClose}
          onClose={() => setOpenFlyout(null)}
          onSelect={setTool}
          getToolShortcut={getToolShortcut}
        />

        <ToolGroupButton
          groupId="shapes"
          onAssign={assign}
          groupTitle="Formas"
          tools={SHAPE_TOOLS}
          activeTool={activeTool}
          lastTool="line"
          isOpen={openFlyout?.groupId === 'shapes'}
          flyoutPos={openFlyout?.groupId === 'shapes' ? openFlyout : null}
          onOpen={handleOpenFlyout}
          onScheduleClose={scheduleCloseFlyout}
          onCancelClose={cancelClose}
          onClose={() => setOpenFlyout(null)}
          onSelect={setTool}
          getToolShortcut={getToolShortcut}
        />

        {UTILITY_TOOLS.slice(0, 2).map(renderTool)}
      </div>
      <DrawingGuides
        position={openFlyout?.groupId === 'perspective' ? openFlyout : null}
        open={rect => handleOpenFlyout('perspective', rect)}
        cancelClose={cancelClose}
        scheduleClose={scheduleCloseFlyout}
        close={() => setOpenFlyout(null)}
      />
      <div className="tools-section" role="group" aria-label="Navegação">
        {UTILITY_TOOLS.slice(2).map(renderTool)}
      </div>
    </ToolRail>
  );
};

import './ToolsBar.css';
import { canEditStrokes } from '../store/slices/celAndStrokeSlice';
import { magicStrokeUpdates } from './canvas/magicStroke';
import { useCommandKeys } from './commandKeys';
import { shapeKeys } from './toolShortcutConflict';
import { ToolShortcutDialog } from './ToolShortcutDialog';
import { useMenuBounds } from './useMenuBounds';
import { ToolRail } from './ToolRail';
import { DrawingGuides } from './DrawingGuides';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Lasso,
  Pentagon,
  Hexagon,
  Star,
  ArrowUpRight,
  SquareDashed,
  CircleDashed,
  Paintbrush,
  Pencil,
  Eraser,
  PaintBucket,
  Minus,
  Square,
  Circle,
  Pipette,
  Hand,
  ZoomIn,
  Wand2,
  Wand,
  Waves,
  Type,
  Contrast,
  Sparkles
} from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { ToolId } from '../types/harmony';
import { formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';

interface ToolItem {
  id: ToolId;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

const TOOL_SHORTCUT_ACTION: Partial<Record<ToolId, ShortcutActionId>> = {
  lasso: 'tool_lasso',
  magicwand: 'tool_magicwand',
  brush: 'tool_brush',
  pencil: 'tool_pencil',
  eraser: 'tool_eraser',
  liquify: 'tool_liquify',
  paint: 'tool_paint',
  enclosefill: 'tool_enclosefill',
  gradient: 'tool_gradient',
  line: 'tool_line',
  rectangle: 'tool_rectangle',
  ellipse: 'tool_ellipse',
  text: 'tool_text',
  eyedropper: 'tool_eyedropper',
  hand: 'tool_hand',
  zoom: 'tool_zoom'
};

const SELECTION_TOOLS: ToolItem[] = [
  { id: 'lasso', label: 'Laço Livre (Alt = Poligonal)', shortcut: 'A', icon: <Lasso size={16} /> },
  { id: 'polylasso', label: 'Laço Poligonal', shortcut: 'Shift+Q', icon: <Pentagon size={15} /> },
  { id: 'lassofill', label: 'Laço Fill (Preencher)', shortcut: 'Shift+G', icon: <PaintBucket size={15} /> },
  {
    id: 'polylassofill',
    label: 'Laço Poligonal Fill',
    shortcut: 'Alt+G',
    icon: <Pentagon size={15} style={{ fill: 'currentColor', fillOpacity: 0.4 }} />
  },
  { id: 'rectselect', label: 'Seleção Retangular', shortcut: 'M', icon: <SquareDashed size={16} /> },
  { id: 'ellipseselect', label: 'Seleção Elipse', shortcut: 'Shift+M', icon: <CircleDashed size={16} /> }
];

const FILL_TOOLS: ToolItem[] = [
  { id: 'paint', label: 'Balde de Tinta', shortcut: 'G', icon: <PaintBucket size={16} /> },
  { id: 'enclosefill', label: 'Preenchimento Inteligente', shortcut: 'Shift+F', icon: <Sparkles size={15} /> },
  { id: 'gradient', label: 'Degradê (Gradiente)', shortcut: 'K', icon: <Contrast size={16} /> }
];

const SHAPE_TOOLS: ToolItem[] = [
  { id: 'line', label: 'Linha (Shift = 45°)', shortcut: 'L', icon: <Minus size={16} style={{ transform: 'rotate(-45deg)' }} /> },
  { id: 'rectangle', label: 'Retângulo (Shift = Quadrado)', shortcut: 'U', icon: <Square size={15} /> },
  { id: 'ellipse', label: 'Elipse (Shift = Círculo)', shortcut: 'O', icon: <Circle size={15} /> },
  { id: 'polygon', label: 'Polígono (Triângulo / Hexágono)', shortcut: formatShortcutLabel(shapeKeys.polygon), icon: <Hexagon size={15} /> },
  { id: 'star', label: 'Estrela', shortcut: formatShortcutLabel(shapeKeys.star), icon: <Star size={15} /> },
  { id: 'arrow', label: 'Seta (Direção / Storyboard)', shortcut: formatShortcutLabel(shapeKeys.arrow), icon: <ArrowUpRight size={16} /> }
];

const MAGIC_WAND: ToolItem = { id: 'magicwand', label: 'Varinha Mágica', shortcut: 'W', icon: <Wand2 size={16} /> };

const DRAW_TOOLS: ToolItem[] = [
  { id: 'brush', label: 'Pincel (Brush)', shortcut: 'B', icon: <Paintbrush size={16} /> },
  { id: 'pencil', label: 'Lápis (Pencil)', shortcut: 'P', icon: <Pencil size={16} /> },
  { id: 'eraser', label: 'Borracha (Eraser)', shortcut: 'E', icon: <Eraser size={16} /> },
  { id: 'liquify', label: 'Liquify (Deformar)', shortcut: 'J', icon: <Waves size={16} /> }
];

const UTILITY_TOOLS: ToolItem[] = [
  { id: 'text', label: 'Texto (Fontes do PC)', shortcut: 'T', icon: <Type size={16} /> },
  { id: 'eyedropper', label: 'Conta-gotas (Dropper)', shortcut: 'I', icon: <Pipette size={16} /> },
  { id: 'hand', label: 'Mão (Pan)', shortcut: 'H', icon: <Hand size={16} /> },
  { id: 'zoom', label: 'Zoom', shortcut: 'Z', icon: <ZoomIn size={16} /> }
];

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

const ToolGroupButton: React.FC<ToolGroupButtonProps> = ({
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
  const flyoutRef = useMenuBounds(flyoutPos?.left, flyoutPos?.top);
  const triggerRef = useRef<HTMLDivElement>(null);
  const isGroupActive = tools.some((t) => t.id === activeTool);
  const currentObj = tools.find((t) => t.id === (isGroupActive ? activeTool : lastTool)) || tools[0];

  const focusOnOpen = useRef(false);
  React.useLayoutEffect(() => {
    if (isOpen && focusOnOpen.current) {
      focusOnOpen.current = false;
      flyoutRef.current?.querySelector<HTMLButtonElement>('button[data-current]')?.focus();
    }
  }, [isOpen, flyoutRef]);

  const triggerOpen = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) onOpen(groupId, rect);
  };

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
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          event.stopPropagation();
          if (isOpen) flyoutRef.current?.querySelector<HTMLButtonElement>('button[data-current]')?.focus();
          else {
            focusOnOpen.current = true;
            triggerOpen();
          }
        }}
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
            onKeyDown={(event) => {
              if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'Tab', 'Escape'].includes(event.key)) return;
              event.stopPropagation();
              if (event.key !== 'Tab') event.preventDefault();
              if (event.key === 'ArrowLeft' || event.key === 'Tab' || event.key === 'Escape') {
                triggerRef.current?.querySelector('button')?.focus();
                onClose();
                return;
              }
              const items = Array.from(event.currentTarget.querySelectorAll('button'));
              const index = items.indexOf(event.target as HTMLButtonElement);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              items[(index + step + items.length) % items.length].focus();
            }}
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

function MagicStrokeButton() {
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

import { ToolRail } from './ToolRail';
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
  { id: 'lasso', label: 'Laço Livre (Alt = Poligonal)', shortcut: 'Q', icon: <Lasso size={16} /> },
  { id: 'polylasso', label: 'Laço Poligonal', shortcut: 'Shift+Q', icon: <Pentagon size={15} /> },
  { id: 'lassofill', label: 'Laço Fill (Preencher)', shortcut: 'Shift+G', icon: <PaintBucket size={15} /> },
  {
    id: 'polylassofill',
    label: 'Laço Poligonal Fill',
    shortcut: 'Alt+G',
    icon: <Pentagon size={15} style={{ fill: 'rgba(58,134,255,0.45)' }} />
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
  { id: 'polygon', label: 'Polígono (Triângulo / Hexágono)', shortcut: 'Formas', icon: <Hexagon size={15} /> },
  { id: 'star', label: 'Estrela', shortcut: 'Formas', icon: <Star size={15} /> },
  { id: 'arrow', label: 'Seta (Direção / Storyboard)', shortcut: 'Formas', icon: <ArrowUpRight size={16} /> }
];

const DRAW_TOOLS: ToolItem[] = [
  { id: 'magicwand', label: 'Varinha Mágica', shortcut: 'W', icon: <Wand2 size={16} /> },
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
  getToolShortcut
}) => {
  const triggerRef = useRef<HTMLDivElement>(null);
  const isGroupActive = tools.some((t) => t.id === activeTool);
  const currentObj = tools.find((t) => t.id === (isGroupActive ? activeTool : lastTool)) || tools[0];

  const triggerOpen = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) onOpen(groupId, rect);
  };

  return (
    <div
      ref={triggerRef}
      data-tool-group={groupId}
      style={{ position: 'relative' }}
      onMouseEnter={triggerOpen}
      onMouseLeave={onScheduleClose}
    >
      <button
        aria-pressed={isGroupActive}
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
        <span
          style={{
            position: 'absolute',
            right: 2,
            bottom: 2,
            width: 0,
            height: 0,
            borderLeft: '4px solid transparent',
            borderBottom: '4px solid #aaa'
          }}
        />
      </button>

      {isOpen &&
        flyoutPos &&
        createPortal(
          <div
            data-tools-flyout={groupId}
            onMouseEnter={onCancelClose}
            onMouseLeave={onScheduleClose}
            style={{
              position: 'fixed',
              left: flyoutPos.left,
              top: flyoutPos.top,
              background: '#2b2b2b',
              border: '1px solid #4a4a4a',
              borderRadius: 5,
              padding: 4,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              boxShadow: '0 8px 24px rgba(0,0,0,0.68)',
              zIndex: 9999,
              minWidth: 220
            }}
          >
            <div
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#8e96a3',
                padding: '2px 8px 3px',
                borderBottom: '1px solid #3a3a3a',
                marginBottom: 2
              }}
            >
              {groupTitle}
            </div>
            {tools.map((st) => (
              <button
                key={st.id}
                onClick={() => {
                  onSelect(st.id);
                  onClose();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 3,
                  border: 'none',
                  cursor: 'pointer',
                  background: activeTool === st.id ? '#2f5fa8' : 'transparent',
                  color: '#eee',
                  fontSize: 11.5,
                  textAlign: 'left'
                }}
              >
                {st.icon}
                <span style={{ flex: 1 }}>{st.label}</span>
                <span style={{ fontSize: 10, color: '#9ca3af', fontFamily: 'monospace' }}>
                  {getToolShortcut(st.id, st.shortcut)}
                </span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};

export const ToolsBar: React.FC = () => {
  const activeTool = useHarmonyStore((s) => s.activeTool);
  const lastSelectionTool = useHarmonyStore((s) => s.lastSelectionTool);
  const lastFillTool = useHarmonyStore((s) => s.lastFillTool);
  const lastShapeTool = useHarmonyStore((s) => s.lastShapeTool);
  const setTool = useHarmonyStore((s) => s.setTool);
  const customShortcuts = useHarmonyStore((s) => s.customShortcuts);
  const [openFlyout, setOpenFlyout] = useState<{ groupId: string; left: number; top: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const getToolShortcut = (toolId: ToolId, fallback: string) => {
    const actionId = TOOL_SHORTCUT_ACTION[toolId];
    return actionId ? formatShortcutLabel(customShortcuts[actionId]) : fallback;
  };

  const cancelClose = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleOpenFlyout = (groupId: string, rect: DOMRect) => {
    cancelClose();
    const menuWidth = 225;
    const estHeight = groupId === 'fill' ? 110 : 250;
    const left =
      rect.right + 4 + menuWidth > window.innerWidth ? Math.max(8, rect.left - menuWidth - 4) : rect.right + 4;
    const top = Math.min(rect.top, window.innerHeight - estHeight);
    setOpenFlyout({ groupId, left, top: Math.max(8, top) });
  };

  const scheduleCloseFlyout = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenFlyout(null);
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
      if (e.key === 'Escape') setOpenFlyout(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openFlyout]);

  return (
    <ToolRail activeTool={activeTool}>
      {/* 1. Seleção (Agrupado) */}
      <ToolGroupButton
        groupId="selection"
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

      {/* 2. Desenho & Edição Rápida */}
      {DRAW_TOOLS.map((t) => (
        <button
          key={t.id}
          aria-pressed={activeTool === t.id}
          className={`tool-btn ${activeTool === t.id ? 'active' : ''}`}
          onClick={() => setTool(t.id)}
          title={`${t.label} (${getToolShortcut(t.id, t.shortcut)})`}
        >
          {t.icon}
        </button>
      ))}

      {/* 3. Preenchimento (Balde + Degradê agrupados) */}
      <ToolGroupButton
        groupId="fill"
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

      {/* 4. Formas Geométricas (Linha, Retângulo, Elipse, Polígono, Estrela, Seta agrupados) */}
      <ToolGroupButton
        groupId="shapes"
        groupTitle="Formas"
        tools={SHAPE_TOOLS}
        activeTool={activeTool}
        lastTool={lastShapeTool}
        isOpen={openFlyout?.groupId === 'shapes'}
        flyoutPos={openFlyout?.groupId === 'shapes' ? openFlyout : null}
        onOpen={handleOpenFlyout}
        onScheduleClose={scheduleCloseFlyout}
        onCancelClose={cancelClose}
        onClose={() => setOpenFlyout(null)}
        onSelect={setTool}
        getToolShortcut={getToolShortcut}
      />

      {/* 5. Utilidades */}
      {UTILITY_TOOLS.map((t) => (
        <button
          key={t.id}
          aria-pressed={activeTool === t.id}
          className={`tool-btn ${activeTool === t.id ? 'active' : ''}`}
          onClick={() => setTool(t.id)}
          title={`${t.label} (${getToolShortcut(t.id, t.shortcut)})`}
        >
          {t.icon}
        </button>
      ))}
    </ToolRail>
  );
};

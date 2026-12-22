import { shapeKeys } from './toolShortcutConflict';
import React from 'react';
import { Spline, Lasso, Pentagon, Hexagon, Star, ArrowUpRight, SquareDashed, CircleDashed, Paintbrush, Pencil, Eraser, PaintBucket, Minus, Square, Circle, Pipette, Hand, ZoomIn, Wand2, Waves, Type, Contrast, Sparkles } from 'lucide-react';
import { type ToolId } from '../types/harmony';
import { formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';

export interface ToolItem {
  id: ToolId;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

export const TOOL_SHORTCUT_ACTION: Partial<Record<ToolId, ShortcutActionId>> = {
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

export const SELECTION_TOOLS: ToolItem[] = [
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

export const FILL_TOOLS: ToolItem[] = [
  { id: 'paint', label: 'Balde de Tinta', shortcut: 'G', icon: <PaintBucket size={16} /> },
  { id: 'enclosefill', label: 'Preenchimento Inteligente', shortcut: 'Shift+F', icon: <Sparkles size={15} /> },
  { id: 'gradient', label: 'Degradê (Gradiente)', shortcut: 'K', icon: <Contrast size={16} /> }
];

export const SHAPE_TOOLS: ToolItem[] = [
  { id: 'line', label: 'Linha (Shift = 45°)', shortcut: 'L', icon: <Minus size={16} style={{ transform: 'rotate(-45deg)' }} /> },
  { id: 'rectangle', label: 'Retângulo (Shift = Quadrado)', shortcut: 'U', icon: <Square size={15} /> },
  { id: 'curve', label: 'Curva Bézier', shortcut: '', icon: <Spline size={15} /> },
  { id: 'ellipse', label: 'Elipse (Shift = Círculo)', shortcut: 'O', icon: <Circle size={15} /> },
  { id: 'polygon', label: 'Polígono (Triângulo / Hexágono)', shortcut: formatShortcutLabel(shapeKeys.polygon), icon: <Hexagon size={15} /> },
  { id: 'star', label: 'Estrela', shortcut: formatShortcutLabel(shapeKeys.star), icon: <Star size={15} /> },
  { id: 'arrow', label: 'Seta (Direção / Storyboard)', shortcut: formatShortcutLabel(shapeKeys.arrow), icon: <ArrowUpRight size={16} /> }
];

export const MAGIC_WAND: ToolItem = { id: 'magicwand', label: 'Varinha Mágica', shortcut: 'W', icon: <Wand2 size={16} /> };

export const DRAW_TOOLS: ToolItem[] = [
  { id: 'brush', label: 'Pincel (Brush)', shortcut: 'B', icon: <Paintbrush size={16} /> },
  { id: 'pencil', label: 'Lápis (Pencil)', shortcut: 'P', icon: <Pencil size={16} /> },
  { id: 'eraser', label: 'Borracha (Eraser)', shortcut: 'E', icon: <Eraser size={16} /> },
  { id: 'liquify', label: 'Liquify (Deformar)', shortcut: 'J', icon: <Waves size={16} /> }
];

export const UTILITY_TOOLS: ToolItem[] = [
  { id: 'text', label: 'Texto (Fontes do PC)', shortcut: 'T', icon: <Type size={16} /> },
  { id: 'eyedropper', label: 'Conta-gotas (Dropper)', shortcut: 'I', icon: <Pipette size={16} /> },
  { id: 'hand', label: 'Mão (Pan)', shortcut: 'H', icon: <Hand size={16} /> },
  { id: 'zoom', label: 'Zoom', shortcut: 'Z', icon: <ZoomIn size={16} /> }
];

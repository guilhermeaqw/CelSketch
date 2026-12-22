import { PAINT_BRUSHES, BLUR_BRUSHES, brushLabel } from './brushCatalog.ts';
import {
  Paintbrush, Pencil, Eraser, PaintBucket, Pipette, Hand, ZoomIn, Lasso, Wand2, Waves,
  Minus, Square, Circle, Pentagon, Star, MoveUpRight, Type, Blend, ScanLine, Spline, SquareDashed, CircleDashed,
  Undo2, Redo2, Plus, Play, Layers, Copy, ChevronLeft, ChevronRight, FlipHorizontal2, Contrast
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EditorCommand } from '../commands/editorCommands';
import type { ToolId } from '../types/harmony';

type Action = EditorCommand & { label: string; icon: LucideIcon };
function tool(id: ToolId, label: string, icon: LucideIcon): Action {
  return { kind: 'tool', id, label, icon };
}
export const wheelActions: Action[] = [
  tool('brush','Pincel',Paintbrush), tool('pencil','Lápis',Pencil), tool('eraser','Borracha',Eraser),
  tool('paint','Balde',PaintBucket), tool('eyedropper','Conta-gotas',Pipette), tool('lasso','Laço',Lasso),
  tool('hand','Mão',Hand), tool('zoom','Zoom',ZoomIn), tool('enclosefill','Fechar e preencher',ScanLine),
  tool('magicwand','Varinha',Wand2), tool('liquify','Deformar',Waves), tool('gradient','Degradê',Blend),
  tool('line','Linha',Minus), tool('curve','Curva Bézier',Spline), tool('rectangle','Retângulo',Square), tool('ellipse','Elipse',Circle),
  tool('polygon','Polígono',Pentagon), tool('star','Estrela',Star), tool('arrow','Seta',MoveUpRight),
  tool('text','Texto',Type), tool('polylasso','Laço poligonal',Spline),
  tool('lassofill','Laço de preenchimento',PaintBucket), tool('polylassofill','Laço poligonal de preenchimento',Pentagon),
  tool('rectselect','Seleção retangular',SquareDashed), tool('ellipseselect','Seleção elíptica',CircleDashed),
  { kind: 'action', id: 'undo', label: 'Desfazer', icon: Undo2 },
  { kind: 'action', id: 'redo', label: 'Refazer', icon: Redo2 },
  { kind: 'action', id: 'layer', label: 'Nova camada', icon: Plus },
  { kind: 'action', id: 'play', label: 'Reproduzir / pausar', icon: Play },
  { kind: 'action', id: 'onion', label: 'Onion skin', icon: Layers },
  { kind: 'action', id: 'duplicate', label: 'Duplicar quadro', icon: Copy },
  { kind: 'action', id: 'prev', label: 'Quadro anterior', icon: ChevronLeft },
  { kind: 'action', id: 'next', label: 'Próximo quadro', icon: ChevronRight },
  { kind: 'action', id: 'swap', label: 'Trocar cores', icon: FlipHorizontal2 },
  { kind: 'action', id: 'values', label: 'Conferir valores', icon: Contrast },
  ...[...PAINT_BRUSHES,...BLUR_BRUSHES].map(({id,label}):Action=>({kind:"preset",id,label:"Pincel · "+label,icon:Paintbrush}))
];
export const wheelCatalog = new Map<string, Action>(wheelActions.map(item => [item.id,item]));
// Resolve saved slots without offering the retired brush in the picker.
wheelCatalog.set('blur_soft', {kind:'preset',id:'blur_soft',label:'Pincel · '+brushLabel('blur_soft'),icon:Paintbrush});
export interface Wheel { id: string; name: string; items: string[] }
const defaults: Wheel[] = [
  {id:'drawing',name:'Desenho',items:['brush','eraser','eyedropper','paint','undo','lasso','hand','pencil']},
  {id:'animation',name:'Animação',items:['play','next','duplicate','layer','undo','prev','onion','brush']}
];
type Workspace = 'animation' | 'illustration';
export interface WheelSettings { wheels: Wheel[]; active: Record<Workspace,string> }
export function normalizeWheels(raw: Partial<WheelSettings>): WheelSettings {
  const wheels: Wheel[] = [];
  for (const item of Array.isArray(raw.wheels) ? raw.wheels : []) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim() || !Array.isArray(item.items) || wheels.some(w=>w.id===item.id)) continue;
    wheels.push({...item,items:[...new Set(item.items.filter(id=>wheelCatalog.has(id)))]});
  }
  for (const preset of defaults) if (!wheels.some(w=>w.id===preset.id)) wheels.push({ ...preset, items: [...preset.items] });
  const selected = (space:Workspace, fallback:string) => wheels.find(w=>w.id===raw.active?.[space])?.id ?? fallback;
  return {wheels,active:{illustration:selected('illustration','drawing'),animation:selected('animation','animation')}};
}


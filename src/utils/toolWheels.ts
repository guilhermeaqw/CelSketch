import {
  Paintbrush, Pencil, Eraser, PaintBucket, Pipette, Hand, ZoomIn, Lasso, Wand2, Waves,
  Minus, Square, Circle, Pentagon, Star, MoveUpRight, Type, Blend, ScanLine, Spline,
  Undo2, Redo2, Plus, Play, Layers, Copy, ChevronLeft, ChevronRight, FlipHorizontal2, Contrast
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { preference, type Workspace } from '../store/illustration';
import type { ToolId } from '../types/harmony';

type Action = { id: string; label: string; icon: LucideIcon; run: () => void };
const state = useHarmonyStore.getState;
function tool(id: ToolId, label: string, icon: LucideIcon): Action {
  return { id, label, icon, run: () => state().setTool(id) };
}
export const wheelActions: Action[] = [
  tool('brush','Pincel',Paintbrush), tool('pencil','Lápis',Pencil), tool('eraser','Borracha',Eraser),
  tool('paint','Balde',PaintBucket), tool('eyedropper','Conta-gotas',Pipette), tool('lasso','Laço',Lasso),
  tool('hand','Mão',Hand), tool('zoom','Zoom',ZoomIn), tool('enclosefill','Fechar e preencher',ScanLine),
  tool('magicwand','Varinha',Wand2), tool('liquify','Deformar',Waves), tool('gradient','Degradê',Blend),
  tool('line','Linha',Minus), tool('rectangle','Retângulo',Square), tool('ellipse','Elipse',Circle),
  tool('polygon','Polígono',Pentagon), tool('star','Estrela',Star), tool('arrow','Seta',MoveUpRight),
  tool('text','Texto',Type), tool('polylasso','Laço poligonal',Spline),
  {id:'undo',label:'Desfazer',icon:Undo2,run:()=>state().undo()},
  {id:'redo',label:'Refazer',icon:Redo2,run:()=>state().redo()},
  {id:'layer',label:'Nova camada',icon:Plus,run:()=>state().addLayer()},
  {id:'play',label:'Reproduzir / pausar',icon:Play,run:()=>state().togglePlay()},
  {id:'onion',label:'Onion skin',icon:Layers,run:()=>state().toggleOnionSkin()},
  {id:'duplicate',label:'Duplicar quadro',icon:Copy,run:()=>state().duplicateFrameToNext()},
  {id:'prev',label:'Quadro anterior',icon:ChevronLeft,run:()=>state().prevFrame()},
  {id:'next',label:'Próximo quadro',icon:ChevronRight,run:()=>state().nextFrame()},
  {id:'swap',label:'Trocar cores',icon:FlipHorizontal2,run:()=>state().swapColors()},
  {id:'values',label:'Conferir valores',icon:Contrast,run:()=>state().toggleGrayscaleMode()}
];
export const wheelCatalog = new Map(wheelActions.map(item => [item.id,item]));
export interface Wheel { id: string; name: string; items: string[] }
const defaults: Wheel[] = [
  {id:'drawing',name:'Desenho',items:['brush','eraser','eyedropper','paint','undo','lasso','hand','pencil']},
  {id:'animation',name:'Animação',items:['play','next','duplicate','layer','undo','prev','onion','brush']}
];
export interface WheelSettings { wheels: Wheel[]; active: Record<Workspace,string> }
export function readWheels(): WheelSettings {
  const raw = preference<Partial<WheelSettings>>('wheels.v1',{});
  const wheels: Wheel[] = [];
  for (const item of Array.isArray(raw.wheels) ? raw.wheels : []) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim() || !Array.isArray(item.items) || wheels.some(w=>w.id===item.id)) continue;
    wheels.push({...item,items:[...new Set(item.items.filter(id=>wheelCatalog.has(id)))]});
  }
  for (const preset of defaults) if (!wheels.some(w=>w.id===preset.id)) wheels.push(preset);
  const selected = (space:Workspace, fallback:string) => wheels.find(w=>w.id===raw.active?.[space])?.id ?? fallback;
  return {wheels,active:{illustration:selected('illustration','drawing'),animation:selected('animation','animation')}};
}


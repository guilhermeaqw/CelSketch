import type { BrushPresetId } from '../types/harmony';
export type BrushEntry = { id: BrushPresetId; label: string; previewSize: number; minRatio: number; opacity: number };
export type BrushCategory = 'padrao' | 'antigos' | 'borrar';

// Pasta Padrão (tecla B): pincéis do dia a dia.
export const DEFAULT_BRUSHES: BrushEntry[] = [
  { id: 'sai_pen', label: 'G-Pen Lineart', previewSize: 10, minRatio: 0.04, opacity: 1 },
  { id: 'fio_ink', label: 'Fio de Nanquim', previewSize: 11, minRatio: .04, opacity: 1 },
  { id: 'air_soft', label: 'Aerógrafo Suave', previewSize: 22, minRatio: 0.25, opacity: 0.75 }
];

// Pasta Antigos: todo o restante dos pincéis de pintar, na ordem de antes.
export const OLD_BRUSHES: BrushEntry[] = [
  { id: 'node_kuro', label: 'Kuro · Mangá', previewSize: 17, minRatio: .015, opacity: 1 },
  { id: 'node_mina', label: 'Mina · Sketch', previewSize: 11, minRatio: .13, opacity: .84 },
  { id: 'node_trama', label: 'Trama · Hachura', previewSize: 30, minRatio: .16, opacity: 1 },
  { id: 'csp_line', label: 'Line (Seu Brush)', previewSize: 13, minRatio: 0.05, opacity: 1 },
  { id: 'csp_sketch', label: 'Sketch (Seu Brush)', previewSize: 15, minRatio: 0.15, opacity: 0.85 },
  { id: 'node_sumi', label: 'Sumi · Nós', previewSize: 24, minRatio: 0.02, opacity: 1 },
  { id: 'sai_inkpen', label: 'Nanquim Dinâmico', previewSize: 14, minRatio: 0.02, opacity: 1 },
  { id: 'sai_pencil', label: 'Lápis 2B', previewSize: 11, minRatio: 0.18, opacity: 0.88 },
  { id: 'sai_water', label: 'Aquarela', previewSize: 18, minRatio: 0.2, opacity: 0.72 },
  { id: 'sai_binary', label: 'Caneta Binária', previewSize: 5, minRatio: 1, opacity: 1 },
  { id: 'sai_opacity_pen', label: 'Caneta Opacidade (Valor)', previewSize: 12, minRatio: 0.08, opacity: 0.85 }
];

// Todos os pincéis de pintar (Padrão + Antigos), para rodas, QA e rótulos.
export const PAINT_BRUSHES: BrushEntry[] = [...DEFAULT_BRUSHES, ...OLD_BRUSHES];

// Pincéis de borrar: sem pasta própria, aparecem ao apertar Q.
export const BLUR_BRUSHES: BrushEntry[] = [
  { id: 'blur_drag', label: 'Arrasto', previewSize: 24, minRatio: 0.3, opacity: 0.7 },
  { id: 'blur_smudge', label: 'Nuvem', previewSize: 20, minRatio: 0.2, opacity: 0.8 },
  { id:'smudge:pigment', label:'Pigmentos', previewSize:28, minRatio:0.2, opacity:0.8 }
];

export function brushLabel(preset: BrushPresetId) {
  if (preset === 'blur_soft') return 'Esfumar Suave';
  if (preset === 'sai_airbrush') return 'Aerógrafo Suave';
  const known = [...PAINT_BRUSHES, ...BLUR_BRUSHES].find(b => b.id === preset);
  return known?.label || ({sketch_graphite: 'Grafite', sai_brush: 'Pincel', sai_marker: 'Marcador'} as Partial<Record<BrushPresetId, string>>)[preset] || preset;
}

const customKey='studio.smudgePresets.v1';
export function isSmudge(id?:string){
  return id==='blur_drag'||id==='blur_smudge'||id?.startsWith('smudge:')===true;
}
export function isBlurBrush(id:BrushPresetId){
  return id==='blur_soft'||isSmudge(id);
}
export function brushCategoryFor(id:BrushPresetId):BrushCategory{
  if(isBlurBrush(id))return 'borrar';
  return OLD_BRUSHES.some(b=>b.id===id)?'antigos':'padrao';
}
function customEntry(id:BrushPresetId,label:string){
  return {...BLUR_BRUSHES[1],id,label};
}
try {
  const entries=JSON.parse(localStorage.getItem(customKey)??'[]');
  if(Array.isArray(entries))for(const entry of entries){
    if(typeof entry?.id==='string'&&entry.id.startsWith('smudge:')&&typeof entry.label==='string')
      BLUR_BRUSHES.push(customEntry(entry.id,entry.label));
  }
}catch{/* The default gallery also works without local storage. */}

export function createSmudge(name:string):BrushPresetId{
  const id:BrushPresetId=`smudge:${crypto.randomUUID()}`;
  const entry=customEntry(id,name.trim());
  localStorage.setItem(customKey,JSON.stringify([...BLUR_BRUSHES.slice(3),entry]));
  BLUR_BRUSHES.push(entry);
  return id;
}

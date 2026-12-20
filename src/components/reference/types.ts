export const REF_BOARD_STORAGE_KEY = 'celsketch_ref_board_v2';

export type RefItemKind = 'image' | 'gif' | 'video' | 'text' | 'checklist' | 'drawing';

export interface RefGroup {
  parentId?: string;
  id: string;
  name: string;
  color: string;
}

export interface RefItem {
  id: string;
  kind: RefItemKind;
  src?: string;
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  flipX?: boolean;
  rotation?: number;
  groupId?: string | null;
  text?: string;
  links?: string[];
  tasks?: {text:string; done:boolean}[];
  ink?: string;
  marks?: import('./annotations').Mark[];
  noteColor?: string;
  fontSize?: number;
}

/**
 * Maps a screen pointer position (clientX, clientY) back into normalized [0..1] media UV
 * coordinates inside a rotated + object-fit:contain element.
 */
export function mapClientToMediaUV(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  boxScreenW: number,
  boxScreenH: number,
  natW: number,
  natH: number,
  rotationDeg = 0,
  flipX = false
): { u: number; v: number } | null {
  if (boxScreenW <= 0 || boxScreenH <= 0 || natW <= 0 || natH <= 0) return null;
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = clientX - cx;
  const dy = clientY - cy;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin + boxScreenW / 2;
  const ly = dx * sin + dy * cos + boxScreenH / 2;

  const natAspect = natW / natH;
  const boxAspect = boxScreenW / boxScreenH;
  let drawW = boxScreenW;
  let drawH = boxScreenH;
  let drawLeft = 0;
  let drawTop = 0;
  if (natAspect > boxAspect) {
    drawH = boxScreenW / natAspect;
    drawTop = (boxScreenH - drawH) / 2;
  } else {
    drawW = boxScreenH * natAspect;
    drawLeft = (boxScreenW - drawW) / 2;
  }
  const rawU = (lx - drawLeft) / Math.max(1, drawW);
  const rawV = (ly - drawTop) / Math.max(1, drawH);
  if (rawU < 0 || rawU > 1 || rawV < 0 || rawV > 1) return null;
  return { u: flipX ? 1 - rawU : rawU, v: rawV };
}

export interface PersistedBoardState {
  view?: import('../../types/harmony').RefBoardData['view'];
  items: RefItem[];
  groups: RefGroup[];
  grayscale?: boolean;
}

export const NOTE_PALETTE = [
  { id: 'slate', bg: '#252933', border: '#3e4556', text: '#eef2f7', label: 'Neutro' },
  { id: 'blue', bg: '#1c2b45', border: '#3a86ff', text: '#e0f2fe', label: 'Azul' },
  { id: 'amber', bg: '#3b3018', border: '#d97706', text: '#fef3c7', label: 'Amarelo' },
  { id: 'green', bg: '#183428', border: '#10b981', text: '#d1fae5', label: 'Verde' },
  { id: 'rose', bg: '#3b1d2a', border: '#ec4899', text: '#fce7f3', label: 'Rosa' }
];

export const GROUP_COLORS = ['#3a86ff', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899'];

export function getNoteStyle(noteColor?: string) {
  return NOTE_PALETTE.find((p) => p.id === noteColor) || NOTE_PALETTE[0];
}

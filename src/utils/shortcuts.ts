export type ShortcutActionId =
  | 'tool_brush'
  | 'tool_smudge'
  | 'mixer_sample'
  | 'tool_eraser'
  | 'tool_pencil'
  | 'tool_paint'
  | 'tool_enclosefill'
  | 'tool_gradient'
  | 'tool_lasso'
  | 'magic_stroke'
  | 'symmetry_guide'
  | 'perspective_guide'
  | 'tool_magicwand'
  | 'tool_liquify'
  | 'tool_line'
  | 'tool_rectangle'
  | 'tool_ellipse'
  | 'tool_text'
  | 'tool_eyedropper'
  | 'tool_hand'
  | 'tool_zoom'
  | 'zoom_in'
  | 'zoom_out'
  | 'brush_size_dec'
  | 'brush_size_inc'
  | 'swap_colors'
  | 'crop_mode'
  | 'flip_x'
  | 'reset_view'
  | 'toggle_play'
  | 'toggle_monitor'
  | 'toggle_onion'
  | 'toggle_light_table'
  | 'tool_wheel'
  | 'drawing_focus'
  | 'toggle_ref'
  | 'toggle_notes';

export type ShortcutCategory =
  | 'Ferramentas'
  | 'Zoom e navegação'
  | 'Pincel e cor'
  | 'Animação e visualização';

/** Display order and one-line hint for each category in the shortcuts screen. */
export const SHORTCUT_CATEGORIES: Array<{ name: ShortcutCategory; hint: string }> = [
  { name: 'Ferramentas', hint: 'Desenho, seleção e formas' },
  { name: 'Zoom e navegação', hint: 'Aproximar, afastar e mover a tela' },
  { name: 'Pincel e cor', hint: 'Tamanho do pincel, cores e menu radial' },
  { name: 'Animação e visualização', hint: 'Reprodução, guias e janelas' }
];

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  category: ShortcutCategory;
  defaultKey: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  // Ferramentas
  { id: 'tool_smudge', label: 'Borrar (Arrasto / Nuvem)', category: 'Ferramentas', defaultKey: 'q' },
  { id: 'tool_brush', label: 'Pincel (Brush)', category: 'Ferramentas', defaultKey: 'b' },
  { id: 'tool_eraser', label: 'Borracha (Eraser)', category: 'Ferramentas', defaultKey: 'e' },
  { id: 'tool_pencil', label: 'Lápis (Pencil)', category: 'Ferramentas', defaultKey: 'p' },
  { id: 'tool_paint', label: 'Balde de Tinta (Paint Bucket)', category: 'Ferramentas', defaultKey: 'g' },
  { id: 'tool_enclosefill', label: 'Fechar e Preencher (Enclose & Fill)', category: 'Ferramentas', defaultKey: 'shift+f' },
  { id: 'tool_gradient', label: 'Degradê (Gradiente)', category: 'Ferramentas', defaultKey: 'k' },
  { id: 'tool_lasso', label: 'Laço de Seleção', category: 'Ferramentas', defaultKey: 'a' },
  { id: 'magic_stroke', label: 'Traço mágico', category: 'Ferramentas', defaultKey: 'shift+j' },
  { id: 'symmetry_guide', label: 'Simetria', category: 'Ferramentas', defaultKey: 'shift+y' },
  { id: 'perspective_guide', label: 'Alternar perspectiva', category: 'Ferramentas', defaultKey: 'shift+h' },
  { id: 'tool_magicwand', label: 'Varinha Mágica', category: 'Ferramentas', defaultKey: 'w' },
  { id: 'tool_liquify', label: 'Liquify (Deformar)', category: 'Ferramentas', defaultKey: 'j' },
  { id: 'tool_line', label: 'Linha', category: 'Ferramentas', defaultKey: 'l' },
  { id: 'tool_rectangle', label: 'Retângulo', category: 'Ferramentas', defaultKey: 'u' },
  { id: 'tool_ellipse', label: 'Elipse', category: 'Ferramentas', defaultKey: 'o' },
  { id: 'tool_text', label: 'Texto', category: 'Ferramentas', defaultKey: 't' },
  { id: 'tool_eyedropper', label: 'Conta-gotas', category: 'Ferramentas', defaultKey: 'i' },
  // Zoom e navegação
  { id: 'zoom_in', label: 'Aproximar (Zoom +)', category: 'Zoom e navegação', defaultKey: 'ctrl+=' },
  { id: 'zoom_out', label: 'Afastar (Zoom -)', category: 'Zoom e navegação', defaultKey: 'ctrl+-' },
  { id: 'tool_zoom', label: 'Lupa (Zoom)', category: 'Zoom e navegação', defaultKey: 'z' },
  { id: 'tool_hand', label: 'Mão (Mover Tela)', category: 'Zoom e navegação', defaultKey: 'h' },
  { id: 'reset_view', label: 'Resetar Zoom / Visualização', category: 'Zoom e navegação', defaultKey: '5' },
  { id: 'flip_x', label: 'Espelhar Tela Horizontalmente', category: 'Zoom e navegação', defaultKey: 'f1' },
  { id: 'crop_mode', label: 'Recortar / Redimensionar Tela', category: 'Zoom e navegação', defaultKey: 'c' },

  // Pincel e cor
  { id: 'brush_size_dec', label: 'Diminuir Tamanho do Pincel', category: 'Pincel e cor', defaultKey: 'BracketLeft' },
  { id: 'brush_size_inc', label: 'Aumentar Tamanho do Pincel', category: 'Pincel e cor', defaultKey: 'BracketRight' },
  { id: 'swap_colors', label: 'Trocar Cor Principal / Secundária', category: 'Pincel e cor', defaultKey: 'x' },
  { id: 'mixer_sample', label: 'Capturar área para o Mixer Brush', category: 'Pincel e cor', defaultKey: 'shift+i' },
  { id: 'tool_wheel', label: 'Menu radial (segure, aponte e solte)', category: 'Pincel e cor', defaultKey: 'f2' },
  { id: 'drawing_focus', label: 'Modo de desenho focado', category: 'Pincel e cor', defaultKey: 'f8' },

  // Animação e visualização
  { id: 'toggle_play', label: 'Reproduzir / Pausar (Play)', category: 'Animação e visualização', defaultKey: 'shift+space' },
  { id: 'toggle_monitor', label: 'Monitor de desempenho', category: 'Animação e visualização', defaultKey: 'f9' },
  { id: 'toggle_onion', label: 'Ligar / Desligar Onion Skin', category: 'Animação e visualização', defaultKey: 'alt+o' },
  { id: 'toggle_light_table', label: 'Ligar / Desligar Light Table', category: 'Animação e visualização', defaultKey: 'alt+l' },
  { id: 'toggle_ref', label: 'Abrir / Fechar Janela de Referência', category: 'Animação e visualização', defaultKey: 'alt+r' },
  { id: 'toggle_notes', label: 'Abrir ou fechar Notas', category: 'Animação e visualização', defaultKey: 'alt+n' }
];

export type ShortcutMap = Record<ShortcutActionId, string>;

const STORAGE_KEY = 'celsketch_custom_shortcuts_v1';

export function getDefaultShortcuts(): ShortcutMap {
  const map = {} as ShortcutMap;
  for (const def of SHORTCUT_DEFINITIONS) {
    map[def.id] = def.defaultKey;
  }
  return map;
}

export function isLayerPickShortcut(combo:string) {
  return /^(shift\+)?d$/i.test(combo.trim());
}

/** True when two combos mean the same zoom key ('ctrl+=' vs 'ctrl+shift+=' vs 'ctrl++'). */
export function sameZoomCombo(a: string, b: string): boolean {
  const norm = (combo: string) => {
    const clean = combo.trim().toLowerCase();
    const parts = (clean.endsWith('++') ? clean.slice(0, -1) + '=' : clean).split('+').filter(Boolean);
    const base = parts[parts.length - 1];
    if (base !== '=' && base !== '+' && base !== '-' && base !== '_') return combo.trim().toLowerCase();
    const mods = parts.slice(0, -1).filter(m => m !== 'shift').sort().join('+');
    return `${mods}+${base === '+' ? '=' : base === '_' ? '-' : base}`;
  };
  return norm(a) === norm(b);
}

export function loadCustomShortcuts(): ShortcutMap {
  const defaults = getDefaultShortcuts();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      // Older versions persisted the entire map, including the former default Q.
      if(!('tool_smudge' in parsed)){
        const used=Object.values(parsed);
        if(parsed.tool_lasso==='q')parsed.tool_lasso=used.includes('a')?'q':'a';
        if(Object.values(parsed).includes('q'))defaults.tool_smudge='';
      }
      if (!('toggle_monitor' in parsed) && Object.values(parsed).some(k=>typeof k==='string' && k.trim().toLowerCase()==='f9')) {
        defaults.toggle_monitor='';
      }
      if(!('mixer_sample' in parsed)&&Object.values(parsed).includes(defaults.mixer_sample))defaults.mixer_sample='';
      // Zoom became remappable later: never steal a combo another action already uses.
      for (const id of ['zoom_in', 'zoom_out'] as const) {
        if (!(id in parsed) && Object.values(parsed).some(k => typeof k === 'string' && sameZoomCombo(k, defaults[id]))) {
          defaults[id] = '';
        }
      }
      for (const def of SHORTCUT_DEFINITIONS) {
        if (typeof parsed[def.id] === 'string' && (parsed[def.id].trim()||def.id==='tool_smudge'||def.id==='mixer_sample'||def.id==='toggle_monitor'||def.id==='zoom_in'||def.id==='zoom_out')) {
          if (!isLayerPickShortcut(parsed[def.id])) defaults[def.id] = parsed[def.id].trim();
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return defaults;
}

export function saveCustomShortcuts(map: ShortcutMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/** Converts a KeyboardEvent into a canonical shortcut string (e.g. "b", "shift+space", "BracketLeft", "ctrl+alt+r") */
export function keyboardEventToCombo(e: KeyboardEvent): string | null {
  if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta') {
    return null;
  }
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');

  let base: string;
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    base = e.code;
  } else if (e.key === ' ') {
    base = 'space';
  } else if (e.key === '+') {
    base = '=';
  } else if (e.key === '_') {
    base = '-';
  } else {
    base = e.key.toLowerCase();
  }
  return mods.length > 0 ? `${mods.join('+')}+${base}` : base;
}

export function matchesShortcutCombo(e: KeyboardEvent, combo: string | undefined): boolean {
  if (!combo) return false;
  // Legacy saves may hold 'ctrl++'; normalize to the '=' key it was recorded from.
  const normalized = combo.endsWith('++') ? combo.slice(0, -1) + '=' : combo;
  const parts = normalized.split('+');
  const keyPart = parts[parts.length - 1];
  const needCtrl = parts.includes('ctrl');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  // '=' and '-' are reached with Shift on many layouts ('+' / '_'), so Shift is
  // not part of the identity of those two keys: Ctrl+= and Ctrl++ both zoom in.
  const zoomKey = keyPart === '=' || keyPart === '+' || keyPart === '-' || keyPart === '_';

  if ((e.ctrlKey || e.metaKey) !== needCtrl) return false;
  if (e.altKey !== needAlt) return false;
  if (!zoomKey && e.shiftKey !== needShift) return false;
  if (zoomKey) {
    const want = keyPart === '+' ? '=' : keyPart === '_' ? '-' : keyPart;
    const got = e.key === '+' ? '=' : e.key === '_' ? '-' : e.key.toLowerCase();
    return got === want;
  }

  if (keyPart === 'BracketLeft' || keyPart === 'BracketRight') {
    return e.code === keyPart;
  }
  if (keyPart === 'space') {
    return e.key === ' ' || e.code === 'Space';
  }
  return e.key.toLowerCase() === keyPart.toLowerCase();
}

export function formatShortcutLabel(combo: string | undefined): string {
  if (!combo) return '';
  return combo
    .split('+')
    .map((p) => {
      if (p === 'BracketLeft') return '[ / ´';
      if (p === 'BracketRight') return '] / [';
      if (p === 'space') return 'Space';
      if (p === 'ctrl') return 'Ctrl';
      if (p === 'alt') return 'Alt';
      if (p === 'shift') return 'Shift';
      return p.toUpperCase();
    })
    .join('+');
}

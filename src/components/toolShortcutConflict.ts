import { commandOwner } from './commandKeys';
import { SHORTCUT_DEFINITIONS, sameZoomCombo, type ShortcutActionId, type ShortcutMap } from '../utils/shortcuts';

export const shapeKeys = {
  polygon: 'shift+p',
  star: 'shift+s',
  arrow: 'shift+a'
} as const;

// App and CanvasStage also handle keys outside the customizable shortcut map.
const fixed:Record<string,string>={
  [shapeKeys.polygon]:'Polígono',[shapeKeys.star]:'Estrela',[shapeKeys.arrow]:'Seta',
  f3:'Pesquisar comandos',f5:'Estender exposição','shift+f5':'Reduzir exposição',
  f6:'Duplicar quadro',',':'Quadro anterior','.':'Próximo quadro',
  m:'Seleção retangular','shift+m':'Seleção elíptica','shift+u':'Alternar formas',
  'shift+q':'Laço poligonal','shift+g':'Laço de preenchimento','alt+g':'Laço poligonal de preenchimento',
  'alt+f4':'Fechar janela','ctrl+w':'Fechar aba','ctrl+shift+b':'Desfoque',
  'ctrl+shift+i':'Inverter seleção','ctrl+alt+g':'Máscara de recorte',
  'ctrl+e':'Mesclar camadas','ctrl+shift+z':'Refazer'
};
const control:Record<string,string>={
  a:'Selecionar tudo',c:'Copiar',d:'Cancelar seleção',l:'Níveis',n:'Novo projeto',
  o:'Abrir projeto',r:'Nova camada',s:'Salvar',t:'Transformar',u:'Matiz e saturação',
  v:'Colar',x:'Recortar',y:'Escala de cinza',z:'Desfazer','0':'Redefinir zoom'
  // Ctrl+= / Ctrl+- are the remappable zoom_in / zoom_out actions, not reserved.
};

export function toolShortcutConflict(action:ShortcutActionId|null,combo:string,map:ShortcutMap){
  if(action && commandOwner(combo))return "Já usado por um comando de menu ou painel.";
  const key=combo.toLowerCase();
  const duplicate=SHORTCUT_DEFINITIONS.find(d=>d.id!==action&&map[d.id]&&(map[d.id].toLowerCase()===key||sameZoomCombo(map[d.id],key)));
  if(duplicate)return 'Já usado por '+duplicate.label+'.';
  if(action==='toggle_ref' && key==='alt+r')return '';
  const parts=key.split('+');
  const base=parts[parts.length-1];
  if(!base||['dead','unidentified','process','altgraph','capslock','numlock','scrolllock','contextmenu',
    'tab','enter','escape','backspace','delete','arrowup','arrowdown','arrowleft','arrowright'].includes(base))
    return 'Tecla indisponível. Escolha outra combinação.';
  const ctrl=parts.includes('ctrl');
  const alt=parts.includes('alt');
  // Keep previously saved menu bindings usable when a new shape default overlaps.
  if (!action && Object.values<string>(shapeKeys).includes(key) && commandOwner(key)) return '';
  const reserved=fixed[key] || (ctrl && control[base]) ||
    (ctrl && alt && base==='g' && 'Máscara de recorte') ||
    (ctrl && parts.includes('shift') && (base==='i'||base==='b') && 'Comando do editor') ||
    (!ctrl && base==='r' && 'Girar tela') ||
    (!ctrl && !alt && base==='d' && 'Controle de desenho') ||
    (base==='space' && !parts.includes('shift') && 'Mover tela');
  return reserved?'Reservado para '+reserved+'.':'';
}

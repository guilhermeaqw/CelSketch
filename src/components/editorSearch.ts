import { tapSize } from '../utils/tipHold';
import { useHarmonyStore, switchBrush } from '../store/useHarmonyStore';
import { useStudio } from '../store/illustration';
import { names, panels, useLayoutStore } from '../store/panelLayout';
import { SHORTCUT_DEFINITIONS, formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';

import { registeredCommand } from './useCommandShortcuts';
import { ZOOM_IN_FACTOR, ZOOM_OUT_FACTOR } from '../utils/zoom';
import { useCommandKeys } from './commandKeys';
type Action = {id:string; label:string; shortcut?:string; run:()=>void; action?:ShortcutActionId};
export type SearchProps = {wheel:()=>void; focus:()=>void; blocked:boolean; prepare:()=>void};
export type Command = Action & {category:string};

export function captureMixerSample(){
  window.dispatchEvent(new Event('celsketch:mixer-sample'));
}

export function editorCommands({wheel,focus}:SearchProps):Command[]{
  const s=useHarmonyStore.getState();
  function resize(direction:number){
    if(s.activeTool==='eraser')s.setEraserSize(tapSize(s.eraserSize,direction));
    else if(s.activeTool==='liquify')s.setLiquifySize(s.liquifySize+10*direction);
    else s.setBrushSize(tapSize(s.brushSize,direction));
  }
  const shortcuts:Record<ShortcutActionId,()=>void>={
    tool_brush:()=>switchBrush(false),tool_smudge:()=>switchBrush(true),
    tool_eraser:()=>s.setTool('eraser'),tool_pencil:()=>s.setTool('pencil'),
    tool_paint:()=>s.setTool('paint'),tool_enclosefill:()=>s.setTool('enclosefill'),
    tool_gradient:()=>s.setTool('gradient'),tool_lasso:()=>s.setTool('lasso'),
    magic_stroke:()=>window.dispatchEvent(new Event('celsketch:magic-stroke')),
    symmetry_guide:()=>s.toggleSymmetry(),
    perspective_guide:()=>s.setPerspectiveMode(((s.perspectiveMode+1)%5) as typeof s.perspectiveMode),
    tool_magicwand:()=>s.setTool('magicwand'),tool_liquify:()=>s.setTool('liquify'),
    tool_line:()=>s.setTool('line'),tool_rectangle:()=>s.setTool('rectangle'),
    tool_ellipse:()=>s.setTool('ellipse'),tool_text:()=>s.setTool('text'),
    tool_eyedropper:()=>s.setTool('eyedropper'),tool_hand:()=>s.setTool('hand'),
    tool_zoom:()=>s.setTool('zoom'),tool_wheel:wheel,drawing_focus:focus,
    zoom_in:()=>s.setZoom(s.zoom*ZOOM_IN_FACTOR),zoom_out:()=>s.setZoom(s.zoom*ZOOM_OUT_FACTOR),
    mixer_sample:captureMixerSample,brush_size_dec:()=>resize(-1),brush_size_inc:()=>resize(1),
    swap_colors:s.swapColors,crop_mode:()=>s.setCropMode(!s.cropMode),
    reset_view:s.resetView,flip_x:s.toggleFlipX,toggle_play:s.togglePlay,
    toggle_monitor:()=>window.dispatchEvent(new Event('celsketch:monitor')),
    toggle_onion:s.toggleOnionSkin,toggle_light_table:s.toggleLightTable,
    toggle_ref:s.toggleReferenceWindow,toggle_notes:s.toggleNotesPanel
  };
  const commands:Command[]=[];
  const keys=useCommandKeys.getState().keys;
  function add(category:string,key:string,label?:string,fallback?:string){
    const id=key.startsWith('panel:')?key:'menu:'+key;
    const entry=registeredCommand(id);
    if(!entry||entry.disabled)return;
    commands.push({id,category,label:label??entry.label,run:entry.run,
      shortcut:keys[id]?formatShortcutLabel(keys[id]):fallback});
  }
  add('Arquivo','new',undefined,'Ctrl+N');
  add('Arquivo','open',undefined,'Ctrl+O');
  add('Arquivo','recent','Projetos recentes');
  add('Arquivo','save',undefined,'Ctrl+S');
  add('Arquivo','saveAs',undefined,'Ctrl+Shift+S');
  add('Arquivo','artwork','Importar imagem ou ilustração');
  add('Arquivo','audio');
  add('Arquivo','export','Exportar animação');
  add('Arquivo','exportView');
  add('Arquivo','copyright');
  add('Janela','projectTime');
  add('Janela','visualHistory');
  add('Janela','newView');
  add('Inserir','tips');
  add('Inserir','shapes');
  add('Editar','undo',undefined,'Ctrl+Z');
  add('Editar','redo',undefined,'Ctrl+Shift+Z');
  add('Editar','layer',undefined,'Ctrl+R');
  add('Editar','invert',undefined,'Ctrl+Shift+I');
  add('Editar','clipping',undefined,'Ctrl+Alt+G');
  add('Editar','settings');
  for(const {id,label,category} of SHORTCUT_DEFINITIONS){
    commands.push({id,action:id,label,category,run:shortcuts[id],shortcut:formatShortcutLabel(s.customShortcuts[id])});
  }
  const animation='Animação e visualização';
  add(animation,'next',undefined,'.');
  add(animation,'previous',undefined,',');
  add(animation,'duplicate',undefined,'F6');
  add(animation,'extend',undefined,'F5');
  add(animation,'reduce',undefined,'Shift+F5');
  add(animation,'camera');
  add(animation,'grid','Mostrar ou ocultar grade');
  add(animation,'symmetry','Alternar simetria');
  add(animation,'gray',undefined,'Ctrl+Y');
  add('Ajustes','hsv',undefined,'Ctrl+U');
  add('Ajustes','contrast');
  add('Ajustes','levels',undefined,'Ctrl+L');
  add('Ajustes','blur',undefined,'Ctrl+Shift+B');
  add('Ajustes','post');
  const workspace=useStudio.getState().workspace;
  for(const id of panels){
    const hidden=useLayoutStore.getState()[workspace].hidden.includes(id);
    add('Painéis','panel:'+id,(hidden?'Mostrar ':'Ocultar ')+names[id]);
  }
  add('Layout','animation','Área de animação');
  add('Layout','illustration','Área de ilustração');
  return commands;
}

const normalize=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
export function filterCommands(commands:Command[],category:string,query:string){
  const q=normalize(query);
  const words=q.split(/\s+/);
  return commands.filter(c=>{
    if(category&&c.category!==category)return false;
    const text=normalize([c.label,c.category,c.shortcut].join(' '));
    return words.every(word=>text.includes(word));
  }).sort((a,b)=>{
    const rank=(c:Command)=>normalize(c.label)===q||normalize(c.shortcut??'')===q&&q?0:normalize(c.label).startsWith(q)?1:2;
    return rank(a)-rank(b);
  });
}

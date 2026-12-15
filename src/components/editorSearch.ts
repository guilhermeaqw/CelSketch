import { useHarmonyStore, switchBrush } from '../store/useHarmonyStore';
import { useStudio } from '../store/illustration';
import { names, panels, useLayoutStore } from '../store/panelLayout';
import { SHORTCUT_DEFINITIONS, formatShortcutLabel, type ShortcutActionId } from '../utils/shortcuts';

export type Action = {label:string; shortcut?:string; run:()=>void};
export type SearchProps = {files:Action[]; wheel:()=>void; focus:()=>void; blocked:boolean; prepare:()=>void};
export type Command = Action & {category:string};

export function captureMixerSample(){
  window.dispatchEvent(new Event('celsketch:mixer-sample'));
}

export function editorCommands({files,wheel,focus}:SearchProps):Command[]{
  const s=useHarmonyStore.getState();
  function resize(direction:number){
    const delta=(size:number)=>direction*((direction>0?size>=20:size>20)?4:2);
    if(s.activeTool==='eraser')s.setEraserSize(s.eraserSize+delta(s.eraserSize));
    else if(s.activeTool==='liquify')s.setLiquifySize(s.liquifySize+10*direction);
    else s.setBrushSize(s.brushSize+delta(s.brushSize));
  }
  const shortcuts:Record<ShortcutActionId,()=>void>={
    tool_brush:()=>switchBrush(false),tool_smudge:()=>switchBrush(true),
    tool_eraser:()=>s.setTool('eraser'),tool_pencil:()=>s.setTool('pencil'),
    tool_paint:()=>s.setTool('paint'),tool_enclosefill:()=>s.setTool('enclosefill'),
    tool_gradient:()=>s.setTool('gradient'),tool_lasso:()=>s.setTool('lasso'),
    tool_magicwand:()=>s.setTool('magicwand'),tool_liquify:()=>s.setTool('liquify'),
    tool_line:()=>s.setTool('line'),tool_rectangle:()=>s.setTool('rectangle'),
    tool_ellipse:()=>s.setTool('ellipse'),tool_text:()=>s.setTool('text'),
    tool_eyedropper:()=>s.setTool('eyedropper'),tool_hand:()=>s.setTool('hand'),
    tool_zoom:()=>s.setTool('zoom'),tool_wheel:wheel,drawing_focus:focus,
    mixer_sample:captureMixerSample,brush_size_dec:()=>resize(-1),brush_size_inc:()=>resize(1),
    swap_colors:s.swapColors,crop_mode:()=>s.setCropMode(!s.cropMode),
    reset_view:s.resetView,flip_x:s.toggleFlipX,toggle_play:s.togglePlay,
    toggle_onion:s.toggleOnionSkin,toggle_light_table:s.toggleLightTable,
    toggle_ref:s.toggleReferenceWindow,toggle_notes:s.toggleNotesPanel
  };
  const commands:Command[]=files.map(action=>({...action,category:'Arquivo'}));
  function add(category:string,label:string,run:()=>void,shortcut?:string){
    commands.push({category,label,run,shortcut});
  }
  if(s.undoStack.length)add('Editar','Desfazer',s.undo,'Ctrl+Z');
  if(s.redoStack.length)add('Editar','Refazer',s.redo,'Ctrl+Shift+Z');
  add('Editar','Nova camada de desenho',()=>s.addLayer(),'Ctrl+R');
  add('Editar','Inverter seleção',s.requestInvertSelection,'Ctrl+Shift+I');
  add('Editar','Máscara de recorte',()=>s.toggleLayerClippingMask(s.activeLayerId),'Ctrl+Alt+G');
  add('Editar','Configurações e atalhos',()=>s.setSettingsModalOpen(true));
  for(const {id,label,category} of SHORTCUT_DEFINITIONS){
    add(category,label,shortcuts[id],formatShortcutLabel(s.customShortcuts[id]));
  }
  const animation='Animação & Visualização';
  add(animation,'Próximo quadro',s.nextFrame,'.');
  add(animation,'Quadro anterior',s.prevFrame,',');
  add(animation,'Duplicar quadro',s.duplicateFrameToNext,'F6');
  add(animation,'Estender exposição',s.extendExposureF5,'F5');
  add(animation,'Reduzir exposição',s.reduceExposureShiftF5,'Shift+F5');
  add(animation,'Câmera 2D animável',()=>s.addCameraLayer());
  add(animation,'Mostrar ou ocultar grade',s.toggleGrid);
  add(animation,'Alternar simetria',s.toggleSymmetry);
  add(animation,'Escala de cinza',s.toggleGrayscaleMode,'Ctrl+Y');
  add('Filtros','Matiz e saturação',()=>s.setHsvModalOpen(true),'Ctrl+U');
  add('Filtros','Níveis',()=>s.setLevelsModalOpen(true),'Ctrl+L');
  add('Filtros','Desfoque',()=>s.setBlurModalOpen(true),'Ctrl+Shift+B');
  const workspace=useStudio.getState().workspace;
  for(const id of panels){
    const hidden=useLayoutStore.getState()[workspace].hidden.includes(id);
    add('Painéis',(hidden?'Mostrar ':'Ocultar ')+names[id],()=>useLayoutStore.getState().reveal(workspace,id,!hidden));
  }
  add('Layout','Área de animação',()=>useStudio.getState().switchWorkspace('animation'));
  add('Layout','Área de ilustração',()=>useStudio.getState().switchWorkspace('illustration'));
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

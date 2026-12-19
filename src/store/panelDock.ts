// Pure panel-dock logic: layout shape, factory layout, saved-layout
// normalization, panel moves and drag-drop geometry. No DOM, no store.

export const names = {tools:'Ferramentas', color:'Cor', recent:'Cores recentes', properties:'Propriedades', brushes:'Pincéis', layers:'Camadas', timeline:'Timeline', post:'Pós-produção', navigator:'Navegador'};
export type Panel = keyof typeof names;
export const panels = Object.keys(names) as Panel[];
export type Side = 'left' | 'right' | 'bottom' | 'float';
export type Group = { tabs:Panel[]; active:Panel; side:Side; x:number; y:number; w:number; h:number };
// `left` is the tool-rail column width wherever the tools dock; `dockLeft`
// is the separate left panel column (Propriedades/Pincéis) beside it, so a
// panel docking left never widens or pushes the toolbar. `right`/`bottom`
// are the panel column/row sizes on those sides.
export type Layout = {
  homes?:Partial<Record<Panel,{side:Side;index:number;peer?:Panel}>>;
  groups:Group[]; hidden:Panel[];
  left:number; dockLeft?:number; right:number; bottom:number;
};
export type Rect = { left:number; top:number; width:number; height:number };
export type WorkspaceName = 'animation' | 'illustration';

export const TOOL_RAIL_WIDTH = 46;
export const PANEL_COLUMN_WIDTH = 285;
export const PANEL_COLUMN_MIN = 246;
const COLUMN_GAP = 17; // rail margin + workspace gap

export function group(id:Panel, side:Side):Group {
  return {tabs:[id],active:id,side,x:80,y:100,w:id==='tools'?54:id==='timeline'?780:286,h:id==='recent'?148:id==='timeline'?230:400};
}
export const navigatorGroup = (width=1200):Group =>
  ({...group('navigator','float'),x:Math.max(10,width-605),y:96,w:280,h:230});
export const postGroup = (width=1200):Group =>
  ({...group('post','float'),x:Math.max(10,width-630),y:85,w:310,h:510});
export const isToolsGroup = (g:Group) => g.tabs.length===1 && g.tabs[0]==='tools';

// Split visible groups of a side into the tool-rail column and the panel
// column. The toolbar always gets its own column, outermost on its side;
// panels stack in the neighbouring column, mirroring the right dock.
export function sideColumns(groups:Group[], side:Side):{tools:Group[];panels:Group[]} {
  if (side!=='left' && side!=='right') return {tools:[],panels:groups};
  return {tools:groups.filter(isToolsGroup),panels:groups.filter(g=>!isToolsGroup(g))};
}
export type ColumnKind = 'tools' | 'panels';
export type WidthKey = 'left' | 'dockLeft' | 'right' | 'bottom';
export function widthKey(side:Side, kind:ColumnKind):WidthKey {
  if (kind==='tools') return 'left';
  return side==='left' ? 'dockLeft' : side==='right' ? 'right' : 'bottom';
}
export const columnWidth = (layout:Layout, side:Side, kind:ColumnKind):number =>
  layout[widthKey(side,kind)] ?? PANEL_COLUMN_WIDTH;

export type LegacyPanel = {dockedSize?:number;isFloating?:boolean;floatPos?:{x:number;y:number};floatSize?:{w:number;h:number}};

// Factory layout: tools at the far left, Propriedades/Pincéis in their own
// column right beside them, Cor/Cores recentes/Camadas on the right.
export function factoryLayout(space:WorkspaceName, options:{
  width?:number;
  legacy?:{tools?:LegacyPanel;inspector?:LegacyPanel;timeline?:LegacyPanel};
}={}):Layout {
  const animation = space==='animation';
  const tools = group('tools','left');
  const inspector:Group = {...group('properties','left'),tabs:['properties','brushes'],active:'properties',h:animation?410:490};
  const color = group('color','right');
  color.h = animation?310:390;
  const timeline = group('timeline','bottom');
  const legacy = options.legacy ?? {};
  for (const [g,data] of [[tools,legacy.tools],[inspector,legacy.inspector],[timeline,legacy.timeline]] as const) {
    if (data?.isFloating && data.floatPos && data.floatSize) {
      Object.assign(g,data.floatPos,data.floatSize,{side:'float'});
    }
  }
  return {
    groups:[tools,inspector,color,group('recent','right'),group('layers','right'),timeline,
      postGroup(options.width),navigatorGroup(options.width)],
    hidden:animation?['post','navigator','recent']:['timeline','post','navigator'],
    left:legacy.tools?.dockedSize||TOOL_RAIL_WIDTH,
    dockLeft:PANEL_COLUMN_WIDTH,
    right:legacy.inspector?.dockedSize||PANEL_COLUMN_WIDTH,
    bottom:legacy.timeline?.dockedSize||225,
  };
}

// The factory arrangement before Propriedades/Pincéis moved left. Only an
// untouched copy of it is migrated; any customized saved layout is kept.
function legacyFactory(space:WorkspaceName, olderAnimation=false):Layout {
  const animation = space==='animation';
  const inspector:Group = {...group('color','right'),tabs:['color','properties','brushes'],
    active:animation?'properties':'color',h:olderAnimation?390:animation?310:390};
  return {
    groups:[group('tools','left'),inspector,group('recent','right'),group('layers','right'),
      group('timeline','bottom'),postGroup(),navigatorGroup()],
    hidden:animation
      ? [...(olderAnimation?['layers' as Panel]:[]),'post','navigator','recent']
      : ['timeline','post','navigator'],
    left:TOOL_RAIL_WIDTH,right:PANEL_COLUMN_WIDTH,bottom:225,
  };
}
function canonical(layout:Layout):string {
  const {dockLeft:_,homes,...rest} = layout;
  return JSON.stringify({
    ...rest,
    ...(homes && Object.keys(homes).length ? {homes} : {}),
    groups:layout.groups.map(g=>g.tabs.some(t=>t==='post'||t==='navigator')?{...g,x:0}:g),
  });
}
export function isLegacyFactory(space:WorkspaceName, layout:Layout):boolean {
  const value = canonical(layout);
  return value===canonical(legacyFactory(space)) ||
    (space==='animation' && value===canonical(legacyFactory(space,true)));
}

// Repair saved layouts without changing the user's arrangement: the tools
// never share a tab group, and a left panel column saved before it had its
// own width (when docking left stretched the shared rail, toolbar included)
// gets that width back while the toolbar returns to its own column.
export function normalizeLayout(layout:Layout):Layout {
  const groups:Group[] = [];
  for (const g of layout.groups) {
    if (g.tabs.includes('tools') && g.tabs.length>1) {
      const rest = g.tabs.filter(t=>t!=='tools');
      groups.push({...g,tabs:['tools'],active:'tools'});
      groups.push({...g,tabs:rest,active:(rest as Panel[]).includes(g.active)?g.active:rest[0]});
    } else groups.push(g);
  }
  let {left,dockLeft} = layout;
  if (typeof dockLeft!=='number' || !Number.isFinite(dockLeft) || dockLeft<=0) dockLeft = undefined;
  const leftPanels = groups.some(g=>g.side==='left' && !isToolsGroup(g));
  // A tool rail wider than two tool columns next to left panels is the old
  // shared-rail width, which belonged to the panel column.
  if (dockLeft===undefined && leftPanels && left>96) {
    dockLeft = left;
    left = TOOL_RAIL_WIDTH;
  }
  return {...layout,groups,left,dockLeft};
}

export function movePanel(l:Layout,id:Panel,side:Side,x:number,y:number,target?:Panel,position?:'before'|'after'):Layout {
  const old = l.groups.find(g=>g.tabs.includes(id))!;
  // The toolbar never becomes a tab of another panel, nor hosts one.
  if (target && !position && (id==='tools' || target==='tools')) position = 'after';
  const homes = {...l.homes};
  if (old.side!=='float') homes[id] = {side:old.side,index:l.groups.indexOf(old),peer:old.tabs.find(t=>t!==id)};
  const targetGroup = target ? l.groups.find(g=>g.tabs.includes(target)) : undefined;
  if (target && (target===id || (!position && targetGroup?.tabs.includes(id)))) {
    return {...l,homes,groups:l.groups.map(g=>g.tabs.includes(id)?{...g,active:id}:g)};
  }
  const groups = l.groups.map(g=>{
    const tabs = g.tabs.filter(t=>t!==id);
    if (target && !position && tabs.includes(target)) return {...g,tabs:[...tabs,id],active:id};
    return {...g,tabs,active:g.active===id?tabs[0]:g.active};
  }).filter(g=>g.tabs.length);
  if (!target || target===id || position) {
    const item = {...group(id,side),...(old.tabs.length===1?old:{}),side,x,y};
    const index = target ? groups.findIndex(g=>g.tabs.includes(target)) : -1;
    groups.splice(index<0?groups.length:index+Number(position==='after'),0,item);
  }
  const next:Layout = {...l,groups,homes};
  // A panel column appearing on a side starts at a usable width; an
  // existing column (or a reorder inside it) keeps the chosen width.
  if ((side==='left' || side==='right') && id!=='tools' && old.side!==side &&
      !l.groups.some(g=>g.side===side && !isToolsGroup(g) && g.tabs.some(t=>t!==id))) {
    const key = widthKey(side,'panels');
    next[key] = Math.max(PANEL_COLUMN_MIN,l[key]??0);
  }
  return next;
}

export function redock(l:Layout,id:Panel):Layout {
  const home = l.homes?.[id];
  const side = home?.side ?? (id==='tools'||id==='properties'||id==='brushes' ? 'left'
    : id==='timeline' ? 'bottom' : 'right');
  const peer = home?.peer;
  if (peer && peer!=='tools' && id!=='tools' &&
      l.groups.some(g=>g.side===side && g.tabs.includes(peer))) return movePanel(l,id,side,0,0,peer);
  const next = movePanel(l,id,side,0,0);
  const item = next.groups.pop()!;
  next.groups.splice(home?.index??next.groups.length,0,item);
  return next;
}

export type DropKind = 'column' | 'insert' | 'tab' | 'float';
export type Drop = {
  side:Side; kind:DropKind; target?:Panel; position?:'before'|'after';
  zone:Rect; ghost:Rect; x:number; y:number;
};
export type DropHit = { id:Panel; side:Side; tabs:Panel[]; rect:Rect };
export type DropContext = {
  viewport:{width:number;height:number};
  main:Rect;
  columns:Partial<Record<'leftTools'|'leftPanels'|'rightPanels'|'rightTools'|'bottom',Rect>>;
  widths:{left:number;dockLeft:number;right:number;bottom:number};
  ghost:{width:number;height:number;grabX:number;grabY:number};
};
const clamp = (v:number,max:number,min=0) => Math.max(min,Math.min(v,max));
// Where a column would sit, using the live column when it exists and
// synthesizing it beside its neighbour (or the workspace edge) otherwise.
function columnZone(side:Side, id:Panel, ctx:DropContext):Rect {
  const {columns,widths,main} = ctx;
  const tools = id==='tools';
  if (side==='bottom') {
    return columns.bottom ?? {left:main.left+5,top:main.top+main.height-widths.bottom,
      width:Math.max(0,main.width-10),height:widths.bottom};
  }
  if (side==='left') {
    if (tools) {
      if (columns.leftTools) return columns.leftTools;
      const panels = columns.leftPanels;
      return {left:panels?panels.left-COLUMN_GAP-widths.left:main.left+5,
        top:panels?.top??main.top,width:widths.left,height:panels?.height??main.height};
    }
    if (columns.leftPanels) return columns.leftPanels;
    const rail = columns.leftTools;
    return {left:rail?rail.left+rail.width+COLUMN_GAP:main.left+5,
      top:rail?.top??main.top,width:widths.dockLeft,height:rail?.height??main.height};
  }
  if (tools) {
    if (columns.rightTools) return columns.rightTools;
    const panels = columns.rightPanels;
    return {left:panels?panels.left+panels.width+COLUMN_GAP:main.left+main.width-5-widths.left,
      top:panels?.top??main.top,width:widths.left,height:panels?.height??main.height};
  }
  if (columns.rightPanels) return columns.rightPanels;
  const rail = columns.rightTools;
  return {left:rail?rail.left-COLUMN_GAP-widths.right:main.left+main.width-5-widths.right,
    top:rail?.top??main.top,width:widths.right,height:rail?.height??main.height};
}

function insertZone(rect:Rect, across:boolean, position:'before'|'after'):Rect {
  const zone = {...rect};
  if (across) { zone.width/=2; if (position==='after') zone.left+=zone.width; }
  else { zone.height/=2; if (position==='after') zone.top+=zone.height; }
  return zone;
}

export function resolveDrop(x:number, y:number, id:Panel, hit:DropHit|undefined, ctx:DropContext):Drop {
  const {viewport,ghost:shape} = ctx;
  const ghost:Rect = {
    left:clamp(x-shape.grabX,Math.max(0,viewport.width-shape.width)),
    top:clamp(y-shape.grabY,Math.max(60,viewport.height-shape.height),60),
    width:shape.width,height:shape.height,
  };
  const base = {ghost,x,y};
  if (hit && hit.tabs.includes(id)) {
    // Dropping back onto the panel's own group: stay docked/tabbed there,
    // except a lone floating panel, which simply moves with the cursor.
    if (hit.side==='float') return hit.tabs.length===1
      ? {...base,side:'float',kind:'float',zone:ghost}
      : {...base,side:'float',kind:'tab',target:hit.tabs.find(t=>t!==id),zone:hit.rect};
    const across = hit.side==='bottom';
    const ratio = across ? (x-hit.rect.left)/hit.rect.width : (y-hit.rect.top)/hit.rect.height;
    const position = ratio<.28 ? 'before' : ratio>.65 ? 'after' : undefined;
    if (!position || hit.tabs.length===1) {
      return hit.tabs.length===1
        ? {...base,side:hit.side,kind:'column',target:id,zone:columnZone(hit.side,id,ctx)}
        : {...base,side:hit.side,kind:'tab',target:hit.tabs.find(t=>t!==id),zone:hit.rect};
    }
    return {...base,side:hit.side,kind:'insert',target:hit.tabs.find(t=>t!==id),
      position,zone:insertZone(hit.rect,across,position)};
  }
  if (hit && hit.side!=='float') {
    const {side,rect} = hit;
    const across = side==='bottom';
    const ratio = across ? (x-rect.left)/rect.width : (y-rect.top)/rect.height;
    if (id==='tools' || hit.tabs.includes('tools')) {
      // Dropping on (or dragging) the toolbar docks beside it, in the
      // neighbouring column, never inside the tool rail itself.
      return {...base,side,kind:'column',target:hit.id,
        position:ratio<.5?'before':'after',zone:columnZone(side,id,ctx)};
    }
    const position = ratio<.28 ? 'before' : ratio>.65 ? 'after' : undefined;
    if (!position) return {...base,side,kind:'tab',target:hit.id,zone:rect};
    return {...base,side,kind:'insert',target:hit.id,position,zone:insertZone(rect,across,position)};
  }
  if (hit && id!=='tools' && !hit.tabs.includes('tools')) {
    return {...base,side:'float',kind:'tab',target:hit.id,zone:hit.rect};
  }
  // Edge zones reach a little past an existing column so docking beside it
  // does not require hitting the column or the screen edge exactly.
  const {columns} = ctx;
  const leftColumn = columns.leftPanels ?? columns.leftTools;
  const leftEdge = Math.max(72,leftColumn?leftColumn.left+leftColumn.width+16:72);
  const rightColumn = columns.rightPanels ?? columns.rightTools;
  const rightEdge = Math.min(viewport.width-72,rightColumn?rightColumn.left-16:viewport.width-72);
  const bottomEdge = Math.min(viewport.height-75,columns.bottom?columns.bottom.top-16:viewport.height-75);
  const side:Side = y>bottomEdge ? 'bottom'
    : x<leftEdge ? 'left'
    : x>rightEdge ? 'right' : 'float';
  if (side==='float') return {...base,side,kind:'float',zone:ghost};
  return {...base,side,kind:'column',zone:columnZone(side,id,ctx)};
}

const sideLabels = {left:'Esquerda',right:'Direita',bottom:'Embaixo',float:'Flutuar'};
export function dropHint(drop:Drop, id:Panel):string {
  if (drop.kind==='float') return sideLabels.float;
  if (drop.kind==='column') return id==='tools' ? names.tools+' · '+sideLabels[drop.side] : sideLabels[drop.side];
  if (drop.kind==='tab' || !drop.target) return 'Aba com '+names[drop.target??id];
  const before = drop.position==='before';
  return (drop.side==='bottom' ? (before?'À esquerda de ':'À direita de ')
    : (before?'Acima de ':'Abaixo de ')) + names[drop.target];
}

import { useHarmonyStore } from './useHarmonyStore';
import { makeSnapshot } from './storeHelpers';
import type { DrawingLayer } from '../types/harmony';

type Change = Partial<Pick<DrawingLayer, 'visible'|'locked'|'blendMode'|'opacity'|'maskLayerId'>>;
type Command = Change | { group: 'new' | 'remove' } | { folderId: string | null };

// Commit all affected rows in one history entry, preserving their stacking order.
export function editLayers(ids: string[], command: Command) {
  useHarmonyStore.setState(s => {
    const selected = new Set(ids);
    const members = s.layers.filter(l => selected.has(l.id));
    if (!members.length) return s;
    let layers: DrawingLayer[];
    let selection = {};
    if ('group' in command && command.group === 'remove') {
      const folder = members[0];
      if (members.length !== 1 || folder.type !== 'folder') return s;
      layers = s.layers.filter(l => l !== folder).map(l => l.parentId === folder.id ? {...l, parentId:null} : l);
      const next = s.layers.find(l => l.parentId === folder.id) ?? layers[0];
      if (!next) return s;
      selection = { activeLayerId:next.id, selectedLayerIds:[next.id] };
    } else if ('folderId' in command || 'group' in command) {
      if (members.some(l => l.type !== 'drawing')) return s;
      const parentId = 'folderId' in command ? command.folderId : crypto.randomUUID();
      const moved = members.map(l => ({...l, parentId}));
      layers = s.layers.filter(l => !selected.has(l.id));
      let index = s.layers.indexOf(members[0]);
      if ('group' in command) {
        const folder: DrawingLayer = {
          id:parentId!, type:'folder', name:'Grupo '+(1+s.layers.filter(l=>l.type==='folder').length),
          opacity:1, frames:{}, visible:true, locked:false, solo:false, tagColor:'#eab308', nodeX:120, nodeY:80
        };
        layers.splice(index,0,folder,...moved);
      } else {
        if (parentId) {
          index = layers.findIndex(l => l.id === parentId && l.type === 'folder');
          if (index < 0) return s;
          layers[index] = {...layers[index], collapsed:false};
          index++;
        } else if (members[0].parentId) {
          index = layers.findIndex(l => l.id === members[0].parentId);
          if (index < 0) return s;
        }
        layers.splice(index,0,...moved);
      }
    } else {
      layers = s.layers.map(l => selected.has(l.id) ? {...l,...command} : l);
    }
    return { ...selection, layers, undoStack:[...s.undoStack.slice(-39),makeSnapshot(s)], redoStack:[], isDirty:true };
  });
}

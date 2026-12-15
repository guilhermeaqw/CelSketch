import { pushHistory } from './historyBudget';
import { groupLayers, layerTree } from './layerMove';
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
      layers = s.layers.filter(l => l !== folder).map(l => l.parentId === folder.id ? {...l, parentId:folder.parentId ?? null} : l);
      const next = s.layers.find(l => l.parentId === folder.id) ?? layers[0];
      if (!next) return s;
      selection = { activeLayerId:next.id, selectedLayerIds:[next.id] };
    } else if ('group' in command) {
      const id = crypto.randomUUID();
      const grouped = groupLayers(s.layers,ids,id);
      if (!grouped) return s;
      layers = grouped;
      selection = {activeLayerId:id, selectedLayerIds:[id]};
    } else if ('folderId' in command) {
      const parentId = command.folderId;
      if (members.some(l=>l.type!=='drawing') || members.every(l=>(l.parentId ?? null)===parentId)) return s;
      if (parentId && !s.layers.some(l=>l.id===parentId && l.type==='folder')) return s;
      layers = layerTree(s.layers.map(l=>selected.has(l.id) ? {...l,parentId} :
        l.id===parentId ? {...l,collapsed:false} : l)).map(row=>row.layer);
    } else {
      layers = s.layers.map(l => selected.has(l.id) ? {...l,...command} : l);
    }
    return { ...selection, layers, undoStack:pushHistory(s.undoStack, makeSnapshot(s)), redoStack:[], isDirty:true };
  });
}

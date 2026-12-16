import { useState } from 'react';
import { Search } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

export function EmptyLayers({ close }: { close: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const layers = useHarmonyStore(s => expanded ? s.layers : null);
  const empty = layers?.filter(layer => layer.type === 'drawing' && !layer.background &&
    !layer.adjustment && Object.values(layer.frames).every(frame => !frame?.length)) ?? [];

  function reveal(id: string) {
    const state = useHarmonyStore.getState();
    const index = new Map(state.layers.map(layer => [layer.id, layer]));
    const visited = new Set<string>();
    let parent = index.get(id)?.parentId;
    while (parent && !visited.has(parent)) {
      visited.add(parent);
      const folder = index.get(parent);
      if (folder?.collapsed) state.toggleFolderCollapse(parent);
      parent = folder?.parentId;
    }
    close();
    state.setActiveLayer(id);
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        '.panel-layers [data-move-layer="' + CSS.escape(id) + '"] .layer-name'
      );
      row?.scrollIntoView({ block: 'nearest' });
      row?.focus({ preventScroll: true });
    });
  }

  return <>
    <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Search />Camadas vazias{expanded && ' · ' + empty.length}
    </button>
    {expanded && <div className="layer-empty-list">
      <p>Sem traços ou imagens em nenhum quadro.</p>
      {!empty.length && <p>Nenhuma encontrada.</p>}
      {empty.map(layer => <button key={layer.id} onClick={() => reveal(layer.id)}>
        <span title={layer.name}>{layer.name}</span>
      </button>)}
    </div>}
  </>;
}

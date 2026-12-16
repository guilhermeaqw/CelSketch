import { useCallback } from 'react';
import type { RefItem } from './types';
import type { useReferenceViewport } from './useReferenceViewport';

interface NoteOptions {
  getSpawnPos: ReturnType<typeof useReferenceViewport>['getSpawnPos'];
  setItems: React.Dispatch<React.SetStateAction<RefItem[]>>;
  setSelectedIds: (ids: string[]) => void;
  setEditingNoteId: (id: string | null) => void;
}

export function useBoardNotes({ getSpawnPos, setItems, setSelectedIds, setEditingNoteId }: NoteOptions) {
  const addTextNote = useCallback(
    (initialText = 'Nova nota de referência...\n(Duplo clique para editar)') => {
      setItems((prev) => {
        const pos = getSpawnPos(prev.length);
        const item: RefItem = {
          id: `ref-txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'text',
          text: initialText,
          noteColor: 'slate',
          fontSize: 13,
          x: pos.x,
          y: pos.y,
          w: 210,
          h: 110
        };
        setSelectedIds([item.id]);
        setEditingNoteId(item.id);
        return [...prev, item];
      });
    },
    [getSpawnPos]
  );

  function addChecklist() {
    const id = crypto.randomUUID();
    setItems(prev => [...prev, {
      id,
      kind: 'checklist',
      ...getSpawnPos(prev.length),
      w: 230,
      h: 155,
      tasks: [{ text: '', done: false }]
    }]);
    setSelectedIds([id]);
  }

  return { addTextNote, addChecklist };
}

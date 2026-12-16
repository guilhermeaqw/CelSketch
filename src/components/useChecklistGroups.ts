import { useState } from 'react';
import type { ChecklistGroup, TaskCategory } from '../types/harmony';
import type { useNotesScope } from './useNotesScope';

interface GroupOptions {
  categories: TaskCategory[];
  checklists: ChecklistGroup[];
  activeCategoryFilter: string;
  setActiveCategoryFilter: (id: string) => void;
  updateCurrentData: ReturnType<typeof useNotesScope>['updateCurrentData'];
}

export function useChecklistGroups({
  categories, checklists, activeCategoryFilter, setActiveCategoryFilter, updateCurrentData
}: GroupOptions) {
  const [creatingList, setCreatingList] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListCatId, setNewListCatId] = useState('geral');

  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editingListTitle, setEditingListTitle] = useState('');

  const handleCreateChecklist = () => {
    const title = newListTitle.trim() || `Checklist ${checklists.length + 1}`;
    const targetCat = categories.some((c) => c.id === newListCatId)
      ? newListCatId
      : activeCategoryFilter !== 'all' && categories.some((c) => c.id === activeCategoryFilter)
        ? activeCategoryFilter
        : categories[0]?.id || 'geral';
    const grp: ChecklistGroup = {
      id: `chk-grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      categoryId: targetCat,
      collapsed: false,
      items: []
    };
    updateCurrentData((prev) => ({
      ...prev,
      checklists: [...(prev.checklists || []), grp]
    }));
    if (activeCategoryFilter !== 'all') setActiveCategoryFilter(targetCat);
    setNewListTitle('');
    setCreatingList(false);
  };

  const toggleGroupCollapse = (groupId: string) => {
    updateCurrentData(
      (prev) => ({
        ...prev,
        checklists: (prev.checklists || []).map((g) =>
          g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
        )
      }),
      false
    );
  };

  const cycleGroupCategory = (groupId: string) => {
    if (categories.length <= 1) return;
    updateCurrentData((prev) => ({
      ...prev,
      checklists: (prev.checklists || []).map((g) => {
        if (g.id !== groupId) return g;
        const idx = categories.findIndex((c) => c.id === g.categoryId);
        const nextCat = categories[(idx + 1) % categories.length];
        return { ...g, categoryId: nextCat.id };
      })
    }));
  };

  const commitListRename = () => {
    if (!editingListId) return;
    const trimmed = editingListTitle.trim();
    if (trimmed) {
      updateCurrentData((prev) => ({
        ...prev,
        checklists: (prev.checklists || []).map((g) =>
          g.id === editingListId ? { ...g, title: trimmed } : g
        )
      }));
    }
    setEditingListId(null);
  };

  const deleteChecklistGroup = (groupId: string) => {
    updateCurrentData((prev) => {
      const remaining = (prev.checklists || []).filter((g) => g.id !== groupId);
      if (remaining.length === 0) {
        return {
          ...prev,
          checklists: [
            {
              id: 'chk-main',
              title: 'Checklist Principal',
              categoryId: categories[0]?.id || 'geral',
              collapsed: false,
              items: []
            }
          ]
        };
      }
      return { ...prev, checklists: remaining };
    });
  };

  const clearDoneInGroup = (groupId: string) => {
    updateCurrentData((prev) => ({
      ...prev,
      checklists: (prev.checklists || []).map((g) => {
        if (g.id !== groupId) return g;
        const filterActive = activeCategoryFilter !== 'all' && g.categoryId !== activeCategoryFilter;
        return {
          ...g,
          items: g.items.filter((it) => {
            if (!it.done) return true;
            if (filterActive && it.tag !== activeCategoryFilter) return true;
            return false;
          })
        };
      })
    }));
  };

  return {
    creatingList, setCreatingList, newListTitle, setNewListTitle, newListCatId, setNewListCatId,
    editingListId, setEditingListId, editingListTitle, setEditingListTitle,
    handleCreateChecklist, toggleGroupCollapse, cycleGroupCategory,
    commitListRename, deleteChecklistGroup, clearDoneInGroup
  };
}

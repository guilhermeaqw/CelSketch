import { useState } from 'react';
import type { ChecklistItem, TaskCategory } from '../types/harmony';
import type { useNotesScope } from './useNotesScope';

export function useChecklistTasks(
  categories: TaskCategory[],
  activeCategoryFilter: string,
  updateCurrentData: ReturnType<typeof useNotesScope>['updateCurrentData']
) {
  // Per-checklist task input drafts
  const [taskDrafts, setTaskDrafts] = useState<Record<string, string>>({});
  const [taskTagDrafts, setTaskTagDrafts] = useState<Record<string, string>>({});

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskText, setEditingTaskText] = useState('');

  // --- Task Item actions ---
  const handleAddTask = (groupId: string, defaultCatId?: string) => {
    const text = (taskDrafts[groupId] || '').trim();
    if (!text) return;
    const chosenCat =
      taskTagDrafts[groupId] ||
      (activeCategoryFilter !== 'all' ? activeCategoryFilter : defaultCatId) ||
      categories[0]?.id ||
      'geral';
    const item: ChecklistItem = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      done: false,
      tag: chosenCat
    };
    updateCurrentData((prev) => ({
      ...prev,
      checklists: (prev.checklists || []).map((g) =>
        g.id === groupId ? { ...g, collapsed: false, items: [...g.items, item] } : g
      )
    }));
    setTaskDrafts((d) => ({ ...d, [groupId]: '' }));
  };

  const toggleTask = (groupId: string, itemId: string) => {
    updateCurrentData((prev) => ({
      ...prev,
      checklists: (prev.checklists || []).map((g) =>
        g.id === groupId
          ? { ...g, items: g.items.map((it) => (it.id === itemId ? { ...it, done: !it.done } : it)) }
          : g
      )
    }));
  };

  const cycleTaskCategory = (groupId: string, itemId: string) => {
    if (categories.length <= 1) return;
    updateCurrentData((prev) => ({
      ...prev,
      checklists: (prev.checklists || []).map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          items: g.items.map((it) => {
            if (it.id !== itemId) return it;
            const idx = categories.findIndex((c) => c.id === it.tag);
            const nextCat = categories[(idx + 1) % categories.length];
            return { ...it, tag: nextCat.id };
          })
        };
      })
    }));
  };

  const deleteTask = (groupId: string, itemId: string) => {
    updateCurrentData((prev) => ({
      ...prev,
      checklists: (prev.checklists || []).map((g) =>
        g.id === groupId ? { ...g, items: g.items.filter((it) => it.id !== itemId) } : g
      )
    }));
  };

  const commitTaskEdit = (groupId: string) => {
    if (!editingTaskId) return;
    const trimmed = editingTaskText.trim();
    if (trimmed) {
      updateCurrentData((prev) => ({
        ...prev,
        checklists: (prev.checklists || []).map((g) =>
          g.id === groupId
            ? {
                ...g,
                items: g.items.map((it) => (it.id === editingTaskId ? { ...it, text: trimmed } : it))
              }
            : g
        )
      }));
    }
    setEditingTaskId(null);
  };

  return {
    taskDrafts, setTaskDrafts, taskTagDrafts, setTaskTagDrafts,
    editingTaskId, setEditingTaskId, editingTaskText, setEditingTaskText,
    handleAddTask, toggleTask, cycleTaskCategory, deleteTask, commitTaskEdit
  };
}

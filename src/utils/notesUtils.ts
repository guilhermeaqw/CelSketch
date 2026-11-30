import type { ChecklistGroup, ChecklistItem, SceneNotesData, TaskCategory } from '../types/harmony';

export const DEFAULT_TASK_CATEGORIES: TaskCategory[] = [
  { id: 'geral', name: 'Geral', color: '#94a3b8' },
  { id: 'line', name: 'Lineart', color: '#3b82f6' },
  { id: 'cor', name: 'Cor', color: '#ec4899' },
  { id: 'anim', name: 'Animação', color: '#10b981' },
  { id: 'cenario', name: 'Cenário', color: '#f59e0b' }
];

export const CATEGORY_COLOR_SWATCHES = [
  '#3b82f6',
  '#ec4899',
  '#10b981',
  '#f59e0b',
  '#a855f7',
  '#06b6d4',
  '#ef4444',
  '#94a3b8'
];

export function normalizeSceneNotes(raw?: Partial<SceneNotesData> | null): SceneNotesData {
  const notes = typeof raw?.notes === 'string' ? raw.notes : '';
  const legacyChecklist: ChecklistItem[] = Array.isArray(raw?.checklist)
    ? raw.checklist.filter((it): it is ChecklistItem => Boolean(it && typeof it === 'object' && typeof it.text === 'string'))
    : [];

  const parsedCategories: TaskCategory[] = Array.isArray(raw?.categories)
    ? raw.categories
        .filter((c) => Boolean(c && typeof c === 'object' && typeof c.id === 'string' && typeof c.name === 'string'))
        .map((c) => ({
          id: c.id,
          name: c.name,
          color: typeof c.color === 'string' && c.color.trim() ? c.color : '#94a3b8'
        }))
    : [];
  const categories: TaskCategory[] =
    parsedCategories.length > 0 ? parsedCategories : DEFAULT_TASK_CATEGORIES.map((c) => ({ ...c }));

  let checklists: ChecklistGroup[];
  const validRawGroups = Array.isArray(raw?.checklists)
    ? raw.checklists.filter((g): g is ChecklistGroup => Boolean(g && typeof g === 'object'))
    : [];

  if (validRawGroups.length > 0) {
    checklists = validRawGroups.map((grp, idx) => ({
      id: typeof grp.id === 'string' && grp.id ? grp.id : `chk-grp-${idx}`,
      title: typeof grp.title === 'string' && grp.title.trim() ? grp.title : `Checklist ${idx + 1}`,
      categoryId: typeof grp.categoryId === 'string' ? grp.categoryId : undefined,
      collapsed: Boolean(grp.collapsed),
      items: Array.isArray(grp.items)
        ? grp.items.filter((it): it is ChecklistItem => Boolean(it && typeof it === 'object' && typeof it.text === 'string'))
        : []
    }));
  } else {
    checklists = [
      {
        id: 'chk-main',
        title: 'Checklist Principal',
        categoryId: categories[0]?.id || 'geral',
        collapsed: false,
        items: legacyChecklist
      }
    ];
  }

  // Keep flat `checklist` synced for full backward compatibility
  const flatChecklist = checklists.flatMap((g) => g.items);

  return {
    notes,
    checklist: flatChecklist,
    checklists,
    categories
  };
}

export function countPendingTasks(data?: Partial<SceneNotesData> | null): number {
  if (!data || typeof data !== 'object') return 0;
  if (Array.isArray(data.checklists) && data.checklists.length > 0) {
    let count = 0;
    for (const grp of data.checklists) {
      if (!grp || !Array.isArray(grp.items)) continue;
      for (const it of grp.items) {
        if (it && !it.done) count++;
      }
    }
    return count;
  }
  if (Array.isArray(data.checklist)) {
    return data.checklist.filter((it) => Boolean(it && !it.done)).length;
  }
  return 0;
}

export function hexToSoftBg(hex: string, alpha = 0.18): string {
  if (typeof hex !== 'string') return `rgba(148, 163, 184, ${alpha})`;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(148, 163, 184, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return `rgba(148, 163, 184, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

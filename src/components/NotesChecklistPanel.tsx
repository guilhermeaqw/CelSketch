import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  Globe,
  ListChecks,
  Plus,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { ChecklistGroup, ChecklistItem, SceneNotesData, TaskCategory } from '../types/harmony';
import {
  CATEGORY_COLOR_SWATCHES,
  countPendingTasks,
  hexToSoftBg,
  normalizeSceneNotes
} from '../utils/notesUtils';

const GLOBAL_NOTES_KEY = 'celsketch_global_notes_v1';

function loadGlobalNotes(): SceneNotesData {
  try {
    const raw = localStorage.getItem(GLOBAL_NOTES_KEY);
    if (!raw) return normalizeSceneNotes(null);
    return normalizeSceneNotes(JSON.parse(raw));
  } catch {
    return normalizeSceneNotes(null);
  }
}

function saveGlobalNotes(data: SceneNotesData): void {
  try {
    localStorage.setItem(GLOBAL_NOTES_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

export const NotesChecklistPanel: React.FC = () => {
  const { activeSceneId, projectName, rawSceneNotes, setSceneNotes } = useHarmonyStore(
    useShallow((s) => ({
      activeSceneId: s.activeSceneId,
      projectName: s.projectName,
      rawSceneNotes: s.sceneNotes,
      setSceneNotes: s.setSceneNotes
    }))
  );

  const [scope, setScope] = useState<'scene' | 'global'>('scene');
  const [globalData, setGlobalData] = useState<SceneNotesData>(() => loadGlobalNotes());
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('all');

  // Inline creators
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);

  const [creatingList, setCreatingList] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListCatId, setNewListCatId] = useState('geral');

  // Per-checklist task input drafts
  const [taskDrafts, setTaskDrafts] = useState<Record<string, string>>({});
  const [taskTagDrafts, setTaskTagDrafts] = useState<Record<string, string>>({});

  // Inline edits (task text or checklist title)
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskText, setEditingTaskText] = useState('');
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editingListTitle, setEditingListTitle] = useState('');

  const [notesExpanded, setNotesExpanded] = useState(true);

  useEffect(() => {
    const t = window.setTimeout(() => saveGlobalNotes(globalData), 200);
    return () => window.clearTimeout(t);
  }, [globalData]);

  // Reset per-scene transient filters/edits when switching scene tabs or scope so Scene B isn't stuck on a Scene A custom category!
  useEffect(() => {
    setActiveCategoryFilter('all');
    setEditingTaskId(null);
    setEditingListId(null);
    setCreatingList(false);
    setCreatingCat(false);
    setNewListCatId('geral');
    setTaskTagDrafts({});
  }, [activeSceneId, scope]);

  const sceneData = useMemo(() => normalizeSceneNotes(rawSceneNotes), [rawSceneNotes]);
  const currentData = scope === 'global' ? globalData : sceneData;
  const categories = currentData.categories || [];
  const checklists = currentData.checklists || [];

  const updateCurrentData = (updater: (prev: SceneNotesData) => SceneNotesData, markDirty = true) => {
    const next = normalizeSceneNotes(updater(currentData));
    if (scope === 'global') {
      setGlobalData(next);
    } else {
      setSceneNotes(next, markDirty);
    }
  };

  const getCategory = (catId?: string): TaskCategory => {
    return (
      categories.find((c) => c.id === catId) ||
      categories[0] || { id: 'geral', name: 'Geral', color: '#94a3b8' }
    );
  };

  // --- Category actions ---
  const handleCreateCategory = () => {
    const name = newCatName.trim();
    if (!name) return;
    const id = `cat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    updateCurrentData((prev) => ({
      ...prev,
      categories: [...(prev.categories || []), { id, name, color: newCatColor }]
    }));
    setNewCatName('');
    setCreatingCat(false);
    setActiveCategoryFilter(id);
  };

  const handleDeleteCategory = (catId: string) => {
    if (categories.length <= 1) return;
    const fallbackId = categories.find((c) => c.id !== catId)?.id || 'geral';
    updateCurrentData((prev) => ({
      ...prev,
      categories: (prev.categories || []).filter((c) => c.id !== catId),
      checklists: (prev.checklists || []).map((grp) => ({
        ...grp,
        categoryId: grp.categoryId === catId ? fallbackId : grp.categoryId,
        items: grp.items.map((it) => (it.tag === catId ? { ...it, tag: fallbackId } : it))
      }))
    }));
    if (activeCategoryFilter === catId) setActiveCategoryFilter('all');
    if (newListCatId === catId) setNewListCatId(fallbackId);
    setTaskTagDrafts((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (v === catId) next[k] = fallbackId;
      }
      return next;
    });
  };

  // --- Checklist Group actions ---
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

  const scenePending = countPendingTasks(sceneData);
  const globalPending = countPendingTasks(globalData);

  const allItems = checklists.flatMap((g) => g.items);
  const totalTasks = allItems.length;
  const doneTasks = allItems.filter((it) => it.done).length;

  // Filter checklists cleanly when a category chip is selected
  const visibleChecklists = useMemo(() => {
    if (activeCategoryFilter === 'all') return checklists;
    return checklists.filter(
      (g) =>
        g.categoryId === activeCategoryFilter ||
        g.items.some((it) => it.tag === activeCategoryFilter)
    );
  }, [checklists, activeCategoryFilter]);

  return (
    <div
      data-notes-panel="true"
      className="right-pane"
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: '#22252d',
        overflow: 'hidden'
      }}
    >
      {/* Scope Tabs (matches Colour / Brushes / Tool Properties panel-tabs!) */}
      <div className="panel-tabs" style={{ flexShrink: 0 }}>
        <button
          data-notes-tab="scene"
          onClick={() => {
            setScope('scene');
            setActiveCategoryFilter('all');
          }}
          className={`panel-tab ${scope === 'scene' ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', gap: 5 }}
          title="Salvo dentro do arquivo .celsketch desta cena"
        >
          <FolderOpen size={11.5} />
          <span style={{ maxWidth: 112, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Cena: {projectName}
          </span>
          {scenePending > 0 && (
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                padding: '0 5px',
                borderRadius: 99,
                background: 'rgba(59,130,246,0.28)',
                color: '#bfdbfe'
              }}
            >
              {scenePending}
            </span>
          )}
        </button>
        <button
          data-notes-tab="global"
          onClick={() => {
            setScope('global');
            setActiveCategoryFilter('all');
          }}
          className={`panel-tab ${scope === 'global' ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', gap: 5 }}
          title="Tarefas e anotações globais — disponíveis em qualquer cena"
        >
          <Globe size={11.5} />
          <span>Geral</span>
          {globalPending > 0 && (
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                padding: '0 5px',
                borderRadius: 99,
                background: 'rgba(16,185,129,0.26)',
                color: '#a7f3d0'
              }}
            >
              {globalPending}
            </span>
          )}
        </button>
      </div>

      {/* Category Filter & Custom Category Creator */}
      <div
        style={{
          padding: '7px 8px',
          background: '#1c1f27',
          borderBottom: '1px solid #2d3240',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          flexShrink: 0
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#9ca3af',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4
            }}
          >
            <Tag size={10} />
            Categorias
          </span>
          <button
            data-new-category-btn="true"
            className="icon-btn"
            onClick={() => setCreatingCat((v) => !v)}
            style={{ height: 20, fontSize: 10, padding: '0 6px', gap: 3 }}
            title="Criar nova categoria personalizada"
          >
            <Plus size={10} />
            <span>Categoria</span>
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          <button
            data-category-chip="all"
            onClick={() => setActiveCategoryFilter('all')}
            style={{
              height: 20,
              padding: '0 7px',
              borderRadius: 99,
              border: `1px solid ${activeCategoryFilter === 'all' ? '#3b82f6' : '#353b4a'}`,
              background: activeCategoryFilter === 'all' ? 'rgba(59,130,246,0.22)' : '#252934',
              color: activeCategoryFilter === 'all' ? '#dbeafe' : '#9ca3af',
              fontSize: 10,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Todas
          </button>
          {categories.map((cat) => {
            const selected = activeCategoryFilter === cat.id;
            return (
              <div
                key={cat.id}
                data-category-chip={cat.id}
                onClick={() => setActiveCategoryFilter(selected ? 'all' : cat.id)}
                style={{
                  height: 20,
                  padding: '0 6px',
                  borderRadius: 99,
                  border: `1px solid ${selected ? cat.color : '#343a49'}`,
                  background: selected ? hexToSoftBg(cat.color, 0.25) : '#252934',
                  color: selected ? '#fff' : '#cbd5e1',
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 99,
                    background: cat.color,
                    flexShrink: 0
                  }}
                />
                <span>{cat.name}</span>
                {categories.length > 1 && cat.id !== 'geral' && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteCategory(cat.id);
                    }}
                    title={`Remover categoria "${cat.name}"`}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center'
                    }}
                  >
                    <X size={9} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {creatingCat && (
          <div
            style={{
              background: '#232732',
              border: '1px solid #3b4254',
              borderRadius: 6,
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 6
            }}
          >
            <div style={{ display: 'flex', gap: 4 }}>
              <input
                data-new-category-input="true"
                autoFocus
                type="text"
                className="harmony-input"
                placeholder="Nome da categoria (ex: Personagem)..."
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateCategory();
                  } else if (e.key === 'Escape') {
                    setCreatingCat(false);
                  }
                }}
                style={{ flex: 1, height: 24, fontSize: 11, padding: '0 7px' }}
              />
              <button
                data-save-category-btn="true"
                className="icon-btn active"
                onClick={handleCreateCategory}
                style={{ height: 24, padding: '0 8px', fontSize: 10.5 }}
              >
                Criar
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ fontSize: 10, color: '#9ca3af' }}>Cor:</span>
              {CATEGORY_COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  onClick={() => setNewCatColor(swatch)}
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 99,
                    background: swatch,
                    border: newCatColor === swatch ? '2px solid #fff' : '1px solid rgba(0,0,0,0.4)',
                    cursor: 'pointer',
                    padding: 0
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Scrollable Body: Multiple Checklists */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 8
        }}
      >
        {/* Checklists Section Header + "+ Checklist" */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#9ca3af',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4
            }}
          >
            <ListChecks size={11} />
            Checklists {totalTasks > 0 ? `(${doneTasks}/${totalTasks})` : `(${checklists.length})`}
          </span>
          <button
            data-new-checklist-btn="true"
            className="icon-btn active"
            onClick={() => {
              setCreatingList((v) => !v);
              setNewListCatId(activeCategoryFilter !== 'all' ? activeCategoryFilter : categories[0]?.id || 'geral');
            }}
            style={{ height: 21, fontSize: 10, padding: '0 7px', gap: 3 }}
            title="Criar um novo checklist nesta aba"
          >
            <Plus size={11} />
            <span>Checklist</span>
          </button>
        </div>

        {/* Inline New Checklist Creator */}
        {creatingList && (
          <div
            style={{
              background: '#1b1e26',
              border: '1px solid #3a86ff',
              borderRadius: 6,
              padding: 7,
              display: 'flex',
              flexDirection: 'column',
              gap: 6
            }}
          >
            <input
              data-new-checklist-input="true"
              autoFocus
              type="text"
              className="harmony-input"
              placeholder="Nome do checklist (ex: Rough, Personagem, Revisão)..."
              value={newListTitle}
              onChange={(e) => setNewListTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateChecklist();
                } else if (e.key === 'Escape') {
                  setCreatingList(false);
                }
              }}
              style={{ width: '100%', height: 25, fontSize: 11, padding: '0 7px' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <select
                value={newListCatId}
                onChange={(e) => setNewListCatId(e.target.value)}
                className="harmony-input"
                style={{ flex: 1, height: 23, fontSize: 10.5, padding: '0 4px' }}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                className="icon-btn"
                onClick={() => setCreatingList(false)}
                style={{ height: 23, fontSize: 10.5, padding: '0 7px' }}
              >
                Cancelar
              </button>
              <button
                data-save-checklist-btn="true"
                className="icon-btn active"
                onClick={handleCreateChecklist}
                style={{ height: 23, fontSize: 10.5, padding: '0 9px' }}
              >
                Criar
              </button>
            </div>
          </div>
        )}

        {/* Checklist Cards */}
        {visibleChecklists.length === 0 ? (
          <div
            style={{
              color: '#6b7280',
              fontSize: 11,
              textAlign: 'center',
              padding: '16px 8px',
              border: '1px dashed #323846',
              borderRadius: 6
            }}
          >
            Nenhum checklist nesta categoria.
            <br />
            <span style={{ fontSize: 10 }}>Clique em "+ Checklist" para criar um novo.</span>
          </div>
        ) : (
          visibleChecklists.map((grp) => {
            const grpCat = getCategory(grp.categoryId);
            const grpTotal = grp.items.length;
            const grpDone = grp.items.filter((it) => it.done).length;
            const grpPct = grpTotal > 0 ? Math.round((grpDone / grpTotal) * 100) : 0;
            const displayedItems =
              activeCategoryFilter === 'all' || grp.categoryId === activeCategoryFilter
                ? grp.items
                : grp.items.filter((it) => it.tag === activeCategoryFilter);

            const selectedAddTag =
              taskTagDrafts[grp.id] ||
              (activeCategoryFilter !== 'all' ? activeCategoryFilter : grp.categoryId) ||
              categories[0]?.id ||
              'geral';

            return (
              <div
                key={grp.id}
                data-checklist-group={grp.id}
                style={{
                  background: '#1a1d24',
                  border: '1px solid #2e3442',
                  borderLeft: `3px solid ${grpCat.color}`,
                  borderRadius: 6,
                  overflow: 'hidden',
                  flexShrink: 0
                }}
              >
                {/* Checklist Group Header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 7px',
                    background: '#1f232c',
                    borderBottom: grp.collapsed ? 'none' : '1px solid #2a2f3d'
                  }}
                >
                  <button
                    onClick={() => toggleGroupCollapse(grp.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#9ca3af',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center'
                    }}
                  >
                    {grp.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </button>

                  {editingListId === grp.id ? (
                    <input
                      autoFocus
                      className="harmony-input"
                      value={editingListTitle}
                      onChange={(e) => setEditingListTitle(e.target.value)}
                      onBlur={commitListRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitListRename();
                        else if (e.key === 'Escape') setEditingListId(null);
                      }}
                      style={{ flex: 1, height: 20, fontSize: 11, padding: '0 5px' }}
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        setEditingListId(grp.id);
                        setEditingListTitle(grp.title);
                      }}
                      title="Duplo clique para renomear o checklist"
                      style={{
                        flex: 1,
                        fontSize: 11.5,
                        fontWeight: 700,
                        color: '#e5e7eb',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: 'text'
                      }}
                    >
                      {grp.title}
                    </span>
                  )}

                  <button
                    onClick={() => cycleGroupCategory(grp.id)}
                    title={`Categoria do checklist: ${grpCat.name} (clique para trocar)`}
                    style={{
                      fontSize: 9,
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: 4,
                      background: hexToSoftBg(grpCat.color, 0.2),
                      color: grpCat.color,
                      border: `1px solid ${hexToSoftBg(grpCat.color, 0.45)}`,
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                  >
                    {grpCat.name}
                  </button>

                  <span style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, flexShrink: 0 }}>
                    {grpDone}/{grpTotal}
                  </span>

                  <button
                    onClick={() => deleteChecklistGroup(grp.id)}
                    title="Excluir este checklist"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#6b7280',
                      cursor: 'pointer',
                      padding: 1,
                      display: 'inline-flex',
                      alignItems: 'center'
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>

                {/* Progress Bar */}
                {grpTotal > 0 && (
                  <div style={{ height: 3, background: '#262b36' }}>
                    <div
                      style={{
                        width: `${grpPct}%`,
                        height: '100%',
                        background: grpPct === 100 ? '#10b981' : grpCat.color,
                        transition: 'width 180ms ease'
                      }}
                    />
                  </div>
                )}

                {/* Checklist Items + Add Row */}
                {!grp.collapsed && (
                  <div style={{ padding: 7, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <select
                        value={selectedAddTag}
                        onChange={(e) =>
                          setTaskTagDrafts((prev) => ({ ...prev, [grp.id]: e.target.value }))
                        }
                        className="harmony-input"
                        style={{ width: 68, height: 24, fontSize: 10, padding: '0 3px' }}
                        title="Categoria da tarefa"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <input
                        data-new-task-input="true"
                        data-group-id={grp.id}
                        type="text"
                        className="harmony-input"
                        placeholder="Nova tarefa..."
                        value={taskDrafts[grp.id] || ''}
                        onChange={(e) =>
                          setTaskDrafts((prev) => ({ ...prev, [grp.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTask(grp.id, grp.categoryId);
                          }
                        }}
                        style={{ flex: 1, height: 24, fontSize: 11, padding: '0 7px' }}
                      />
                      <button
                        data-add-task-btn="true"
                        data-group-id={grp.id}
                        className="icon-btn active"
                        onClick={() => handleAddTask(grp.id, grp.categoryId)}
                        title="Adicionar tarefa"
                        style={{ height: 24, padding: '0 6px' }}
                      >
                        <Plus size={12} />
                      </button>
                    </div>

                    {displayedItems.length === 0 ? (
                      <div style={{ fontSize: 10.5, color: '#6b7280', textAlign: 'center', padding: '6px 4px' }}>
                        Nenhuma tarefa neste checklist.
                      </div>
                    ) : (
                      displayedItems.map((item) => {
                        const itemCat = getCategory(item.tag);
                        return (
                          <div
                            key={item.id}
                            data-checklist-item={item.done ? 'done' : 'todo'}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '4px 6px',
                              background: item.done ? 'rgba(30, 35, 46, 0.5)' : '#212530',
                              border: '1px solid #2d3342',
                              borderRadius: 4
                            }}
                          >
                            <button
                              onClick={() => toggleTask(grp.id, item.id)}
                              style={{
                                width: 15,
                                height: 15,
                                borderRadius: 3,
                                border: `1.5px solid ${item.done ? '#10b981' : '#5b667d'}`,
                                background: item.done ? '#10b981' : 'transparent',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: '#06281e',
                                cursor: 'pointer',
                                padding: 0,
                                flexShrink: 0
                              }}
                            >
                              {item.done && <Check size={10} strokeWidth={3} />}
                            </button>

                            {editingTaskId === item.id ? (
                              <input
                                autoFocus
                                className="harmony-input"
                                value={editingTaskText}
                                onChange={(e) => setEditingTaskText(e.target.value)}
                                onBlur={() => commitTaskEdit(grp.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitTaskEdit(grp.id);
                                  else if (e.key === 'Escape') setEditingTaskId(null);
                                }}
                                style={{ flex: 1, height: 20, fontSize: 11, padding: '0 5px' }}
                              />
                            ) : (
                              <span
                                onDoubleClick={() => {
                                  setEditingTaskId(item.id);
                                  setEditingTaskText(item.text);
                                }}
                                title="Duplo clique para editar"
                                style={{
                                  flex: 1,
                                  fontSize: 11,
                                  color: item.done ? '#6b7280' : '#e5e7eb',
                                  textDecoration: item.done ? 'line-through' : 'none',
                                  wordBreak: 'break-word',
                                  cursor: 'text'
                                }}
                              >
                                {item.text}
                              </span>
                            )}

                            <button
                              onClick={() => cycleTaskCategory(grp.id, item.id)}
                              title={`Categoria: ${itemCat.name} (clique para trocar)`}
                              style={{
                                fontSize: 9,
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: 4,
                                background: hexToSoftBg(itemCat.color, 0.2),
                                color: itemCat.color,
                                border: 'none',
                                cursor: 'pointer',
                                flexShrink: 0
                              }}
                            >
                              {itemCat.name}
                            </button>

                            <button
                              onClick={() => deleteTask(grp.id, item.id)}
                              title="Remover tarefa"
                              style={{
                                background: 'none',
                                border: 'none',
                                color: '#6b7280',
                                cursor: 'pointer',
                                padding: 1,
                                display: 'flex',
                                alignItems: 'center',
                                flexShrink: 0
                              }}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        );
                      })
                    )}

                    {grpDone > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => clearDoneInGroup(grp.id)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#94a3b8',
                            fontSize: 10,
                            cursor: 'pointer',
                            padding: 0
                          }}
                        >
                          Limpar concluídas ({grpDone})
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Collapsible Freeform Notes Section at Bottom */}
      <div
        style={{
          borderTop: '1px solid #2e3442',
          background: '#1c1f27',
          padding: '6px 8px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          flexShrink: 0
        }}
      >
        <button
          onClick={() => setNotesExpanded((v) => !v)}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            color: '#9ca3af',
            fontSize: 10,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.04em'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <FileText size={11} />
            Anotações ({scope === 'scene' ? 'Cena' : 'Geral'})
          </span>
          {notesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>

        {notesExpanded && (
          <textarea
            data-notes-textarea="true"
            value={currentData.notes}
            onChange={(e) =>
              updateCurrentData((prev) => ({
                ...prev,
                notes: e.target.value
              }))
            }
            placeholder={
              scope === 'scene'
                ? 'Anotações desta cena (roteiro, timing, paleta, correções)...'
                : 'Anotações gerais dos seus projetos (visíveis em qualquer cena)...'
            }
            style={{
              width: '100%',
              height: 92,
              resize: 'vertical',
              minHeight: 62,
              maxHeight: 200,
              background: '#14171e',
              border: '1px solid #2f3545',
              borderRadius: 5,
              color: '#e5e7eb',
              fontSize: 11.5,
              lineHeight: 1.45,
              padding: '6px 8px',
              outline: 'none',
              fontFamily: 'inherit',
              boxSizing: 'border-box'
            }}
          />
        )}
      </div>
    </div>
  );
};

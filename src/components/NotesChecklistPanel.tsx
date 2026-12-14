import './NotesChecklistPanel.css';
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

  // Reset per-scene transient filters/edits when switching scene tabs or scope so Scene B isn't stuck on a Scene A custom category!
  useEffect(() => {
    setActiveCategoryFilter('all');
    setEditingTaskId(null);
    setEditingListId(null);
    setCreatingList(false);
    setCreatingCat(false);
    setNewListCatId('geral');
    setTaskDrafts({}); setTaskTagDrafts({}); setNewListTitle(''); setNewCatName('');
  }, [activeSceneId, scope]);

  const sceneData = useMemo(() => normalizeSceneNotes(rawSceneNotes), [rawSceneNotes]);
  const currentData = scope === 'global' ? globalData : sceneData;
  const categories = currentData.categories || [];
  const checklists = currentData.checklists || [];

  const updateCurrentData = (updater: (prev: SceneNotesData) => SceneNotesData, markDirty = true) => {
    const next = normalizeSceneNotes(updater(currentData));
    if (scope === 'global') {
      saveGlobalNotes(next); setGlobalData(next);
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

  const percent = totalTasks ? Math.round(doneTasks * 100 / totalTasks) : 0;
  const options = categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>);
  const arrow = (open:boolean) => open ? <ChevronDown/> : <ChevronRight/>;
  const badge = (cat:TaskCategory, change:()=>void) => (
    <button className="nc-tag" title={cat.name + ' · Clique para trocar de categoria'} onClick={change}>
      <i style={{background:cat.color}}/><span>{cat.name}</span>
    </button>
  );

  return (
    <div data-notes-panel="true" className="nc">
      <div className="nc-tabs">
        {(['scene','global'] as const).map(key => {
          const scene = key === 'scene';
          const count = scene ? scenePending : globalPending;
          return <button key={key} data-notes-tab={key} aria-pressed={scope===key}
            title={scene ? projectName : 'Disponível em todas as cenas'} onClick={()=>setScope(key)}>
            {scene ? <FolderOpen/> : <Globe/>}
            {scene ? 'Cena' : 'Geral'}{count>0 && <small>{count}</small>}
          </button>;
        })}
      </div>
      <div className="nc-scroll">
        <div className="nc-row nc-summary">
          <ListChecks/><strong title={scope==='scene'?projectName:undefined}>
            {scope==='scene'?projectName || 'Cena atual':'Todas as cenas'}
          </strong>
          <small>{doneTasks} de {totalTasks} concluídas</small>
        </div>
        <div className="nc-track"><div style={{width:percent+'%'}}/></div>
        <div className="nc-row nc-actions">
          <button className="nc-primary" data-new-checklist-btn="true" aria-expanded={creatingList}
            onClick={()=>{
              setCreatingCat(false);
              setNewListCatId(activeCategoryFilter==='all'?getCategory('geral').id:activeCategoryFilter);
              setCreatingList(!creatingList);
            }}><Plus/>Checklist</button>
          <button data-new-category-btn="true" aria-expanded={creatingCat}
            onClick={()=>{setCreatingList(false);setCreatingCat(!creatingCat)}}><Tag/>Categoria</button>
        </div>
        {creatingCat && <form onSubmit={e=>{e.preventDefault();handleCreateCategory()}}
          onKeyDown={e=>{if(e.key==='Escape')setCreatingCat(false)}}>
          <div className="nc-row">
            <input data-new-category-input="true" autoFocus placeholder="Nome da categoria" aria-label="Nome da categoria"
              value={newCatName} onChange={e=>setNewCatName(e.target.value)}/>
            <button type="button" title="Cancelar" onClick={()=>setCreatingCat(false)}><X/></button>
          </div>
          <div className="nc-row nc-wrap">
            {CATEGORY_COLOR_SWATCHES.map(color=><button type="button" key={color} className="nc-color"
              title={color} aria-pressed={color===newCatColor} onClick={()=>setNewCatColor(color)}>
              <i style={{background:color}}/>
            </button>)}
            <button data-save-category-btn="true" className="nc-primary" disabled={!newCatName.trim()}>Criar</button>
          </div>
        </form>}
        {creatingList && <form onSubmit={e=>{e.preventDefault();handleCreateChecklist()}}
          onKeyDown={e=>{if(e.key==='Escape')setCreatingList(false)}}>
          <input data-new-checklist-input="true" autoFocus placeholder="Nome do checklist" aria-label="Nome do checklist"
            value={newListTitle} onChange={e=>setNewListTitle(e.target.value)}/>
          <div className="nc-row">
            <select aria-label="Categoria da lista" value={newListCatId} onChange={e=>setNewListCatId(e.target.value)}>{options}</select>
            <button type="button" title="Cancelar" onClick={()=>setCreatingList(false)}><X/></button>
            <button data-save-checklist-btn="true" className="nc-primary">Criar</button>
          </div>
        </form>}
        <div className="nc-row nc-wrap nc-filters">
          <button data-category-chip="all" aria-pressed={activeCategoryFilter==='all'}
            onClick={()=>setActiveCategoryFilter('all')}>Todas</button>
          {categories.map(c=><button key={c.id} data-category-chip={c.id} title={c.name}
            aria-pressed={activeCategoryFilter===c.id}
            onClick={()=>setActiveCategoryFilter(activeCategoryFilter===c.id?'all':c.id)}>
            <i style={{background:c.color}}/><span>{c.name}</span>
          </button>)}
          {activeCategoryFilter!=='all' && activeCategoryFilter!=='geral' && categories.length>1 &&
            <button className="nc-delete" title="Excluir categoria selecionada"
              onClick={()=>handleDeleteCategory(activeCategoryFilter)}><Trash2/></button>}
        </div>
        {!visibleChecklists.length && <p>Nenhum checklist nesta categoria.</p>}
        {visibleChecklists.map(g=>{
          const items = activeCategoryFilter==='all'||g.categoryId===activeCategoryFilter
            ? g.items : g.items.filter(t=>t.tag===activeCategoryFilter);
          const done = items.filter(t=>t.done).length;
          const tag = taskTagDrafts[g.id] || (activeCategoryFilter==='all'?g.categoryId:activeCategoryFilter);
          return <section key={g.id} data-checklist-group={g.id}>
            <div className="nc-row nc-heading">
              <button title={g.collapsed?'Expandir':'Recolher'} aria-expanded={!g.collapsed}
                onClick={()=>toggleGroupCollapse(g.id)}>{arrow(!g.collapsed)}</button>
              {editingListId===g.id ?
                <input autoFocus aria-label="Renomear checklist" value={editingListTitle}
                  onChange={e=>setEditingListTitle(e.target.value)} onBlur={commitListRename}
                  onKeyDown={e=>{
                    if(e.key==='Enter')e.currentTarget.blur();
                    if(e.key==='Escape')setEditingListId(null);
                  }}/> :
                <button className="nc-text" title="Renomear checklist"
                  onClick={()=>{setEditingListId(g.id);setEditingListTitle(g.title)}}>{g.title}</button>}
              <small>{done}/{items.length}</small>
              <button className="nc-delete" title="Excluir checklist" onClick={()=>{
                if(!g.items.length || window.confirm('Excluir o checklist e todas as suas tarefas?'))deleteChecklistGroup(g.id);
              }}><Trash2/></button>
            </div>
            {!g.collapsed && <>
              <div className="nc-row nc-meta">
                {badge(getCategory(g.categoryId),()=>cycleGroupCategory(g.id))}
                {done>0 && <button onClick={()=>clearDoneInGroup(g.id)}>Limpar concluídas ({done})</button>}
              </div>
              {items.map(t=><div className="nc-row nc-task" key={t.id} data-checklist-item={t.done?'done':'todo'}>
                <button role="checkbox" aria-checked={t.done} aria-label={t.text} onClick={()=>toggleTask(g.id,t.id)}>
                  <b>{t.done && <Check/>}</b>
                </button>
                {editingTaskId===t.id ?
                  <input autoFocus aria-label="Editar tarefa" value={editingTaskText}
                    onChange={e=>setEditingTaskText(e.target.value)} onBlur={()=>commitTaskEdit(g.id)}
                    onKeyDown={e=>{
                      if(e.key==='Enter')e.currentTarget.blur();
                      if(e.key==='Escape')setEditingTaskId(null);
                    }}/> :
                  <button className="nc-text" title="Editar tarefa"
                    onClick={()=>{setEditingTaskId(t.id);setEditingTaskText(t.text)}}>{t.text}</button>}
                {badge(getCategory(t.tag),()=>cycleTaskCategory(g.id,t.id))}
                <button className="nc-delete" title="Remover tarefa" onClick={()=>deleteTask(g.id,t.id)}><X/></button>
              </div>)}
              <form className="nc-row nc-add" onSubmit={e=>{
                e.preventDefault();
                handleAddTask(g.id,g.categoryId);
                e.currentTarget.querySelector('input')?.focus();
              }}>
                <input data-new-task-input="true" data-group-id={g.id} aria-label="Nova tarefa" placeholder="Nova tarefa…"
                  value={taskDrafts[g.id]||''} onChange={e=>setTaskDrafts({...taskDrafts,[g.id]:e.target.value})}/>
                <select aria-label="Categoria da tarefa" value={tag} onChange={e=>setTaskTagDrafts({...taskTagDrafts,[g.id]:e.target.value})}>{options}</select>
                <button className="nc-primary" data-add-task-btn="true" data-group-id={g.id}
                  title="Adicionar tarefa" disabled={!taskDrafts[g.id]?.trim()}><Plus/></button>
              </form>
            </>}
          </section>
        })}
        <button className="nc-notes" aria-expanded={notesExpanded} onClick={()=>setNotesExpanded(!notesExpanded)}>
          <FileText/>Anotações {arrow(notesExpanded)}
        </button>
        {notesExpanded && <textarea data-notes-textarea="true" aria-label="Anotações" value={currentData.notes}
          onChange={e=>updateCurrentData(prev=>({...prev,notes:e.target.value}))}
          placeholder={scope==='scene'?'Ideias e ajustes desta cena…':'Notas para todas as cenas…'}/>}
      </div>
    </div>
  );
};
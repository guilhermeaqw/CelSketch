import { LinkedBoards } from './LibraryBoards';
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
import type { TaskCategory } from '../types/harmony';
import { CATEGORY_COLOR_SWATCHES, countPendingTasks } from '../utils/notesUtils';
import { useNotesScope } from './useNotesScope';
import { useChecklistGroups } from './useChecklistGroups';
import { useChecklistTasks } from './useChecklistTasks';

export const NotesChecklistPanel: React.FC = () => {
  const { activeSceneId, projectName, scope, setScope, currentData, updateCurrentData } = useNotesScope();
  const categories = currentData.categories || [];
  const checklists = currentData.checklists || [];
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('all');

  // Inline creators
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);

  const {
    creatingList, setCreatingList, newListTitle, setNewListTitle, newListCatId, setNewListCatId,
    editingListId, setEditingListId, editingListTitle, setEditingListTitle,
    handleCreateChecklist, toggleGroupCollapse, cycleGroupCategory,
    commitListRename, deleteChecklistGroup, clearDoneInGroup
  } = useChecklistGroups({ categories, checklists, activeCategoryFilter, setActiveCategoryFilter, updateCurrentData });

  const {
    taskDrafts, setTaskDrafts, taskTagDrafts, setTaskTagDrafts,
    editingTaskId, setEditingTaskId, editingTaskText, setEditingTaskText,
    handleAddTask, toggleTask, cycleTaskCategory, deleteTask, commitTaskEdit
  } = useChecklistTasks(categories, activeCategoryFilter, updateCurrentData);

  const [tasks, setTasks] = useState(false);
  const [filters, setFilters] = useState(false);

  // Reset per-scene transient filters/edits when switching scene tabs or scope so Scene B isn't stuck on a Scene A custom category!
  useEffect(() => {
    setFilters(false);
    setActiveCategoryFilter('all');
    setEditingTaskId(null);
    setEditingListId(null);
    setCreatingList(false);
    setCreatingCat(false);
    setNewListCatId('geral');
    setTaskDrafts({}); setTaskTagDrafts({}); setNewListTitle(''); setNewCatName('');
  }, [activeSceneId, scope]);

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

  const pending = countPendingTasks(currentData);

  // Filter checklists cleanly when a category chip is selected
  const visibleChecklists = useMemo(() => {
    if (activeCategoryFilter === 'all') return checklists;
    return checklists.filter(
      (g) =>
        g.categoryId === activeCategoryFilter ||
        g.items.some((it) => it.tag === activeCategoryFilter)
    );
  }, [checklists, activeCategoryFilter]);

  const options = categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>);
  const arrow = (open:boolean) => open ? <ChevronDown/> : <ChevronRight/>;
  const badge = (cat:TaskCategory, change:()=>void) => (
    <button className="nc-tag" title={cat.name + ' · Clique para trocar de categoria'} onClick={change}>
      <i style={{background:cat.color}}/><span>{cat.name}</span>
    </button>
  );

  return (
    <div data-notes-panel="true" className="nc">
      <LinkedBoards/>
      <div className="nc-tabs">
        <button aria-pressed={!tasks} onClick={()=>setTasks(false)}><FileText/>Texto</button>
        <button data-notes-tasks aria-pressed={tasks} onClick={()=>setTasks(true)}>
          <ListChecks/>Tarefas{pending>0 && <small title="Pendentes">{pending}</small>}
        </button>
      </div>
      {!tasks ? <textarea data-notes-textarea="true" aria-label="Texto da nota" value={currentData.notes}
        onChange={e=>updateCurrentData(prev=>({...prev,notes:e.target.value}))}
        placeholder={scope==='scene'?'Anote uma ideia para esta cena…':'Anote uma ideia para todas as cenas…'}/> :
      <div className="nc-scroll">
        <div className="nc-row nc-actions">
          <button data-new-checklist-btn="true" aria-expanded={creatingList}
            onClick={()=>{
              setCreatingCat(false);
              setNewListCatId(activeCategoryFilter==='all'?getCategory('geral').id:activeCategoryFilter);
              setCreatingList(!creatingList);
            }}><Plus/>Nova lista</button>
          <button data-notes-filters aria-expanded={filters} onClick={()=>{setFilters(!filters);setCreatingCat(false)}}>
            <Tag/><span>{activeCategoryFilter==='all'?'Categorias':getCategory(activeCategoryFilter).name}</span>
          </button>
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
          <input data-new-checklist-input="true" autoFocus placeholder="Nome da lista" aria-label="Nome da lista"
            value={newListTitle} onChange={e=>setNewListTitle(e.target.value)}/>
          <div className="nc-row">
            <select aria-label="Categoria da lista" value={newListCatId} onChange={e=>setNewListCatId(e.target.value)}>{options}</select>
            <button type="button" title="Cancelar" onClick={()=>setCreatingList(false)}><X/></button>
            <button data-save-checklist-btn="true" className="nc-primary">Criar</button>
          </div>
        </form>}
        {filters && <div className="nc-row nc-wrap nc-filters">
          <button data-new-category-btn="true" aria-expanded={creatingCat}
            onClick={()=>{setCreatingList(false);setCreatingCat(!creatingCat)}}><Plus/>Nova categoria</button>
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
        </div>}
        {!visibleChecklists.length && <p>Nenhuma lista nesta categoria.</p>}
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
                <input autoFocus aria-label="Renomear lista" value={editingListTitle}
                  onChange={e=>setEditingListTitle(e.target.value)} onBlur={commitListRename}
                  onKeyDown={e=>{
                    if(e.key==='Enter')e.currentTarget.blur();
                    if(e.key==='Escape')setEditingListId(null);
                  }}/> :
                <button className="nc-text" title="Renomear lista"
                  onClick={()=>{setEditingListId(g.id);setEditingListTitle(g.title)}}>{g.id==='chk-main'&&g.title==='Checklist Principal'?'Minha lista':g.title}</button>}
              <small>{done}/{items.length}</small>
              <button className="nc-delete" title="Excluir lista" onClick={()=>{
                if(!g.items.length || window.confirm('Excluir a lista e todas as suas tarefas?'))deleteChecklistGroup(g.id);
              }}><Trash2/></button>
            </div>
            {!g.collapsed && <>
              {(filters||done>0||g.categoryId!=='geral') && <div className="nc-row nc-meta">
                {badge(getCategory(g.categoryId),()=>cycleGroupCategory(g.id))}
                {done>0 && <button onClick={()=>clearDoneInGroup(g.id)}>Limpar concluídas ({done})</button>}
              </div>}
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
                {(filters||t.tag!==g.categoryId) && badge(getCategory(t.tag),()=>cycleTaskCategory(g.id,t.id))}
                <button className="nc-delete" title="Remover tarefa" onClick={()=>deleteTask(g.id,t.id)}><X/></button>
              </div>)}
              <form className="nc-row nc-add" onSubmit={e=>{
                e.preventDefault();
                handleAddTask(g.id,g.categoryId);
                e.currentTarget.querySelector('input')?.focus();
              }}>
                <input data-new-task-input="true" data-group-id={g.id} aria-label="Nova tarefa" placeholder="Nova tarefa…"
                  value={taskDrafts[g.id]||''} onChange={e=>setTaskDrafts({...taskDrafts,[g.id]:e.target.value})}/>
                <select hidden={!filters} aria-label="Categoria da tarefa" value={tag} onChange={e=>setTaskTagDrafts({...taskTagDrafts,[g.id]:e.target.value})}>{options}</select>
                <button className="nc-primary" data-add-task-btn="true" data-group-id={g.id}
                  title="Adicionar tarefa" disabled={!taskDrafts[g.id]?.trim()}><Plus/></button>
              </form>
            </>}
          </section>
        })}
      </div>}
      <div className="nc-scope">
        {(['scene','global'] as const).map(key => {
          const scene = key === 'scene';
          return <button key={key} data-notes-tab={key} aria-pressed={scope===key}
            title={scene ? projectName : 'Disponível em todas as cenas'} onClick={()=>setScope(key)}>
            {scene ? <FolderOpen/> : <Globe/>}
            {scene ? 'Nesta cena' : 'Global'}
          </button>;
        })}
      </div>
    </div>
  );
};

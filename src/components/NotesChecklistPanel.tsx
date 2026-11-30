import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckSquare, Plus, Trash2, X, FileText, Globe, FolderOpen } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { ChecklistItem, SceneNotesData } from '../types/harmony';

const GLOBAL_NOTES_KEY = 'celsketch_global_notes_v1';

const TAG_META: Record<NonNullable<ChecklistItem['tag']>, { label: string; color: string; bg: string }> = {
  geral: { label: 'Geral', color: '#cbd5e1', bg: 'rgba(148, 163, 184, 0.16)' },
  line: { label: 'Line', color: '#93c5fd', bg: 'rgba(59, 130, 246, 0.18)' },
  cor: { label: 'Cor', color: '#f9a8d4', bg: 'rgba(236, 72, 153, 0.18)' },
  anim: { label: 'Anim', color: '#6ee7b7', bg: 'rgba(16, 185, 129, 0.18)' }
};

function loadGlobalNotes(): SceneNotesData {
  try {
    const raw = localStorage.getItem(GLOBAL_NOTES_KEY);
    if (!raw) return { notes: '', checklist: [] };
    const parsed = JSON.parse(raw);
    return {
      notes: typeof parsed?.notes === 'string' ? parsed.notes : '',
      checklist: Array.isArray(parsed?.checklist) ? parsed.checklist : []
    };
  } catch {
    return { notes: '', checklist: [] };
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
  const { notesPanelOpen, toggleNotesPanel, projectName, sceneNotes, setSceneNotes } = useHarmonyStore(
    useShallow((s) => ({
      notesPanelOpen: s.notesPanelOpen,
      toggleNotesPanel: s.toggleNotesPanel,
      projectName: s.projectName,
      sceneNotes: s.sceneNotes,
      setSceneNotes: s.setSceneNotes
    }))
  );

  const [scope, setScope] = useState<'scene' | 'global'>('scene');
  const [globalData, setGlobalData] = useState<SceneNotesData>(() => loadGlobalNotes());
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskTag, setNewTaskTag] = useState<NonNullable<ChecklistItem['tag']>>('geral');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const [winPos, setWinPos] = useState(() => ({
    x: Math.max(40, Math.min(window.innerWidth - 400, window.innerWidth - 420)),
    y: 84
  }));
  const [winSize, setWinSize] = useState({ w: 360, h: 470 });
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    saveGlobalNotes(globalData);
  }, [globalData]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  if (!notesPanelOpen) return null;

  const currentData = scope === 'global' ? globalData : sceneNotes;
  const updateCurrentData = (next: SceneNotesData) => {
    if (scope === 'global') {
      setGlobalData(next);
    } else {
      setSceneNotes(next);
    }
  };

  const handleAddTask = () => {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    const item: ChecklistItem = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: trimmed,
      done: false,
      tag: newTaskTag
    };
    updateCurrentData({
      ...currentData,
      checklist: [...currentData.checklist, item]
    });
    setNewTaskText('');
  };

  const toggleTask = (id: string) => {
    updateCurrentData({
      ...currentData,
      checklist: currentData.checklist.map((it) => (it.id === id ? { ...it, done: !it.done } : it))
    });
  };

  const deleteTask = (id: string) => {
    updateCurrentData({
      ...currentData,
      checklist: currentData.checklist.filter((it) => it.id !== id)
    });
  };

  const clearDoneTasks = () => {
    updateCurrentData({
      ...currentData,
      checklist: currentData.checklist.filter((it) => !it.done)
    });
  };

  const commitEdit = () => {
    if (!editingId) return;
    const trimmed = editingText.trim();
    if (trimmed) {
      updateCurrentData({
        ...currentData,
        checklist: currentData.checklist.map((it) => (it.id === editingId ? { ...it, text: trimmed } : it))
      });
    }
    setEditingId(null);
  };

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...winPos };
    const onMove = (ev: PointerEvent) => {
      setWinPos({
        x: Math.max(8, Math.min(window.innerWidth - 140, orig.x + (ev.clientX - startX))),
        y: Math.max(32, Math.min(window.innerHeight - 90, orig.y + (ev.clientY - startY)))
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current?.();
    dragCleanupRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...winSize };
    const onMove = (ev: PointerEvent) => {
      setWinSize({
        w: Math.max(300, Math.min(window.innerWidth - 32, orig.w + (ev.clientX - startX))),
        h: Math.max(300, Math.min(window.innerHeight - 60, orig.h + (ev.clientY - startY)))
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current?.();
    dragCleanupRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const totalTasks = currentData.checklist.length;
  const doneTasks = currentData.checklist.filter((it) => it.done).length;
  const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const scenePending = sceneNotes.checklist.filter((it) => !it.done).length;
  const globalPending = globalData.checklist.filter((it) => !it.done).length;

  return (
    <div
      data-notes-panel="true"
      style={{
        position: 'fixed',
        left: winPos.x,
        top: winPos.y,
        width: winSize.w,
        height: winSize.h,
        zIndex: 920,
        background: '#171a21',
        border: '1px solid #3c4252',
        borderRadius: 8,
        boxShadow: '0 14px 38px rgba(0,0,0,0.68)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* Header / Drag bar */}
      <div
        onPointerDown={startDrag}
        style={{
          height: 32,
          background: '#1f232d',
          borderBottom: '1px solid #2d3240',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 8px',
          cursor: 'grab',
          userSelect: 'none',
          flexShrink: 0
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <CheckSquare size={13} color="#60a5fa" />
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#e5e7eb' }}>Checklist & Anotações</span>
        </div>
        <button
          className="icon-btn"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={toggleNotesPanel}
          title="Fechar (Alt+N)"
          style={{ height: 22, padding: '0 4px' }}
        >
          <X size={13} />
        </button>
      </div>

      {/* Scope Tabs: Nesta Cena vs Geral (Todas as Cenas) */}
      <div
        style={{
          display: 'flex',
          gap: 4,
          padding: '6px 8px',
          background: '#1a1d25',
          borderBottom: '1px solid #2a2f3c',
          flexShrink: 0
        }}
      >
        <button
          data-notes-tab="scene"
          onClick={() => setScope('scene')}
          className={`icon-btn ${scope === 'scene' ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', height: 25, gap: 5, fontSize: 11 }}
          title="Salvo junto dentro do arquivo .celsketch desta cena"
        >
          <FolderOpen size={11.5} />
          <span style={{ maxWidth: 115, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Cena: {projectName}
          </span>
          {scenePending > 0 && (
            <span
              style={{
                fontSize: 9.5,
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
          onClick={() => setScope('global')}
          className={`icon-btn ${scope === 'global' ? 'active' : ''}`}
          style={{ flex: 1, justifyContent: 'center', height: 25, gap: 5, fontSize: 11 }}
          title="Anotações e tarefas globais — disponíveis em qualquer cena"
        >
          <Globe size={11.5} />
          <span>Geral</span>
          {globalPending > 0 && (
            <span
              style={{
                fontSize: 9.5,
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

      {/* Body */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 10, gap: 10 }}>
        {/* Checklist Section */}
        <div style={{ flex: '1 1 55%', display: 'flex', flexDirection: 'column', minHeight: 120, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Tarefas {totalTasks > 0 ? `(${doneTasks}/${totalTasks})` : ''}
            </span>
            {doneTasks > 0 && (
              <button
                onClick={clearDoneTasks}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  fontSize: 10.5,
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                Limpar concluídas
              </button>
            )}
          </div>

          {totalTasks > 0 && (
            <div
              style={{
                height: 4,
                background: '#262b36',
                borderRadius: 99,
                overflow: 'hidden',
                marginBottom: 8,
                flexShrink: 0
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: pct === 100 ? '#10b981' : '#3b82f6',
                  transition: 'width 180ms ease'
                }}
              />
            </div>
          )}

          {/* Add Task Input Row */}
          <div style={{ display: 'flex', gap: 4, marginBottom: 7, flexShrink: 0 }}>
            <select
              value={newTaskTag}
              onChange={(e) => setNewTaskTag(e.target.value as NonNullable<ChecklistItem['tag']>)}
              className="harmony-input"
              style={{ width: 64, height: 26, fontSize: 10.5, padding: '0 4px' }}
              title="Categoria da tarefa"
            >
              <option value="geral">Geral</option>
              <option value="line">Line</option>
              <option value="cor">Cor</option>
              <option value="anim">Anim</option>
            </select>
            <input
              data-new-task-input="true"
              type="text"
              className="harmony-input"
              placeholder="Adicionar tarefa e apertar Enter..."
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTask();
                }
              }}
              style={{ flex: 1, height: 26, fontSize: 11.5, padding: '0 8px' }}
            />
            <button
              data-add-task-btn="true"
              className="icon-btn active"
              onClick={handleAddTask}
              title="Adicionar tarefa"
              style={{ height: 26, padding: '0 7px' }}
            >
              <Plus size={13} />
            </button>
          </div>

          {/* Checklist Items List */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              paddingRight: 2
            }}
          >
            {currentData.checklist.length === 0 ? (
              <div
                style={{
                  color: '#6b7280',
                  fontSize: 11,
                  textAlign: 'center',
                  padding: '16px 8px',
                  border: '1px dashed #2d3240',
                  borderRadius: 6
                }}
              >
                Nenhuma tarefa ainda.
                <br />
                <span style={{ fontSize: 10 }}>
                  {scope === 'scene'
                    ? 'Tarefas aqui ficam salvas dentro deste arquivo .celsketch.'
                    : 'Tarefas aqui aparecem em todas as suas cenas.'}
                </span>
              </div>
            ) : (
              currentData.checklist.map((item) => {
                const tagInfo = TAG_META[item.tag || 'geral'] || TAG_META.geral;
                return (
                  <div
                    key={item.id}
                    data-checklist-item={item.done ? 'done' : 'todo'}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '5px 7px',
                      background: item.done ? 'rgba(30, 35, 46, 0.55)' : '#1e222c',
                      border: '1px solid #2b303d',
                      borderRadius: 5
                    }}
                  >
                    <button
                      onClick={() => toggleTask(item.id)}
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: 4,
                        border: `1.5px solid ${item.done ? '#10b981' : '#556075'}`,
                        background: item.done ? '#10b981' : 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#06281e',
                        cursor: 'pointer',
                        padding: 0,
                        flexShrink: 0
                      }}
                      title={item.done ? 'Desmarcar' : 'Concluir tarefa'}
                    >
                      {item.done && <Check size={11} strokeWidth={3} />}
                    </button>

                    {editingId === item.id ? (
                      <input
                        autoFocus
                        className="harmony-input"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onBlur={commitEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEdit();
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        style={{ flex: 1, height: 22, fontSize: 11.5, padding: '0 6px' }}
                      />
                    ) : (
                      <span
                        onDoubleClick={() => {
                          setEditingId(item.id);
                          setEditingText(item.text);
                        }}
                        title="Duplo clique para editar"
                        style={{
                          flex: 1,
                          fontSize: 11.5,
                          color: item.done ? '#6b7280' : '#e5e7eb',
                          textDecoration: item.done ? 'line-through' : 'none',
                          wordBreak: 'break-word',
                          cursor: 'text'
                        }}
                      >
                        {item.text}
                      </span>
                    )}

                    {item.tag && item.tag !== 'geral' && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 600,
                          color: tagInfo.color,
                          background: tagInfo.bg,
                          padding: '1px 5px',
                          borderRadius: 4,
                          flexShrink: 0
                        }}
                      >
                        {tagInfo.label}
                      </span>
                    )}

                    <button
                      onClick={() => deleteTask(item.id)}
                      title="Remover tarefa"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#6b7280',
                        cursor: 'pointer',
                        padding: 2,
                        display: 'flex',
                        alignItems: 'center'
                      }}
                    >
                      <Trash2 size={11.5} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Freeform Notes Section */}
        <div style={{ flex: '1 1 45%', display: 'flex', flexDirection: 'column', minHeight: 110 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 5 }}>
            <FileText size={11.5} color="#9ca3af" />
            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Anotações ({scope === 'scene' ? 'desta cena' : 'gerais'})
            </span>
          </div>
          <textarea
            data-notes-textarea="true"
            value={currentData.notes}
            onChange={(e) => updateCurrentData({ ...currentData, notes: e.target.value })}
            placeholder={
              scope === 'scene'
                ? 'Roteiro, timing, falas, notas de direção desta cena...'
                : 'Ideias, lista de cenas do projeto, metas ou lembretes gerais...'
            }
            style={{
              flex: 1,
              width: '100%',
              boxSizing: 'border-box',
              background: '#13161c',
              border: '1px solid #2b303d',
              borderRadius: 6,
              padding: '8px 9px',
              color: '#e5e7eb',
              fontSize: 11.5,
              lineHeight: 1.5,
              fontFamily: 'inherit',
              resize: 'none',
              outline: 'none'
            }}
          />
        </div>
      </div>

      {/* Resize corner handle */}
      <div
        onPointerDown={startResize}
        title="Redimensionar painel"
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 14,
          height: 14,
          cursor: 'nwse-resize',
          background: 'linear-gradient(135deg, transparent 50%, #555c6e 50%)',
          touchAction: 'none'
        }}
      />
    </div>
  );
};

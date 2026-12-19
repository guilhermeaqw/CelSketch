import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Palette, Keyboard, RotateCcw, Search, Brush, Cpu, Save, X, AlertTriangle, Pencil } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { PerformanceSettings } from './PerformanceSettings';
import './SettingsModal.css';
import { SHORTCUT_CATEGORIES, SHORTCUT_DEFINITIONS, formatShortcutLabel, keyboardEventToCombo, type ShortcutActionId } from '../utils/shortcuts';
import { toolShortcutConflict } from './toolShortcutConflict';
import { ThemeSettings } from './ThemeSettings';

export const SettingsModal: React.FC = () => {
  const {
    open,
    setOpen,
    customShortcuts,
    setCustomShortcut,
    resetCustomShortcuts,
    performanceMode,
    setPerformanceMode, customGraphics, setCustomGraphics,
    autoSaveEnabled,
    autoSaveIntervalSec,
    setAutoSaveEnabled,
    setAutoSaveIntervalSec,
    showBrushSizeHud,
    setShowBrushSizeHud,
    usePressure,
    setUsePressure
  } = useHarmonyStore(
    useShallow((s) => ({
      open: s.settingsModalOpen,
      setOpen: s.setSettingsModalOpen,
      customShortcuts: s.customShortcuts,
      setCustomShortcut: s.setCustomShortcut,
      resetCustomShortcuts: s.resetCustomShortcuts,
      performanceMode: s.performanceMode,
      setPerformanceMode: s.setPerformanceMode, customGraphics: s.customGraphics, setCustomGraphics: s.setCustomGraphics,
      autoSaveEnabled: s.autoSaveEnabled,
      autoSaveIntervalSec: s.autoSaveIntervalSec,
      setAutoSaveEnabled: s.setAutoSaveEnabled,
      setAutoSaveIntervalSec: s.setAutoSaveIntervalSec,
      showBrushSizeHud: s.showBrushSizeHud,
      setShowBrushSizeHud: s.setShowBrushSizeHud,
      usePressure: s.usePressure,
      setUsePressure: s.setUsePressure
    }))
  );

  const sections = [
    ['Pincel', Brush], ['Desempenho', Cpu], ['Salvamento', Save], ['Atalhos', Keyboard], ['Temas', Palette]
  ] as const;
  const [tab, setTab] = useState<(typeof sections)[number][0]>('Pincel');
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  function startDrag(event: React.PointerEvent<HTMLElement>) {
    const node = dialog.current;
    if (!node || !event.isPrimary || event.button !== 0 || drag.current) return;
    if ((event.target as Element).closest('button')) return;
    const rect = node.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function moveDialog(event: React.PointerEvent<HTMLElement>) {
    const node = dialog.current;
    const offset = drag.current;
    if (!node || offset?.id !== event.pointerId) return;
    node.style.setProperty('--settings-x', `${event.clientX - offset.x}px`);
    node.style.setProperty('--settings-y', `${event.clientY - offset.y}px`);
  }

  function stopDrag(event: React.PointerEvent<HTMLElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    node.showModal();
    return () => {
      drag.current = null;
      node.close();
    };
  }, [open]);
  const [query, setQuery] = useState('');
  const [occupied,setOccupied]=useState('');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);

  useEffect(() => {
    setOccupied('');
    if (!open) {
      setRecordingId(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingId) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setRecordingId(null);
          return;
        }
        const combo = keyboardEventToCombo(e);
        if (combo) {
          const conflict = toolShortcutConflict(recordingId, combo, customShortcuts);
          if(conflict){setOccupied(conflict);return}
          setCustomShortcut(recordingId, combo);
          setRecordingId(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, recordingId, setCustomShortcut, setOpen, customShortcuts]);

  // Detect duplicate shortcut assignments so user immediately sees conflicts
  const conflictCombos = useMemo(() => {
    const counts = new Map<string, number>();
    for (const def of SHORTCUT_DEFINITIONS) {
      const raw = (customShortcuts[def.id] ?? def.defaultKey).toLowerCase();
      if (!raw) continue;
      const k = raw.replace('shift+=', '=').replace('shift+-', '-').replace(/\+\+$/, '+=');
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const dupes = new Set<string>();
    for (const [k, n] of counts.entries()) {
      if (n > 1) dupes.add(k);
    }
    return dupes;
  }, [customShortcuts]);

  const filteredDefs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SHORTCUT_DEFINITIONS;
    return SHORTCUT_DEFINITIONS.filter(
      (d) =>
        d.label.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        formatShortcutLabel(customShortcuts[d.id] ?? d.defaultKey).toLowerCase().includes(q)
    );
  }, [query, customShortcuts]);

  const visibleCategories = SHORTCUT_CATEGORIES.filter(({ name }) => filteredDefs.some(def => def.category === name));
  const showNumberKeyRow = !query.trim() || /tecla|zoom|aproxim|afast|^1$|^2$/.test(query.trim().toLowerCase());
  const jumpToCategory = (name: string) => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('cs-cat-' + name)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  if (!open) return null;

  return (
    <dialog ref={dialog} className="studio-dialog cs-settings" aria-labelledby="settings-title"
      onCancel={event => {
        event.preventDefault();
        if (recordingId) setRecordingId(null);
        else setOpen(false);
      }}>
      <header onPointerDown={startDrag} onPointerMove={moveDialog}
        onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}>
        <h2 id="settings-title">Configurações do CelSketch</h2>
        <button aria-label="Fechar configurações" title="Fechar (Esc)" onClick={() => setOpen(false)}>
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="cs-settings-body">
        <nav aria-label="Assuntos das configurações">
          {sections.map(([name, Icon]) => (
            <button key={name} aria-current={tab === name ? 'page' : undefined}
              aria-controls="settings-content" onClick={() => { setRecordingId(null); setTab(name); }}>
              <Icon size={15} aria-hidden />{name}
            </button>
          ))}
        </nav>
        <section key={tab} id="settings-content" aria-labelledby="settings-topic">
          <h3 id="settings-topic">{tab}</h3>
          {tab === 'Temas' && <ThemeSettings />}
          {tab === 'Atalhos' && (
            <>
              <div className="cs-search-bar">
                <label>
                  <Search size={14} aria-hidden />
                  <input type="search" aria-label="Buscar ação, categoria ou atalho" placeholder="Buscar ação ou atalho"
                    value={query} onFocus={() => setRecordingId(null)} onChange={e => setQuery(e.target.value)} />
                </label>
                <button onClick={() => { setRecordingId(null); resetCustomShortcuts(); }}>
                  <RotateCcw size={13} aria-hidden />Restaurar padrões
                </button>
              </div>
              <p role="status">{recordingId && occupied ? occupied : recordingId ? 'Pressione a nova combinação ou Esc para cancelar.'
                : filteredDefs.length ? 'Clique num atalho para editar: pressione a nova combinação e pronto.' : 'Nenhum atalho encontrado.'}</p>
              {visibleCategories.length > 1 && <div className="cs-cat-chips" aria-label="Categorias de atalhos">
                {visibleCategories.map(({ name }) =>
                  <button key={name} onClick={() => jumpToCategory(name)}>{name}</button>)}
              </div>}
              <div className="cs-keys" key={query}>
                {SHORTCUT_CATEGORIES.map(({ name: category, hint }) => {
                  const items = filteredDefs.filter(def => def.category === category);
                  const numberKeyRow = category === 'Zoom e navegação' && showNumberKeyRow;
                  if (!items.length && !numberKeyRow) return null;
                  return (
                    <div key={category} className="cs-cat" id={'cs-cat-' + category}>
                      <h4>{category}<small>{hint}</small></h4>
                      {items.map(def => {
                        const combo = customShortcuts[def.id] ?? def.defaultKey;
                        const recording = recordingId === def.id;
                        const conflict = !!combo && conflictCombos.has(combo.toLowerCase().replace('shift+=', '=').replace('shift+-', '-').replace(/\+\+$/, '+='));
                        const keyLabel = recording ? 'Pressione…' : formatShortcutLabel(combo) || 'Sem atalho';
                        return (
                          <div className="cs-key-row" key={def.id}>
                            <span>{def.label}</span>
                            {conflict && <span className="cs-conflict" title="Outra ação usa este atalho">
                              <AlertTriangle size={12} aria-hidden />Conflito
                            </span>}
                            {combo !== def.defaultKey && !recording && (
                              <button className="cs-restore" title={`Restaurar padrão (${formatShortcutLabel(def.defaultKey)})`}
                                aria-label={`Restaurar ${def.label} para ${formatShortcutLabel(def.defaultKey)}`}
                                onClick={() => setCustomShortcut(def.id, def.defaultKey)}>
                                <RotateCcw size={13} aria-hidden />
                              </button>
                            )}
                            <button className="cs-combo" aria-pressed={recording}
                              title="Clique e pressione a nova combinação"
                              aria-label={`Editar atalho de ${def.label}, atual ${keyLabel}${conflict ? ', conflito' : ''}`}
                              onBlur={() => { if (recording) setRecordingId(null); }}
                              onClick={() => setRecordingId(recording ? null : def.id)}>
                              {keyLabel}<Pencil size={11} aria-hidden />
                            </button>
                          </div>
                        );
                      })}
                      {numberKeyRow && <div className="cs-key-row">
                        <span>Teclas 1 e 2
                          <small>1 aproxima o zoom · 2 afasta o zoom</small></span>
                        <span className="cs-combo" aria-hidden>1 / 2</span>
                      </div>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {tab === 'Pincel' && (
            <>
              <label className="cs-pref">
                <span>Mostrar tamanho ao ajustar<small>Exibe um círculo com o tamanho em pixels ao redimensionar o pincel ou a borracha.</small></span>
                <input type="checkbox" checked={showBrushSizeHud} onChange={e => setShowBrushSizeHud(e.target.checked)} />
              </label>
              <label className="cs-pref">
                <span>Pressão da caneta<small>Pressione com mais força para engrossar o traço. Desative para manter a espessura constante.</small></span>
                <input type="checkbox" checked={usePressure} onChange={e => setUsePressure(e.target.checked)} />
              </label>
            </>
          )}
          {tab === 'Desempenho' && (
            <PerformanceSettings
              performanceMode={performanceMode}
              setPerformanceMode={setPerformanceMode}
              customGraphics={customGraphics}
              setCustomGraphics={setCustomGraphics}
            />
          )}
          {tab === 'Salvamento' && (
            <>
              <label className="cs-pref">
                <span>Salvamento automático<small>Atualiza o arquivo do projeto ou cria uma cópia de recuperação se ele ainda não tiver sido salvo.</small></span>
                <input type="checkbox" checked={autoSaveEnabled} onChange={e => setAutoSaveEnabled(e.target.checked)} />
              </label>
              <label className="cs-pref">
                <span>Intervalo em segundos<small>Entre 5 segundos e 1 hora.</small></span>
                <input type="number" min={5} max={3600} disabled={!autoSaveEnabled}
                  defaultValue={autoSaveIntervalSec}
                  onChange={e => { if (e.target.validity.valid && e.target.value) setAutoSaveIntervalSec(e.target.valueAsNumber); }}
                  onBlur={e => {
                    const value = Math.round(e.target.valueAsNumber);
                    const seconds = Number.isFinite(value) ? Math.max(5, Math.min(3600, value)) : autoSaveIntervalSec;
                    e.target.value = String(seconds);
                    setAutoSaveIntervalSec(seconds);
                  }} />
              </label>
            </>
          )}
        </section>
      </div>
    </dialog>
  );
};

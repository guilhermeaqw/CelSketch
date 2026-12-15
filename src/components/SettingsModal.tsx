import { commandOwner } from './commandKeys';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { colors, defaultTheme, getTheme, setTheme, styles, subscribeTheme, type Theme } from '../theme';
import { Palette, Keyboard, RotateCcw, Search, Brush, Cpu, Save, X, AlertTriangle } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { resolveGraphics } from '../utils/graphicsProfiles';
import type { GraphicsPreference } from '../utils/graphicsPreference';
import './SettingsModal.css';
import {
  SHORTCUT_DEFINITIONS,
  formatShortcutLabel,
  keyboardEventToCombo,
  isLayerPickShortcut,
  type ShortcutActionId
} from '../utils/shortcuts';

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
  const options = resolveGraphics(performanceMode, customGraphics);
  const graphics = options.filters;
  const editing = performanceMode === 'custom';
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    node.showModal();
    return () => node.close();
  }, [open]);
  const [query, setQuery] = useState('');
  const [occupied,setOccupied]=useState(false);
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);

  useEffect(() => {
    setOccupied(false);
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
          if(isLayerPickShortcut(combo)||commandOwner(combo)){setOccupied(true);return}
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
  }, [open, recordingId, setCustomShortcut, setOpen]);

  // Detect duplicate shortcut assignments so user immediately sees conflicts
  const conflictCombos = useMemo(() => {
    const counts = new Map<string, number>();
    for (const def of SHORTCUT_DEFINITIONS) {
      const k = (customShortcuts[def.id] || def.defaultKey).toLowerCase();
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
        formatShortcutLabel(customShortcuts[d.id] || d.defaultKey).toLowerCase().includes(q)
    );
  }, [query, customShortcuts]);

  const categories: Array<'Ferramentas' | 'Pincel & Tela' | 'Animação & Visualização'> = [
    'Ferramentas',
    'Pincel & Tela',
    'Animação & Visualização'
  ];

  if (!open) return null;

  const modes = [
    ['auto', 'Automático', 'Ajusta a nitidez da tela conforme o computador. Para uso geral.'],
    ['eco', 'Leve', 'Usa menos memória e reduz detalhes na tela. Útil quando o traço fica lento.'],
    ['high', 'Alto', 'Equilibra nitidez e fluidez para desenhar e pintar no dia a dia.'],
    ['ultra', 'Ultra', 'Prioriza detalhes em telas de alta resolução. Pode usar mais memória.'],
    ['custom', 'Personalizado', 'Ajuste cada opção. Suas escolhas ficam salvas ao trocar de modo.']
  ] as const;
  const filterHelp: Record<GraphicsPreference, string> = {
    auto: 'Usa aceleração gráfica quando disponível. Os demais filtros usam o processador.',
    cpu: 'Usa apenas o processador. Útil se os filtros apresentarem falhas gráficas.',
    gpu: 'Prioriza a placa de vídeo nos filtros compatíveis. Se falhar, usa o processador.',
    hybrid: 'Usa o processador nas tarefas leves e tenta a placa de vídeo nas mais pesadas.'
  };

  return (
    <dialog ref={dialog} className="studio-dialog cs-settings" aria-labelledby="settings-title"
      onCancel={event => {
        event.preventDefault();
        if (recordingId) setRecordingId(null);
        else setOpen(false);
      }}
      onClick={event => {
        if (event.target === event.currentTarget && !recordingId) setOpen(false);
      }}>
      <header>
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
              <p role="status">{recordingId && occupied ? 'Atalho já reservado. Escolha outra combinação.' : recordingId ? 'Pressione a nova combinação ou Esc para cancelar.'
                : filteredDefs.length ? 'Selecione um atalho e pressione a nova combinação.' : 'Nenhum atalho encontrado.'}</p>
              <div className="cs-keys" key={query}>
                {categories.map(category => {
                  const items = filteredDefs.filter(def => def.category === category);
                  if (!items.length) return null;
                  return (
                    <div key={category}>
                      <h4>{category}</h4>
                      {items.map(def => {
                        const combo = customShortcuts[def.id] || def.defaultKey;
                        const recording = recordingId === def.id;
                        const conflict = conflictCombos.has(combo.toLowerCase());
                        const keyLabel = recording ? 'Pressione…' : formatShortcutLabel(combo);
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
                              aria-label={`${def.label}, ${keyLabel}${conflict ? ', conflito' : ''}`}
                              onBlur={() => { if (recording) setRecordingId(null); }}
                              onClick={() => setRecordingId(recording ? null : def.id)}>{keyLabel}</button>
                          </div>
                        );
                      })}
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
            <>
              <fieldset aria-describedby="mode-help">
                <legend>Modo de desempenho</legend>
                <div className="cs-modes">
                  {modes.map(([id, label]) => (
                    <label key={id}>
                      <input type="radio" name="performance" checked={performanceMode === id}
                        onChange={() => setPerformanceMode(id)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <p id="mode-help" aria-live="polite">{modes.find(([id]) => performanceMode === id)?.[2]}</p>
              </fieldset>
              <fieldset className="cs-graphics" disabled={!editing}>
                <legend>Ajustes gráficos</legend>
                <label className="cs-pref">Escala da tela
                  <select value={options.scale} onChange={e=>setCustomGraphics({scale:Number(e.target.value) as 1|1.5|2})}>
                    <option value="1">Até 1×</option><option value="1.5">Até 1,5×</option><option value="2">Até 2×</option>
                  </select>
                </label>
                {([['layerCache','Mais memória para camadas'],['playbackCache','Reprodução em alta qualidade'],['studyDetail','Prévia 3D detalhada']] as const).map(([key,label]) =>
                  <label key={key} className="cs-pref">{label}
                    <input type="checkbox" checked={options[key]} onChange={e=>setCustomGraphics({[key]:e.target.checked})}/>
                  </label>)}
              <div className="cs-pref settings-filter-graphics">
                <div>
                  <label htmlFor="filter-graphics">Processamento dos filtros</label>
                  <small id="filter-graphics-help" aria-live="polite">{filterHelp[graphics]}</small>
                </div>
                <select id="filter-graphics" aria-describedby="filter-graphics-help" value={graphics}
                  onChange={event => setCustomGraphics({filters:event.currentTarget.value as GraphicsPreference})}>
                  <option value="auto">Automático</option>
                  <option value="cpu">Processador</option>
                  <option value="gpu">Placa de vídeo</option>
                  <option value="hybrid">Ambos</option>
                </select>
              </div>
              </fieldset>
            </>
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

function ThemeSettings() {
  const theme = React.useSyncExternalStore(subscribeTheme, getTheme);
  const palette = colors(theme);
  return (
    <div className="cs-theme">
      <fieldset>
        <legend>Aparência</legend>
        <div className="cs-modes">
          {['Escuro', 'Claro'].map((label, index) => (
            <label key={label}>
              <input type="radio" name="appearance" checked={theme.light === Boolean(index)}
                onChange={() => setTheme({ ...theme, light: Boolean(index) })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="cs-pref"><span>Estilo</span>
        <select value={theme.style} onChange={event => setTheme({
          light: theme.light, gradient: theme.gradient, style: event.target.value as Theme['style']
        })}>
          {Object.entries(styles).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="cs-pref"><span>Gradiente</span>
        <select value={theme.gradient} onChange={event =>
          setTheme({ ...theme, gradient: event.target.value as Theme['gradient'] })}>
          <option value="off">Sem gradiente</option>
          <option value="horizontal">Horizontal</option>
          <option value="diagonal">Diagonal</option>
        </select>
      </label>
      <div className="cs-pref">
        {(['accent', 'tint'] as const).map(key => (
          <label key={key}>
            <input type="color" value={palette[key]}
              onChange={event => setTheme({ ...theme, [key]: event.target.value })} />
            {key === 'accent' ? 'Destaque' : 'Tom dos painéis'}
          </label>
        ))}
      </div>
      <button type="button" onClick={() => setTheme(defaultTheme)}>
        <RotateCcw size={14} /> Restaurar tema padrão
      </button>
    </div>
  );
}

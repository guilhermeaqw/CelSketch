import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { PostProcessSettings } from '../types/harmony';
import { DEFAULT_POST_PROCESS } from '../utils/postProcessUtils';
import './PostPresets.css';

type Preset = { name: string; settings: PostProcessSettings };
const storageKey = 'studio.postPresets.v1';

function readPresets(): Preset[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(data)) return [];
    return data.filter(item =>
      typeof item?.name === 'string' && item.name.trim() &&
      typeof item.settings?.enabled === 'boolean' &&
      Object.keys(DEFAULT_POST_PROCESS).every(key =>
        key === 'enabled' || ((key.startsWith('focus') || key.startsWith('glitch') || key.startsWith('creative')) && !(key in item.settings)) || Number.isFinite(item.settings[key])
      )
    ).map(p=>({...p,settings:{...DEFAULT_POST_PROCESS,...p.settings}}));
  } catch {
    return [];
  }
}

export function PostPresets({postProcess, setPostProcess}: {
  postProcess: PostProcessSettings;
  setPostProcess: (value: PostProcessSettings) => void;
}) {
  const [presets, setPresets] = useState(readPresets);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const current = presets.find(item => item.name === selected) ?? presets[0];

  function persist(next: Preset[], selection: string) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setError('Não foi possível gravar as alterações neste dispositivo.');
      return false;
    }
    setError('');
    setPresets(next);
    setSelected(selection);
    return true;
  }

  function save() {
    const name = draft.trim();
    if (!name) return;
    const existing = presets.find(item => item.name.toLowerCase() === name.toLowerCase());
    if (existing && !window.confirm('Substituir o preset “' + existing.name + '” pelos ajustes atuais?')) return;
    const preset = { name, settings: { ...postProcess } };
    const next = existing ? presets.map(item => item === existing ? preset : item) : [...presets, preset];
    if (persist(next, name)) setDraft('');
  }

  function remove() {
    if (!current || !window.confirm('Excluir o preset “' + current.name + '” deste dispositivo?')) return;
    const next = presets.filter(item => item !== current);
    persist(next, next[0]?.name ?? '');
  }

  return (
    <div className="cs-post-presets" role="group" aria-label="Meus presets de pós-produção">
      <h3>Meus estilos</h3>
      <div className="cs-post-preset-row">
        <input aria-label="Nome do preset" placeholder="Nome do novo estilo" maxLength={48}
          value={draft} onChange={e => setDraft(e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) save();
          }} />
        <button type="button" disabled={!draft.trim()} onClick={save}
          title="Salvar os ajustes atuais neste dispositivo">Salvar</button>
      </div>
      {current && (
        <div className="cs-post-preset-row">
          <select aria-label="Meus presets" title={current.name} value={current.name}
            onChange={e => setSelected(e.currentTarget.value)}>
            {presets.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select>
          <button type="button" onClick={() => setPostProcess({ ...current.settings })}>Aplicar</button>
          <button type="button" aria-label={'Excluir preset ' + current.name} title="Excluir preset" onClick={remove}>
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

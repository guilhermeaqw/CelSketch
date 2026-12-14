import React, { useLayoutEffect, useRef, useState } from 'react';
import { Files, FilePenLine, Save } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { discardSceneRecovery, saveProject } from '../utils/projectSave';

import './UnsavedCloseModal.css';

interface UnsavedCloseModalProps {
  open: boolean;
  onClose: () => void;
}

export const UnsavedCloseModal: React.FC<UnsavedCloseModalProps> = ({ open, onClose }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<'save' | 'discard' | null>(null);
  const [error, setError] = useState('');
  const busy = pending !== null;
  const { projectName, projectPath, isDirty, openScenes, activeSceneId } = useHarmonyStore(
    useShallow((s) => ({
      projectName: s.projectName,
      projectPath: s.projectPath,
      isDirty: s.isDirty,
      openScenes: s.openScenes,
      activeSceneId: s.activeSceneId
    }))
  );

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    node.showModal();
    return () => node.close();
  }, [open]);

  if (!open) return null;
  const scenes = [
    ...(isDirty ? [{id:activeSceneId, name:projectName, path:projectPath}] : []),
    ...openScenes.filter(sc => sc.id !== activeSceneId && sc.isDirty)
  ];
  const many = scenes.length > 1;
  const Icon = many ? Files : FilePenLine;

  const handleSaveAndQuit = async () => {
    if (busy || !window.harmonyAPI) return;
    setPending('save');
    setError('');
    try {
      // Save EVERY dirty open scene tab (active AND background tabs) before closing!
      const initial = useHarmonyStore.getState();
      const dirtyIds: string[] = [];
      if (initial.isDirty && initial.activeSceneId) dirtyIds.push(initial.activeSceneId);
      for (const sc of initial.openScenes) {
        if (sc.id !== initial.activeSceneId && sc.isDirty) {
          dirtyIds.push(sc.id);
        }
      }

      for (const tabId of dirtyIds) {
        let cur = useHarmonyStore.getState();
        if (cur.activeSceneId !== tabId) {
          cur.switchSceneTab(tabId);
          cur = useHarmonyStore.getState();
        }
        if (cur.activeSceneId !== tabId) return;
        if (!cur.isDirty) continue;
        const result = await saveProject('close');
        if (result.status === 'error') {
          setError('Erro ao salvar "' + cur.projectName + '": ' + result.error);
        }
        if (result.status !== 'saved') return;
      }

      const latest = useHarmonyStore.getState();
      if (latest.isDirty || latest.openScenes.some(sc => sc.id !== latest.activeSceneId && sc.isDirty)) return;
      await window.harmonyAPI.confirmClose?.(true);
    } catch (err) {
      setError('Não foi possível concluir o salvamento. Tente novamente.');
    } finally {
      setPending(null);
    }
  };

  const handleDiscardAndQuit = async () => {
    if (busy) return;
    setPending('discard');
    setError('');
    try {
      await Promise.all(openScenes.map(scene => discardSceneRecovery(scene.id)));
      await window.harmonyAPI?.confirmClose?.(true);
    } catch {
      setError('Não foi possível fechar o CelSketch. Tente novamente.');
    } finally {
      setPending(null);
    }
  };

  return (
    <dialog ref={dialog} className="quit-dialog" aria-labelledby="quit-title"
      aria-describedby="quit-summary" aria-busy={busy}
      onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
      onKeyDown={e => e.stopPropagation()}
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="quit-content">
        <header>
          <span className="quit-symbol"><Icon size={21} aria-hidden="true"/></span>
          <div>
            <h2 id="quit-title">Salvar antes de sair?</h2>
            <p id="quit-summary">{many
              ? scenes.length + ' cenas têm alterações não salvas.'
              : <>As alterações em <strong title={scenes[0]?.path || undefined}>{scenes[0]?.name || projectName || 'Cena sem título'}</strong> serão perdidas se você sair sem salvar.</>}</p>
          </div>
        </header>
        {many && <ul aria-label="Cenas com alterações">
          {scenes.map(scene => <li key={scene.id}>
            <FilePenLine size={14} aria-hidden="true"/>
            <div><strong>{scene.name || 'Cena sem título'}</strong>
              {scene.path && <small title={scene.path}>{scene.path}</small>}
            </div>
          </li>)}
        </ul>}
        {error && <p className="quit-error" role="alert">{error}</p>}
        <footer>
          <div className="quit-actions">
            <button disabled={busy} onClick={onClose}>Cancelar</button>
            <button className="quit-save" disabled={busy} onClick={handleSaveAndQuit}>
              <Save size={14}/>{pending === 'save' ? 'Salvando…' : many ? 'Salvar tudo e sair' : 'Salvar e sair'}
            </button>
          </div>
          <button className="quit-discard" disabled={busy} onClick={handleDiscardAndQuit}>
            {pending === 'discard' ? 'Saindo…' : 'Sair sem salvar'}
          </button>
        </footer>
      </div>
    </dialog>
  );
};

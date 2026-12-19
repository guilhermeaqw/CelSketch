import { useLayoutEffect, useRef, useState } from 'react';
import { FileImage, X } from 'lucide-react';
import './RecentProjectsDialog.css';
import { projectDrop } from './projectImageDrop';

function loadThumbnails(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem('celsketch_recent_thumbs') || '{}') ?? {};
  } catch {
    return {};
  }
}

type Props = {
  paths: string[];
  onOpen: (path: string) => Promise<void>;
  onClose: () => void;
};

export function RecentProjectsDialog({ paths, onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [thumbnails] = useState(loadThumbnails);
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  const results = paths.filter(path => path.toLowerCase().includes(query.trim().toLowerCase()));

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function open(path: string) {
    if (opening) return;
    setOpening(path);
    setError('');
    try {
      await onOpen(path);
    } catch {
      setError('Não foi possível abrir o projeto. Verifique o caminho do arquivo.');
    } finally {
      setOpening('');
    }
  }

  return (
    <dialog {...projectDrop(undefined,onClose,!!opening)} ref={dialog} className="recent-projects-dialog" aria-label="Projetos recentes"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); if (!opening) onClose(); }}>
      <header>
        <h2>Projetos recentes</h2>
        <button aria-label="Fechar" disabled={!!opening} onClick={onClose}><X size={18} /></button>
      </header>
      <input type="search" placeholder="Buscar por nome ou caminho" aria-label="Buscar projetos"
        value={query} onChange={event => setQuery(event.target.value)} />
      {error && <p role="alert">{error}</p>}
      <section className="studio-grid" aria-busy={!!opening}>
        {!results.length && <p>{paths.length ? 'Nenhum resultado.' : 'Nenhum projeto recente.'}</p>}
        {results.map(path => (
          <button key={path} title={path} disabled={!!opening} onClick={() => open(path)}>
            <span className="studio-preview" aria-hidden="true">
              {thumbnails[path] ? (
                <img src={thumbnails[path]} alt="" draggable={false} />
              ) : (
                <FileImage size={34} strokeWidth={1.3} color="#5a6478" />
              )}
            </span>
            <span className="recent-caption"><strong>{path.split(/[\\/]/).pop()?.replace(/\.(celsketch|nexo|hrm)$/i, '')}</strong>
              <small>{opening === path ? 'Abrindo…' : path}</small>
            </span>
          </button>
        ))}
      </section>
    </dialog>
  );
}
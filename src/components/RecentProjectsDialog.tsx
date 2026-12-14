import { useLayoutEffect, useRef, useState } from 'react';
import { File, X } from 'lucide-react';
import './RecentProjectsDialog.css';

type Props = {
  paths: string[];
  onOpen: (path: string) => Promise<void>;
  onClose: () => void;
};

export function RecentProjectsDialog({ paths, onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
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
    <dialog ref={dialog} className="recent-projects-dialog" aria-label="Projetos recentes"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); if (!opening) onClose(); }}>
      <header>
        <h2>Projetos recentes</h2>
        <button aria-label="Fechar" disabled={!!opening} onClick={onClose}><X size={18} /></button>
      </header>
      <input type="search" placeholder="Buscar por nome ou caminho" aria-label="Buscar projetos"
        value={query} onChange={event => setQuery(event.target.value)} />
      {error && <p role="alert">{error}</p>}
      <section aria-busy={!!opening}>
        {!results.length && <p>{paths.length ? 'Nenhum resultado.' : 'Nenhum projeto recente.'}</p>}
        {results.map(path => (
          <button key={path} title={path} disabled={!!opening} onClick={() => open(path)}>
            <File size={19} />
            <span><strong>{path.split(/[\\/]/).pop()}</strong>
              <small>{opening === path ? 'Abrindo…' : path}</small>
            </span>
          </button>
        ))}
      </section>
    </dialog>
  );
}
import React, { useState } from 'react';
import './RecentReferenceBoards.css';

type Props = {
  entries: { id: string; name: string; count: number }[];
  onChoose: (id: string, mode: 'open' | 'merge') => void;
  busy: boolean;
  empty: boolean;
};

export function RecentReferenceBoards(props: Props) {
  return <RecentList key={String(props.empty)} {...props} />;
}

function RecentList({ entries, onChoose, busy, empty }: Props) {
  const [expanded, setExpanded] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const recent = entries.slice(0, 3);
  const board = recent.find(entry => entry.id === selected);

  if (!recent.length) return null;

  function choose(mode: 'open' | 'merge') {
    if (busy || !board) return;
    setSelected(null);
    setExpanded(false);
    onChoose(board.id, mode);
  }

  return (
    <details
      className="ref-recent"
      open={expanded}
      onToggle={event => {
        setExpanded(event.currentTarget.open);
        if (!event.currentTarget.open) {
          setSelected(null);
        }
      }}
    >
      <summary>Referências recentes</summary>
      <fieldset disabled={busy} aria-busy={busy} aria-label="Escolher projeto">
        {recent.map(entry => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={board?.id === entry.id}
            onClick={() => {
              setSelected(entry.id);
            }}
          >
            {entry.name} · {entry.count} {entry.count === 1 ? 'referência' : 'referências'}
          </button>
        ))}
        {board && (
          <div className="ref-recent-actions">
                <p aria-live="polite">Como deseja carregar “{board.name}”?</p>
                <button type="button" onClick={() => choose('open')}>
                  {empty ? 'Abrir referências' : 'Visualizar referências'}
                </button>
                <button type="button" onClick={() => choose('merge')}>Importar e mesclar</button>
          </div>
        )}
      </fieldset>
    </details>
  );
}

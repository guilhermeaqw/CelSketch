import React, { useState } from 'react';
import { Images, ImagePlus, ChevronLeft, ChevronRight } from 'lucide-react';
import './RecentReferenceBoards.css';

type Props = {
  entries: { id: string; name: string; count: number; cover?: string }[];
  onChoose: (id: string, mode: 'open' | 'merge') => void;
  onReadFiles: (files: FileList) => void;
  busy: boolean;
  previewFile:(file:File)=>void;
  page: (next:boolean)=>void;
  previous:boolean;
  next:boolean;
  empty: boolean;
};

export function RecentReferenceBoards(props: Props) {
  return <RecentList key={String(props.empty)} {...props} />;
}

function RecentList({ entries, onChoose, busy, empty, onReadFiles, previewFile, page, previous, next }: Props) {
  const [expanded, setExpanded] = useState(empty);
  const [selected, setSelected] = useState<string | null>(null);
  const recent = entries.slice(0, 3);
  const board = recent.find(entry => entry.id === selected);


  function browse(accept:string) {
    const input=document.createElement('input');
    input.type='file';
    input.accept=accept;
    input.multiple=accept.includes('*');
    input.onchange=()=>{
      const files=input.files;
      if(!files?.length)return;
      if(files.length===1 && /\.(pur|celsketch)$/i.test(files[0].name)){
        if(!empty)setExpanded(false);
        setSelected(null);
        previewFile(files[0]);
      }else onReadFiles(files);
    };
    input.click();
  }

  function choose(mode: 'open' | 'merge') {
    if (busy || !board) return;
    setSelected(null);
    if (!empty) setExpanded(false);
    onChoose(board.id, mode);
  }

  return (
    <div className={empty ? 'ref-start' : 'ref-history'}>
    {empty && <button className="ref-drop" onClick={()=>browse('image/*,video/*,.pur,.celsketch')}>
      <ImagePlus size={56} strokeWidth={1.1}/>
      Arraste imagens aqui
      <small>ou clique para escolher arquivos</small>
    </button>}
    <section className="ref-library">
    {(!empty||!!recent.length) && <details
      className="ref-recent"
      open={expanded}
      onToggle={event => {
        setExpanded(event.currentTarget.open);
        if (!event.currentTarget.open) {
          setSelected(null);
        }
      }}
    >
      <summary>{empty?'Referências recentes':'Importar referências de projeto'}</summary>
      <fieldset disabled={busy} aria-busy={busy} aria-label="Escolher projeto">
        {expanded && previous && <button className="ref-page" aria-label="Projetos anteriores"
          onClick={()=>{setSelected(null);page(false)}}><ChevronLeft/></button>}
        {recent.map(entry => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={board?.id === entry.id}
            onClick={() => {
              setSelected(entry.id);
            }}
          >
            {entry.cover ? <img src={entry.cover} decoding="async" alt=""/> : <Images size={24}/>}
            <strong title={entry.name}>{entry.name}</strong><small>{entry.count} {entry.count === 1 ? 'referência' : 'referências'}</small>
          </button>
        ))}
        {expanded && next && <button className="ref-page" aria-label="Próximos projetos"
          onClick={()=>{setSelected(null);page(true)}}><ChevronRight/></button>}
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
      {!empty && <button disabled={busy} onClick={()=>browse('.celsketch,.pur')}>Procurar outro projeto…</button>}
    </details>}
    {empty && <div className="ref-import">
      <button onClick={()=>browse('.celsketch')}>Importar projeto</button>
      <button onClick={()=>browse('.pur')}>Importar PureRef</button>
    </div>}
    </section>
    </div>
  );
}

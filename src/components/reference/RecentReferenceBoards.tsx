import React, { useState } from 'react';
import { Ellipsis, FolderOpen, Images, ImagePlus, ChevronLeft, ChevronRight } from 'lucide-react';
import './RecentReferenceBoards.css';

type Props = {
  entries: { id: string; name: string; count: number; cover?: string; extras?: string[] }[];
  onChoose: (id: string, mode: 'open' | 'merge') => void;
  onReadFiles: (files: FileList) => void;
  busy: boolean;
  listing: boolean;
  failed: boolean;
  refresh: () => void;
  previewFile:(file:File)=>void;
  page: (next:boolean)=>void;
  previous:boolean;
  next:boolean;
  empty: boolean;
};

export function RecentReferenceBoards(props: Props) {
  return <RecentList key={String(props.empty)} {...props} />;
}

function RecentList({ entries, onChoose, busy, listing, failed, refresh, empty, onReadFiles, previewFile, page, previous, next }: Props) {
  const [expanded, setExpanded] = useState(empty);
  const [more,setMore] = useState(false);
  const recent = entries.slice(0, 3);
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
        setMore(false);
        previewFile(files[0]);
      }else onReadFiles(files);
    };
    input.click();
  }

  return (
    <div className={empty ? 'ref-start' : 'ref-history'}>
    {empty && <button className="ref-drop" onClick={()=>browse('image/*,video/*,.pur,.celsketch')}>
      <ImagePlus size={56} strokeWidth={1.1}/>
      Arraste imagens aqui
      <small>ou clique para escolher arquivos</small>
    </button>}
    <section className="ref-library" onKeyDown={e=>{if(e.key==="Escape")setMore(false)}}>
    {empty && <header className="ref-library-title">
      <strong>Projetos recentes</strong>
      <button aria-label="Mais opções" title="Mais opções" aria-expanded={more}
        onClick={()=>setMore(!more)}><Ellipsis size={18}/></button>
    </header>}
    {empty && more && <button className="ref-browse" disabled={busy} onClick={()=>browse('.celsketch')}>
      <FolderOpen size={16}/> Abrir referências de outro projeto…
    </button>}
    <details className="ref-recent" open={expanded}
      onKeyDown={e=>{if(e.key==='Escape' && !empty)setExpanded(false)}}>
      <summary hidden={empty} aria-expanded={expanded} onClick={e=>{
        e.preventDefault();
        if(!expanded) refresh();
        setExpanded(!expanded);
      }}><Ellipsis size={17}/> Referências de outros projetos</summary>
      {expanded && !recent.length && <div className="ref-list-message" role="status">
        {listing ? 'Buscando referências…' : failed ? 'Não foi possível listar os projetos.' : 'Nenhum outro projeto com referências salvas.'}
        {!listing && <button onClick={refresh}>{failed?'Tentar novamente':'Atualizar'}</button>}
      </div>}
      <fieldset disabled={busy || listing} aria-busy={busy || listing} aria-label="Escolher projeto">
        {expanded && previous && <button className="ref-page" aria-label="Projetos anteriores"
          onClick={()=>{page(false)}}><ChevronLeft/></button>}
        {recent.map(entry => (
          <button
            key={entry.id}
            type="button"
            className="ref-card"
            onClick={() => {
              if(!empty)setExpanded(false);
              setMore(false);
              onChoose(entry.id,'open');
            }}
          >
            <span className="ref-mosaic">
              {entry.cover ? [entry.cover,...entry.extras??[]].map((url,i)=>
                <img key={i} src={url} decoding="async" alt=""/>) : <Images size={24}/>}
            </span>
            <strong title={entry.name}>{entry.name}</strong><small>{entry.count} {entry.count === 1 ? 'referência' : 'referências'}</small>
          </button>
        ))}
        {expanded && next && <button className="ref-page" aria-label="Próximos projetos"
          onClick={()=>{page(true)}}><ChevronRight/></button>}
      </fieldset>
      {!empty && <button disabled={busy} onClick={()=>browse('.celsketch,.pur')}>Escolher arquivo…</button>}
    </details>
    </section>
    </div>
  );
}

import { useState, useRef, useEffect } from 'react';
import { ProjectActivityDialog } from './ProjectActivityDialog';
import { FileImage, Play, X } from 'lucide-react';
import type { useClientFolders } from './ClientFolders';
import type { useWelcomeRecents } from './useWelcomeRecents';
import type { useRecentDrag } from './useRecentDrag';

interface ProjectGridProps {
  library: Pick<ReturnType<typeof useClientFolders>, 'move' | 'paths' | 'sortable' | 'recentOnly' | 'forget' | 'picker' | 'boards'>;
  recents: Omit<ReturnType<typeof useWelcomeRecents>, 'handleClearRecents' | 'rememberRecent' | 'moveRecent'>;
  drag: ReturnType<typeof useRecentDrag>;
  busy?: boolean;
  featured?: number;
  handleOpenRecent: (filePath: string) => void;
}

export function formatProjectTitle(fp: string): string {
  const base = fp.split(/[\\/]/).pop() || fp;
  return base.replace(/\.(celsketch|nexo|hrm)$/i, '');
}

export function ProjectGrid({ library, recents, drag, busy, featured=0, handleOpenRecent }: ProjectGridProps) {
  const {
    recentProjects, recentThumbs, recentAnimData, hoveredPath, setHoveredPath,
    loadingHoverPath, hoverFrameIdx, handleRemoveRecent
  } = recents;
  const grid=useRef<HTMLDivElement>(null);
  const signature=JSON.stringify(library.paths);
  const {ensureCover}=recents;
  useEffect(()=>{
    const root=grid.current;
    if(!root)return;
    const visible=new Set<Element>();
    const observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting){visible.delete(target);continue}
        visible.add(target);
        const path=library.paths[Number(target.getAttribute('data-card-index'))];
        if(path)ensureCover(path,()=>visible.has(target));
      }
    },{rootMargin:'180px'});
    root.querySelectorAll('[data-card-index]').forEach(el=>observer.observe(el));
    return ()=>{observer.disconnect();visible.clear()};
  },[signature,ensureCover,featured]);
  const [selected, select] = useState<string | null>(null);
  const { draggingIdx, dragOverIdx, cardRefs, startRecentDrag } = drag;

  const cards = library.paths.map((fp, idx) => {
          const activate = () => {
            if (busy || drag.didDragRef.current) return;
            handleOpenRecent(fp);
          };
          const draggable = library.sortable && recentProjects[idx] === fp;
          const title = formatProjectTitle(fp);
          const animInfo = recentAnimData[fp];
          const isHovered = hoveredPath === fp;
          const isAnimated = Boolean(animInfo && animInfo.frames.length > 1);
          const activeSrc =
            isHovered && isAnimated && animInfo
              ? animInfo.frames[hoverFrameIdx % animInfo.frames.length]
              : recentThumbs[fp];
          const isBeingDragged = draggingIdx === idx;
          const isDropTarget = draggingIdx !== null && dragOverIdx === idx && draggingIdx !== idx;

          return (
            <div
              key={fp}
              ref={(el) => {
                if (el && draggable) cardRefs.current.set(idx, el);
                else cardRefs.current.delete(idx);
              }}
              onPointerDown={busy ? undefined : e => startRecentDrag(idx, e, draggable, id => library.move(fp, id))}
              onClick={activate}
              onContextMenu={event => {
                event.preventDefault();
                if (!busy) select(fp);
              }}
              onMouseEnter={() => setHoveredPath(fp)}
              onMouseLeave={() => setHoveredPath(null)}
              title={title + '\nClique para abrir • Botão direito para ver atividade' + (draggable ? ' • Arraste para reorganizar' : '')}
              style={idx<featured ? {animationDelay:idx*28+'ms'}:undefined}
              data-card-index={idx} className="studio-card" {...library.boards.target("",fp)}
              data-dragged={isBeingDragged}
              data-target={isDropTarget}
            >
              <button className="studio-card-open" disabled={busy} aria-label={`Abrir ${title}`} />
              <div className="studio-preview">
                {activeSrc ? (
                  <img
                    src={activeSrc}
                    alt={title}
                    draggable={false}
                  />
                ) : (
                  <FileImage size={34} strokeWidth={1.3} color="#5a6478" />
                )}

                <button className="studio-remove" onPointerDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    if (library.recentOnly || library.forget(fp)) handleRemoveRecent(e, fp);
                  }} title={library.recentOnly ? 'Remover dos recentes' : 'Remover da Biblioteca sem apagar o arquivo'}>
                  <X size={13} />
                </button>
                {/* Animated FPS Badge or Subtle Loading Indicator */}
                {isAnimated && animInfo && isHovered ? (
                  <span
                    style={{
                      position: 'absolute',
                      left: 7,
                      bottom: 7,
                      background: isHovered ? 'rgba(37, 99, 235, 0.92)' : 'rgba(15, 23, 42, 0.82)',
                      color: isHovered ? '#ffffff' : '#93c5fd',
                      fontSize: 9.5,
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: 4,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      pointerEvents: 'none'
                    }}
                  >
                    <Play size={8} fill="currentColor" />
                    {animInfo.fps} FPS
                  </span>
                ) : isHovered && loadingHoverPath === fp ? (
                  <span
                    style={{
                      position: 'absolute',
                      left: 7,
                      bottom: 7,
                      background: 'rgba(15, 23, 42, 0.85)',
                      color: '#cbd5e1',
                      fontSize: 9.5,
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: 4,
                      pointerEvents: 'none'
                    }}
                  >
                    Carregando...
                  </span>
                ) : null}
              </div>

              {library.picker(fp,title)}{library.boards.badge(fp)}
              <div className="studio-caption">
                <div><strong>{title}</strong></div>
              </div>
            </div>
          );
        });
  return (
    <div className="studio-scroll" ref={grid}>
      {featured>0 && <>
        <h2 className="panorama-label">Recentes</h2>
        <div className="panorama-strip">{cards.slice(0,featured)}</div>
        {cards.length>featured && <h2 className="panorama-label">Outros projetos</h2>}
      </>}
      <div className="studio-grid">{cards.slice(featured)}</div>
      {selected && <ProjectActivityDialog path={selected} title={formatProjectTitle(selected)}
        close={() => select(null)} />}
    </div>
  );
}

import { useState } from 'react';
import { ProjectActivityDialog } from './ProjectActivityDialog';
import { FileImage, Film, Play, X } from 'lucide-react';
import type { useClientFolders } from './ClientFolders';
import type { useWelcomeRecents } from './useWelcomeRecents';
import type { useRecentDrag } from './useRecentDrag';

interface ProjectGridProps {
  library: Pick<ReturnType<typeof useClientFolders>, 'paths' | 'sortable' | 'recentOnly' | 'forget' | 'picker'>;
  recents: Omit<ReturnType<typeof useWelcomeRecents>, 'handleClearRecents' | 'rememberRecent' | 'moveRecent'>;
  drag: ReturnType<typeof useRecentDrag>;
  busy?: boolean;
  handleOpenRecent: (filePath: string) => void;
}

function formatProjectTitle(fp: string): string {
  const base = fp.split(/[\\/]/).pop() || fp;
  return base.replace(/\.(celsketch|nexo|hrm)$/i, '');
}

function formatParentFolder(fp: string): string {
  const parts = fp.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 1) return '';
  return parts[parts.length - 2] || '';
}

export function ProjectGrid({ library, recents, drag, busy, handleOpenRecent }: ProjectGridProps) {
  const {
    recentProjects, recentThumbs, recentAnimData, hoveredPath, setHoveredPath,
    loadingHoverPath, hoverFrameIdx, handleRemoveRecent
  } = recents;
  const [selected, select] = useState<string | null>(null);
  const { draggingIdx, dragOverIdx, cardRefs, startRecentDrag } = drag;

  return (
    <div className="studio-scroll">
      <div className="studio-grid">
        {library.paths.map((fp, idx) => {
          const recent = recentProjects.includes(fp);
          const activate = () => {
            if (busy || drag.didDragRef.current) return;
            if (recent) select(fp);
            else handleOpenRecent(fp);
          };
          const draggable = library.sortable && recentProjects[idx] === fp;
          const title = formatProjectTitle(fp);
          const folder = formatParentFolder(fp);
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
              onPointerDown={draggable ? (e) => startRecentDrag(idx, e) : undefined}
              onClick={activate}
              onMouseEnter={() => setHoveredPath(fp)}
              onMouseLeave={() => setHoveredPath(null)}
              title={fp + (recent ? '\nVer atividade' : '\nClique para abrir') + (draggable ? ' • Arraste para reorganizar' : '')}
              className="studio-card"
              data-dragged={isBeingDragged}
              data-target={isDropTarget}
            >
              <button className="studio-card-open" disabled={busy} aria-label={recent ? `Ver atividade de ${title}` : `Abrir ${title}`}
                aria-haspopup={recent ? 'dialog' : undefined} />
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
                {isAnimated && animInfo ? (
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

              {library.picker(fp,title)}
              <div className="studio-caption">
                <Film size={16} aria-hidden="true" />
                <div><strong>{title}</strong>{folder && <small>{folder}</small>}</div>
                {recent && <button className="recent-direct" disabled={busy} aria-label={`Abrir ${title}`}
                  title="Abrir projeto" onPointerDown={event => event.stopPropagation()}
                  onClick={event => {
                    event.stopPropagation();
                    handleOpenRecent(fp);
                  }}>Abrir</button>}
              </div>
            </div>
          );
        })}
      </div>
      {selected && <ProjectActivityDialog path={selected} title={formatProjectTitle(selected)}
        busy={busy} close={() => select(null)} open={() => handleOpenRecent(selected)} />}
    </div>
  );
}

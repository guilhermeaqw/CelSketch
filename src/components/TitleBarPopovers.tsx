import { OpacityValue } from './OpacityValue';
import React from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, Trash2, Video, Play } from 'lucide-react';

import { useHarmonyStore } from '../store/useHarmonyStore';

function StrokeControls() {
  const erasing = useHarmonyStore(s => s.activeTool === 'eraser');
  const bucket = useHarmonyStore(s => s.activeTool === 'paint' || s.activeTool === 'enclosefill');
  const opacity = useHarmonyStore(s => erasing ? s.eraserOpacity : bucket ? s.bucketOpacity : s.brushOpacity);
  const { setBrushOpacity, setEraserOpacity, setBucketOpacity } = useHarmonyStore.getState();
  return <div className="stroke-controls">
    <span>{erasing?'Opacidade da borracha':bucket?'Opacidade do balde':'Opacidade do pincel'}</span>
      <OpacityValue label="Opacidade" value={opacity} min={5} commit={erasing?setEraserOpacity:bucket?setBucketOpacity:setBrushOpacity}/>
      <input aria-label="Opacidade" type="range" min={5} max={100} value={Math.round(opacity*100)} onChange={e=>(erasing?setEraserOpacity:bucket?setBucketOpacity:setBrushOpacity)(+e.target.value/100)}/>
  </div>;
}

export interface TitleBarPopoversProps {
  openPopover: { kind: 'guides' | 'rec' | 'stroke'; left: number; top: number } | null;
  onClose: () => void;
  showGrid: boolean;
  symmetryMode: 'none' | 'vertical';
  perspectiveMode: 0 | 1 | 2 | 3 | 4;
  onToggleGrid: () => void;
  onToggleSymmetry: () => void;
  onSetPerspectiveMode: (mode: 0 | 1 | 2 | 3 | 4) => void;
  timelapseRecording: boolean;
  timelapseRootDir: string | null;
  timelapseCount: number;
  timelapseBusy: boolean;
  onToggleRecording: () => void;
  onSetTimelapseRootDir: (dir: string | null) => void;
  onExportTimelapse: () => void;
  onClearTimelapse: () => void;
}

export const TitleBarPopovers: React.FC<TitleBarPopoversProps> = ({
  openPopover,
  onClose,
  showGrid,
  symmetryMode,
  perspectiveMode,
  onToggleGrid,
  onToggleSymmetry,
  onSetPerspectiveMode,
  timelapseRecording,
  timelapseRootDir,
  timelapseCount,
  timelapseBusy,
  onToggleRecording,
  onSetTimelapseRootDir,
  onExportTimelapse,
  onClearTimelapse
}) => {
  if (!openPopover) return null;

  return createPortal(
    <div
      data-tb-popover="true"
      style={{
        position: 'fixed',
        left: openPopover.left,
        top: openPopover.top,
        width: openPopover.kind === 'rec' ? 250 : 215,
        background: 'var(--bg-panel)',
        border: '1px solid var(--studio-line)',
        borderRadius: 8,
        padding: 6,
        boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: 3
      }}
    >
      {openPopover.kind === 'stroke' && <StrokeControls/>}
      {openPopover.kind === 'guides' && (
        <>
          <div style={{ padding: '3px 8px', fontSize: 10, color: '#8e96a8', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Guias de Desenho
          </div>
          <button className="dropdown-item" onClick={onToggleGrid}>
            <span>Grade 12-Field</span>
            <span style={{ color: '#60a5fa' }}>{showGrid ? '✓' : ''}</span>
          </button>
          <button className="dropdown-item" onClick={()=>{
            onClose();window.dispatchEvent(new CustomEvent('celsketch:toggle-ellipse-ruler'));
          }}>Régua de elipse</button>
          <button className="dropdown-item" onClick={onToggleSymmetry}>
            <span>Simetria</span>
            <span style={{ color: '#60a5fa' }}>{symmetryMode === 'vertical' ? '✓' : ''}</span>
          </button>
          <div className="dropdown-sep" />
          <div style={{ padding: '3px 8px', fontSize: 10, color: '#8e96a8', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Régua de Perspectiva
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4, padding: '2px 6px 4px' }}>
            {([
              { v: 0, l: 'Off' },
              { v: 1, l: '1P' },
              { v: 2, l: '2P' },
              { v: 3, l: '3P' },
              { v: 4, l: 'Eye' }
            ] as const).map((opt) => (
              <button
                key={opt.v}
                onClick={() => onSetPerspectiveMode(opt.v)}
                style={{
                  padding: '4px 0',
                  borderRadius: 4,
                  border: perspectiveMode === opt.v ? '1px solid #3a86ff' : '1px solid #3d4250',
                  background: perspectiveMode === opt.v ? 'rgba(58,134,255,0.22)' : '#1d2027',
                  color: perspectiveMode === opt.v ? '#dbeafe' : '#bbb',
                  fontSize: 10.5,
                  cursor: 'pointer'
                }}
              >
                {opt.l}
              </button>
            ))}
          </div>
        </>
      )}

      {openPopover.kind === 'rec' && (
        <div className="rec-actions">
          <strong>Timelapse · {timelapseCount} quadros</strong>
          <button onClick={()=>{onToggleRecording();onClose()}}><i data-on={timelapseRecording}/>{timelapseRecording?'Pausar gravação':'Iniciar gravação'}</button>
          <button disabled={!timelapseCount || timelapseBusy} onClick={()=>{onClose();onExportTimelapse()}}><Play/>Ver timelapse</button>
          <button disabled={!timelapseCount || timelapseBusy} onClick={()=>{onClose();onExportTimelapse()}}><Video/>Exportar timelapse…</button>
          <details><summary>Opções de gravação</summary>
            <label><input type="checkbox" defaultChecked={localStorage.getItem('celsketch.rec.new')==='true'} onChange={e=>localStorage.setItem('celsketch.rec.new',String(e.target.checked))}/> Iniciar REC em novos projetos</label>
            <button onClick={async()=>{
              const res=await window.harmonyAPI?.pickDirectory('Salvar cópias dos quadros');
              if(res?.dirPath&&!res.canceled)onSetTimelapseRootDir(res.dirPath);
            }} title={timelapseRootDir||undefined}><FolderOpen/>{timelapseRootDir?'Trocar pasta de cópias':'Salvar cópias em pasta…'}</button>
            {timelapseRootDir&&<button onClick={()=>onSetTimelapseRootDir(null)}>Parar de salvar cópias</button>}
          </details>
          {timelapseCount>0&&<details><summary>Deletar gravação</summary>
            <p>Apagar o timelapse deste projeto? Cópias em pastas serão mantidas.</p>
            <button disabled={timelapseBusy} onClick={()=>{onClearTimelapse();onClose()}}><Trash2/>Confirmar exclusão</button>
          </details>}
        </div>
      )}
    </div>,
    document.body
  );
};

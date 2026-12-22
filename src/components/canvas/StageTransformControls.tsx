import { FlipHorizontal2, FlipVertical2, RotateCw, Check, X } from 'lucide-react';
import { useMenuBounds } from '../useMenuBounds';
import type { Point } from '../../types/harmony';

export interface TransformControlsProps {
  transformActive: boolean;
  transformQuad: { tl: Point; tr: Point; br: Point; bl: Point } | null;
  transformSubMode: 'scale' | 'perspective';
  transformMenuPos: { x: number; y: number } | null;
  onSetTransformSubMode: (mode: 'scale' | 'perspective') => void;
  onCloseTransformMenu: () => void;
  onFlipQuadH: () => void;
  onFlipQuadV: () => void;
  onRotateQuadBy: (deg: number) => void;
  onCommitTransform: () => void;
  onCancelTransform: () => void;
}

export function StageTransformControls({
  transformActive,
  transformQuad,
  transformSubMode,
  transformMenuPos,
  onSetTransformSubMode,
  onCloseTransformMenu,
  onFlipQuadH,
  onFlipQuadV,
  onRotateQuadBy,
  onCommitTransform,
  onCancelTransform,
}: TransformControlsProps) {
  const menuRef = useMenuBounds(transformMenuPos?.x, transformMenuPos?.y);
  return (
    <>
      {/* Floating Free Transform / Perspective Action Bar (Ctrl+T) */}
      {transformActive && transformQuad && (
        <div role="group" aria-label="Transformação" style={{
          position:'absolute', top:10, left:'50%', transform:'translateX(-50%)', zIndex:55,
          display:'flex', flexWrap:'wrap', justifyContent:'center', alignItems:'center', gap:5,
          width:'max-content', maxWidth:'calc(100% - 16px)', padding:5,
          background:'var(--bg-panel)', border:'1px solid var(--studio-line)',
          borderRadius:8, boxShadow:'0 5px 16px #0003'
        }}>
          <button className={transformSubMode==='scale'?'icon-btn active':'icon-btn'}
            aria-pressed={transformSubMode==='scale'} onClick={()=>onSetTransformSubMode('scale')}>Escala / Girar</button>
          <button className={transformSubMode==='perspective'?'icon-btn active':'icon-btn'}
            aria-pressed={transformSubMode==='perspective'} onClick={()=>onSetTransformSubMode('perspective')}>Perspectiva</button>
          <div className="tb-sep"/>
          <button className="icon-btn" onClick={onFlipQuadH} title="Espelhar na horizontal" aria-label="Espelhar na horizontal"><FlipHorizontal2 size={16}/></button>
          <button className="icon-btn" onClick={onFlipQuadV} title="Espelhar na vertical" aria-label="Espelhar na vertical"><FlipVertical2 size={16}/></button>
          <button className="icon-btn" onClick={()=>onRotateQuadBy(90)} title="Girar 90° no sentido horário" aria-label="Girar 90° no sentido horário"><RotateCw size={16}/></button>
          <div className="tb-sep"/>
          <button className="icon-btn" onClick={onCancelTransform} title="Cancelar (Esc)" aria-label="Cancelar"><X size={16}/></button>
          <button className="icon-btn active" onClick={onCommitTransform} title="Aplicar (Enter)"><Check size={16}/>Aplicar</button>
        </div>
      )}

      {/* Right-click Context Menu inside Free Transform */}
      {transformActive && transformMenuPos && (
        <div ref={menuRef} className="dropdown-menu" style={{ left: transformMenuPos.x, top: transformMenuPos.y, zIndex: 90 }}>
          <button
            className="dropdown-item"
            onClick={() => {
              onSetTransformSubMode('scale');
              onCloseTransformMenu();
            }}
          >
            <span>Escala / Girar</span>
          </button>
          <button
            className="dropdown-item"
            onClick={() => {
              onSetTransformSubMode('perspective');
              onCloseTransformMenu();
            }}
          >
            <span>Distorcer / Perspectiva (ou segure Ctrl)</span>
          </button>
          <div className="dropdown-sep" />
          <button
            className="dropdown-item"
            onClick={() => {
              onRotateQuadBy(90);
              onCloseTransformMenu();
            }}
          >
            <span>Girar 90° Horário</span>
          </button>
          <button
            className="dropdown-item"
            onClick={() => {
              onRotateQuadBy(-90);
              onCloseTransformMenu();
            }}
          >
            <span>Girar 90° Anti-horário</span>
          </button>
          <button
            className="dropdown-item"
            onClick={() => {
              onRotateQuadBy(180);
              onCloseTransformMenu();
            }}
          >
            <span>Girar 180°</span>
          </button>
          <div className="dropdown-sep" />
          <button
            className="dropdown-item"
            onClick={() => {
              onFlipQuadH();
              onCloseTransformMenu();
            }}
          >
            <span>Virar Horizontalmente</span>
          </button>
          <button
            className="dropdown-item"
            onClick={() => {
              onFlipQuadV();
              onCloseTransformMenu();
            }}
          >
            <span>Virar Verticalmente</span>
          </button>
        </div>
      )}
    </>
  );
}

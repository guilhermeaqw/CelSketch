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
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(34, 34, 34, 0.96)',
            border: '1px solid #4a4a4a',
            borderRadius: 5,
            padding: '5px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            boxShadow: '0 6px 20px rgba(0,0,0,0.6)',
            zIndex: 55
          }}
        >
          <span style={{ fontSize: 11, color: '#bbb', fontWeight: 600, marginRight: 4 }}>Transform:</span>
          <button
            className={`icon-btn ${transformSubMode === 'scale' ? 'active' : ''}`}
            onClick={() => onSetTransformSubMode('scale')}
          >
            Escala / Girar
          </button>
          <button
            className={`icon-btn ${transformSubMode === 'perspective' ? 'active' : ''}`}
            onClick={() => onSetTransformSubMode('perspective')}
          >
            Perspectiva
          </button>
          <div className="tb-sep" />
          <button className="icon-btn" onClick={onFlipQuadH}>
            Flip H
          </button>
          <button className="icon-btn" onClick={onFlipQuadV}>
            Flip V
          </button>
          <button className="icon-btn" onClick={() => onRotateQuadBy(90)} title="Girar 90° Horário">
            90° ↻
          </button>
          <div className="tb-sep" />
          <button className="icon-btn active" onClick={onCommitTransform} style={{ fontWeight: 600 }}>
            Aplicar (Enter)
          </button>
          <button className="icon-btn" onClick={onCancelTransform}>
            Cancelar (Esc)
          </button>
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

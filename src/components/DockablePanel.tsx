import React from 'react';
import { Maximize2, Minimize2, GripHorizontal, X } from 'lucide-react';
import { useDockablePanel, type DockablePanelOptions } from './useDockablePanel';

interface DockablePanelProps extends DockablePanelOptions {
  onClose?: () => void;
  children: React.ReactNode;
}

export const DockablePanel: React.FC<DockablePanelProps> = ({ onClose, children, ...options }) => {
  const { title, dockSide } = options;
  const {
    isFloating, setIsFloating, dockedSize, floatPos, floatSize, floatZ,
    bringToFront, enterFloat, startDockResize, startFloatMove, startFloatResize
  } = useDockablePanel(options);

  // UNIFIED TREE DEPTH across Floating & Docked modes so toggling Float/Dock NEVER unmounts & wipes child panel state!
  const outerStyle: React.CSSProperties = isFloating
    ? {
        position: 'fixed',
        left: floatPos.x,
        top: floatPos.y,
        width: floatSize.w,
        height: floatSize.h,
        background: 'var(--bg-panel)',
        border: '1px solid #4c4c4c',
        borderRadius: 5,
        boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
        zIndex: floatZ,
        display: 'flex',
        flexDirection: 'row',
        overflow: 'hidden'
      }
    : dockSide === 'right' || dockSide === 'left'
    ? { width: dockedSize, display: 'flex', flexDirection: 'row', position: 'relative', flexShrink: 0 }
    : { height: dockedSize, display: 'flex', flexDirection: 'column', position: 'relative', flexShrink: 0 };

  return (
    <div data-dock-panel={title} style={outerStyle} onPointerDown={isFloating ? bringToFront : undefined}>
      {!isFloating && dockSide === 'right' && (
        <div
          onPointerDown={startDockResize}
          title="Arraste para redimensionar"
          style={{
            width: 6,
            cursor: 'ew-resize',
            touchAction: 'none',
            background: 'var(--bg-app)',
            flexShrink: 0
          }}
        />
      )}
      {!isFloating && dockSide === 'bottom' && (
        <div
          onPointerDown={startDockResize}
          title="Arraste para redimensionar"
          style={{
            height: 6,
            cursor: 'ns-resize',
            touchAction: 'none',
            background: 'var(--bg-app)',
            flexShrink: 0
          }}
        />
      )}

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, background: 'var(--bg-panel)' }}>
        <div
          onPointerDown={isFloating ? startFloatMove : undefined}
          className="dock-heading"
          onDoubleClick={() => (isFloating ? setIsFloating(false) : enterFloat())}
          style={{
            height: isFloating ? 24 : 20,
            background: isFloating ? '#202020' : '#222222',
            borderBottom: '1px solid var(--studio-line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 6px',
            cursor: isFloating ? 'grab' : undefined,
            touchAction: isFloating ? 'none' : undefined,
            flexShrink: 0
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: isFloating ? 10.5 : 10, color: isFloating ? '#bbb' : '#888', overflow: 'hidden' }}>
            {isFloating && <GripHorizontal size={12} style={{ flexShrink: 0 }} />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title === 'Tarefas & Notas' ? 'Notas' : title === 'Tools' ? 'Ferramentas' : title === 'Colour & Brushes' ? 'Inspetor' : title}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
            <button
              className="icon-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => (isFloating ? setIsFloating(false) : enterFloat())}
              title={isFloating ? 'Encaixar painel de volta (Dock)' : 'Soltar painel para arrastar livremente (Float)'}
              style={{ height: isFloating ? 18 : 16, minWidth: isFloating ? 18 : 16, padding: 0, flexShrink: 0 }}
            >
              {isFloating ? <Minimize2 size={11} /> : <Maximize2 size={10} />}
            </button>
            {onClose && (
              <button
                className="icon-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onClose}
                title="Fechar painel"
                style={{ height: isFloating ? 18 : 16, minWidth: isFloating ? 18 : 16, padding: 0, flexShrink: 0 }}
              >
                <X size={isFloating ? 11 : 10} />
              </button>
            )}
          </div>
        </div>

        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            minHeight: 0,
            overflow: 'hidden'
          }}
        >
          {children}
        </div>
      </div>

      {!isFloating && dockSide === 'left' && (
        <div
          onPointerDown={startDockResize}
          title="Arraste para redimensionar"
          style={{
            width: 5,
            cursor: 'ew-resize',
            background: 'var(--bg-app)',
            flexShrink: 0,
            touchAction: 'none'
          }}
        />
      )}

      {isFloating && (
        <div
          onPointerDown={startFloatResize}
          title="Arraste para redimensionar"
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: 14,
            height: 14,
            cursor: 'nwse-resize',
            touchAction: 'none',
            background: 'linear-gradient(135deg, transparent 50%, #5b93e6 50%)',
            opacity: 0.75
          }}
        />
      )}
    </div>
  );
};

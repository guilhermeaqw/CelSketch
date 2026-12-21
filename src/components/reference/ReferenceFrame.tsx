import React, { useState, useEffect } from 'react';

interface Props {
  children: React.ReactNode;
  standalone: boolean;
  isFocused: boolean;
  setIsHovered: (value: boolean) => void;
  setIsDomFocused: (value: boolean) => void;
  winPos: { x: number; y: number };
  setWinPos: React.Dispatch<React.SetStateAction<Props['winPos']>>;
  winSize: { w: number; h: number };
  winOpacity: number;
  startWindowDrag: (event: React.PointerEvent) => void;
  importDrop: (data: DataTransfer) => Promise<void>;
}

export function ReferenceFrame({
  children, standalone, isFocused, setIsHovered, setIsDomFocused,
  winPos, setWinPos, winSize, winOpacity, startWindowDrag, importDrop
}: Props) {
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    const onWinResize = () => {
      if (standalone) return;
      setWinPos((p) => ({
        x: Math.max(8, Math.min(Math.max(8, window.innerWidth - 160), p.x)),
        y: Math.max(32, Math.min(Math.max(32, window.innerHeight - 90), p.y))
      }));
    };
    window.addEventListener('resize', onWinResize);
    return () => window.removeEventListener('resize', onWinResize);
  }, [standalone, setWinPos]);

  return (
    <div
      tabIndex={0}
      data-ref-window={isFocused ? 'active' : 'idle'}
      onPointerDownCapture={e => {
        if (e.button !== 2 || (e.target as Element).closest('.no-drag')) return;
        e.stopPropagation();
        startWindowDrag(e);
      }}
      onContextMenu={e => e.preventDefault()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsDomFocused(true)}
      onBlur={() => setIsDomFocused(false)}
      style={
        standalone
          ? {
              width: '100vw',
              height: '100vh',
              background: 'var(--bg-panel)',
              border: isDragOver ? '2px dashed #3a86ff' : '1px solid #2b303c',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              outline: 'none'
            }
          : {
              position: 'fixed',
              left: winPos.x,
              top: winPos.y,
              ...{ '--ref-picker-limit': Math.max(100,winSize.h-56)+'px' },
              width: winSize.w,
              height: winSize.h,
              zIndex: 900,
              opacity: winOpacity,
              background: 'var(--bg-panel)',
              border: isDragOver ? '2px dashed #3a86ff' : '1px solid #3c4252',
              borderRadius: 8,
              boxShadow: '0 14px 38px rgba(0,0,0,0.68)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              outline: 'none'
            }
      }
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        void importDrop(e.dataTransfer);
      }}
    >
      {children}
    </div>
  );
}

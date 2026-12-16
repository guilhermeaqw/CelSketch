import { useEffect, useRef, useState } from 'react';
import { preference, remember, type Workspace } from '../store/illustration';

export interface DockablePanelOptions {
  workspace?: Workspace;
  title: string;
  dockSide: 'right' | 'bottom' | 'left';
  defaultDockedSize: number;
  minDockedSize: number;
  maxDockedSize: number;
  defaultFloatPos: { x: number; y: number };
  defaultFloatSize: { w: number; h: number };
}

// Dynamic z-index counter so clicking any floating panel brings it cleanly to the front
let globalFloatZ = 800;

function clampFloatPos(pos: { x: number; y: number }, size: { w: number; h: number }) {
  return {
    x: Math.max(0, Math.min(Math.max(0, window.innerWidth - Math.min(size.w, 120)), pos.x)),
    y: Math.max(30, Math.min(Math.max(30, window.innerHeight - 60), pos.y))
  };
}

export function useDockablePanel({
  title, workspace, dockSide, defaultDockedSize, minDockedSize, maxDockedSize,
  defaultFloatPos, defaultFloatSize
}: DockablePanelOptions) {
  const key = workspace + '.' + title;
  const [saved] = useState(() => preference(key, { isFloating: false, dockedSize: defaultDockedSize, floatPos: defaultFloatPos, floatSize: defaultFloatSize }));
  const [isFloating, setIsFloating] = useState(saved.isFloating);
  const [dockedSize, setDockedSize] = useState(saved.dockedSize);
  const [floatPos, setFloatPos] = useState(() => clampFloatPos(saved.floatPos, saved.floatSize));
  const [floatSize, setFloatSize] = useState(saved.floatSize);
  const latestGeometry = useRef(saved);
  latestGeometry.current = { isFloating, dockedSize, floatPos, floatSize };
  useEffect(() => () => remember(key, latestGeometry.current), [key]);
  useEffect(() => {
    const timer = setTimeout(() => remember(key, latestGeometry.current), 160);
    return () => clearTimeout(timer);
  }, [key, isFloating, dockedSize, floatPos, floatSize]);
  const floatSizeRef = useRef(floatSize);
  floatSizeRef.current = floatSize;
  const [floatZ, setFloatZ] = useState(() => ++globalFloatZ);

  const minFloatW = Math.min(160, defaultFloatSize.w);

  const dragState = useRef<{
    type: 'dock-resize' | 'float-move' | 'float-resize' | null;
    startX: number;
    startY: number;
    startSize: number;
    startPos: { x: number; y: number };
    startFloatSize: { w: number; h: number };
  }>({
    type: null,
    startX: 0,
    startY: 0,
    startSize: defaultDockedSize,
    startPos: defaultFloatPos,
    startFloatSize: defaultFloatSize
  });

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const st = dragState.current;
      if (!st.type) return;

      if (st.type === 'dock-resize') {
        if (dockSide === 'right') {
          const delta = st.startX - e.clientX;
          setDockedSize(Math.max(minDockedSize, Math.min(maxDockedSize, st.startSize + delta)));
        } else if (dockSide === 'left') {
          const delta = e.clientX - st.startX;
          setDockedSize(Math.max(minDockedSize, Math.min(maxDockedSize, st.startSize + delta)));
        } else if (dockSide === 'bottom') {
          const delta = st.startY - e.clientY;
          setDockedSize(Math.max(minDockedSize, Math.min(maxDockedSize, st.startSize + delta)));
        }
      } else if (st.type === 'float-move') {
        const nx = Math.max(0, Math.min(window.innerWidth - 100, st.startPos.x + (e.clientX - st.startX)));
        const ny = Math.max(30, Math.min(window.innerHeight - 60, st.startPos.y + (e.clientY - st.startY)));
        setFloatPos({ x: nx, y: ny });
      } else if (st.type === 'float-resize') {
        const nw = Math.max(minFloatW, Math.min(window.innerWidth - 40, st.startFloatSize.w + (e.clientX - st.startX)));
        const nh = Math.max(120, Math.min(window.innerHeight - 60, st.startFloatSize.h + (e.clientY - st.startY)));
        setFloatSize({ w: nw, h: nh });
      }
    };

    const stopDrag = () => {
      dragState.current.type = null;
    };

    const onResize = () => {
      setFloatPos((p) => clampFloatPos(p, floatSizeRef.current));
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    window.addEventListener('blur', stopDrag);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      window.removeEventListener('blur', stopDrag);
      window.removeEventListener('resize', onResize);
    };
  }, [dockSide, minDockedSize, maxDockedSize, minFloatW]);

  const bringToFront = () => {
    if (floatZ < globalFloatZ) {
      globalFloatZ = Math.min(890, globalFloatZ + 1);
      setFloatZ(globalFloatZ);
    }
  };

  const enterFloat = () => {
    setFloatPos((p) => clampFloatPos(p, floatSize));
    bringToFront();
    setIsFloating(true);
  };

  const startDockResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragState.current = {
      type: 'dock-resize',
      startX: e.clientX,
      startY: e.clientY,
      startSize: dockedSize,
      startPos: floatPos,
      startFloatSize: floatSize
    };
  };

  const startFloatMove = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    bringToFront();
    dragState.current = {
      type: 'float-move',
      startX: e.clientX,
      startY: e.clientY,
      startSize: dockedSize,
      startPos: { ...floatPos },
      startFloatSize: floatSize
    };
  };

  const startFloatResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront();
    dragState.current = {
      type: 'float-resize',
      startX: e.clientX,
      startY: e.clientY,
      startSize: dockedSize,
      startPos: floatPos,
      startFloatSize: { ...floatSize }
    };
  };

  return {
    isFloating, setIsFloating, dockedSize, floatPos, floatSize, floatZ,
    bringToFront, enterFloat, startDockResize, startFloatMove, startFloatResize
  };
}

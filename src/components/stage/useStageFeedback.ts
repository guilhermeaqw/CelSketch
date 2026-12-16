import { useRef, useState, useCallback } from 'react';

export function useStageFeedback() {
  const brushRingRef = useRef<HTMLDivElement>(null);
  const lastCursorLocalRef = useRef<{ x: number; y: number } | null>(null);
  const cursorInsideCanvasRef = useRef<boolean>(false);
  const [brushSizeHud, setBrushSizeHud] = useState<{
    label: string;
    px: number;
    diameter: number;
    x: number;
    y: number;
  } | null>(null);
  const brushSizeHudTimerRef = useRef<number | null>(null);
  const prevToolSizesRef = useRef<{ brush: number; eraser: number; liquify: number } | null>(null);
  const eyedropperSwatchRef = useRef<HTMLDivElement>(null);
  const penHudSpanRef = useRef<HTMLSpanElement>(null);
  const penHudTimerRef = useRef<number>(0);

  const [eyedropperPreviewHex, setEyedropperPreviewHex] = useState<string | null>(null);

  const [fillToast, setFillToast] = useState<{ text: string; ok: boolean; bbox?: string } | null>(null);
  const fillToastTimerRef = useRef<number | null>(null);
  const showFillToast = useCallback((text: string, ok: boolean, bbox?: string) => {
    setFillToast({ text, ok, bbox });
    if (fillToastTimerRef.current !== null) window.clearTimeout(fillToastTimerRef.current);
    fillToastTimerRef.current = window.setTimeout(
      () => {
        setFillToast(null);
        fillToastTimerRef.current = null;
      },
      ok ? 2200 : 3400
    );
  }, []);

  const [pickedLayerToast, setPickedLayerToast] = useState<{ name: string; x: number; y: number } | null>(null);
  const pickedToastTimerRef = useRef<number | null>(null);
  const [penStatus, setPenStatus] = useState<{ type: string; pressure: number }>({
    type: 'mouse',
    pressure: 1
  });

  return {
    pickedToastTimerRef,
    brushSizeHudTimerRef,
    fillToastTimerRef,
    showFillToast,
    setEyedropperPreviewHex,
    lastCursorLocalRef,
    cursorInsideCanvasRef,
    setPickedLayerToast,
    setPenStatus,
    brushRingRef,
    eyedropperSwatchRef,
    penHudTimerRef,
    penHudSpanRef,
    prevToolSizesRef,
    setBrushSizeHud,
    eyedropperPreviewHex,
    brushSizeHud,
    fillToast,
    pickedLayerToast,
    penStatus
  };
}

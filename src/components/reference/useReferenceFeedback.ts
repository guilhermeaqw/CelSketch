import { useState, useCallback, useEffect, useRef } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function useReferenceFeedback(standalone: boolean) {
  const setActiveColor = useHarmonyStore((s) => s.setActiveColor);
  const pushRecentColor = useHarmonyStore((s) => s.pushRecentColor);
  const [pickedHex, setPickedHex] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const pickedTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 1600);
  }, []);

  const emitPickedColor = useCallback(
    (hex: string) => {
      if (standalone) {
        window.harmonyAPI?.refPickColor?.(hex);
      } else {
        setActiveColor(hex);
        pushRecentColor(hex);
      }
      setPickedHex(hex);
      if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
      pickedTimerRef.current = window.setTimeout(() => setPickedHex(null), 1300);
    },
    [standalone, setActiveColor, pushRecentColor]
  );

  useEffect(() => {
    return () => {
      if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [standalone]);

  return { pickedHex, statusToast, showToast, emitPickedColor };
}

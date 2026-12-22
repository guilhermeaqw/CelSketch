import { type PointerOwner } from './pointerOwner';
import { type LiquifySession } from '../../utils/liquifyUtils';
import { useCallback, useRef, useLayoutEffect, useState } from 'react';
import { type Point, type Stroke } from '../../types/harmony';

export function useStrokeSession() {
  const [isDrawing, setDrawingState] = useState(false);
  const drawingRef = useRef(false);
  const [isPanning, setIsPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [rHeld, setRHeld] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [rotateOrigin, setRotateOrigin] = useState<{ angle: number; baseRot: number }>({ angle: 0, baseRot: 0 });

  const [panStart, setPanStart] = useState<Point>({ x: 0, y: 0 });
  // Zero-re-render refs for live pen strokes (coalesced to 1 requestAnimationFrame per display refresh!)
  const timedStart = useRef<number | null>(null);
  const [curve,setCurve] = useState<Stroke|null>(null);
  const draftStrokeRef = useRef<Stroke | null>(null);
  const stabilizerCursorRef = useRef<Point | null>(null);
  const stabilizerTipRef = useRef<Point | null>(null);

  const shiftLineAxisRef = useRef<'h' | 'v' | null>(null);
  const shiftLineOriginRef = useRef<Point | null>(null);

  // Pointer events can span an entire stroke before React renders again.
  const setIsDrawing = useCallback((drawing: boolean) => {
    drawingRef.current = drawing;
    (window as Window & { __celsketchDrawing?: boolean }).__celsketchDrawing = drawing;
    if (!drawing) {
      timedStart.current = null;
      stabilizerCursorRef.current = null;
      stabilizerTipRef.current = null;
      shiftLineAxisRef.current = null;
      shiftLineOriginRef.current = null;
    }
    setDrawingState(drawing);
  }, []);

  useLayoutEffect(() => {
    const host = window as Window & { __celsketchDrawing?: boolean };
    host.__celsketchDrawing = drawingRef.current;
    return () => {
      host.__celsketchDrawing = false;
    };
  }, []);
  const [textDraft, setTextDraft] = useState<{
    canvasX: number;
    canvasY: number;
    screenX: number;
    screenY: number;
    value: string;
  } | null>(null);
  const liquifySessionRef = useRef<LiquifySession | null>(null);
  const liquifyLastPtRef = useRef<Point | null>(null);
  const enclosePointsRef = useRef<Point[]>([]);
  const encloseActiveRef = useRef<boolean>(false);

  const [dHeld, setDHeld] = useState(false);

  const [vanishingPoints, setVanishingPoints] = useState<Point[]>([
    { x: 960, y: 540 },
    { x: 180, y: 540 },
    { x: 960, y: 100 }
  ]);
  const [draggingVpIndex, setDraggingVpIndex] = useState<number | null>(null);

  const cameraDragRef = useRef<{
    layerId: string;
    mode: 'move' | 'zoom' | 'rotate';
    startPt: Point;
    origX: number;
    origY: number;
    origZoom: number;
    origRot: number;
    startDist: number;
    startAngle: number;
    undoPushed: boolean;
  } | null>(null);

  const activePointer = useRef<PointerOwner | null>(null);

  return {
    liquifySessionRef,
    isDrawing,
    drawingRef,
    curve, setCurve, draftStrokeRef,
    stabilizerCursorRef,
    setIsDrawing,
    setTextDraft,
    liquifyLastPtRef,
    enclosePointsRef,
    encloseActiveRef,
    textDraft,
    setSpaceHeld,
    setRHeld,
    setDHeld,
    setAltHeld,
    setIsPanning,
    setIsRotating,
    spaceHeld,
    rHeld,
    altHeld,
    isPanning,
    shiftLineAxisRef,
    vanishingPoints,
    activePointer,
    setPanStart,
    dHeld,
    setRotateOrigin,
    setDraggingVpIndex,
    cameraDragRef,
    shiftLineOriginRef,
    timedStart,
    stabilizerTipRef,
    isRotating,
    draggingVpIndex,
    rotateOrigin,
    panStart,
    setVanishingPoints
  };
}

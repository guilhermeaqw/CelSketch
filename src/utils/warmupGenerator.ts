import { exercises, sheetId } from '../store/warmupSheets';
import { W } from './warmupSize';
import { type DrawingLayer, type Stroke } from '../types/harmony';
import { drawHeader, drawPanelFrame, drawStraightLinesBlock, drawConnectDotsBlock, drawEllipsesBlock, drawCurvesBlock } from './warmupExercises';


const H = 1080;

function makeCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  return [c, ctx];
}

function toImageStroke(id: string, dataUrl: string): Stroke {
  return {
    id,
    tool: 'image',
    artLayer: 'UL',
    swatchId: 'sw-sketch-blue',
    color: '#3b82f6',
    size: 1,
    opacity: 1,
    smoothing: 0,
    points: [{ x: 0, y: 0 }],
    imageDataUrl: dataUrl,
    imageX: 0,
    imageY: 0,
    imageW: W,
    imageH: H
  };
}

export function buildWarmupLayers(): DrawingLayer[] {
  // Frame 1: Complete 4-in-1 Warm-up Sheet
  const [c1, ctx1] = makeCanvas();
  drawHeader(
    ctx1,
    'Folha de Aquecimento — Completa (Frame 1/5)',
    'Use as setas ← e → para voltar ou avançar entre os exercícios de linhas, pontos, elipses e curvas.'
  );
  const gap = 24;
  const colW = (W - 56 * 2 - gap) / 2;
  const rowH = (H - 116 - 40 - gap) / 2;
  drawPanelFrame(ctx1, 56, 116, colW, rowH, '1. Linhas Retas (Horizontais e Verticais)');
  drawStraightLinesBlock(ctx1, 56, 116, colW, rowH);

  drawPanelFrame(ctx1, 56 + colW + gap, 116, colW, rowH, '2. Pontos para Conectar (Ghosting)');
  drawConnectDotsBlock(ctx1, 56 + colW + gap, 116, colW, rowH, [
    [0.05, 0.1, 0.92, 0.15],
    [0.08, 0.35, 0.85, 0.85],
    [0.12, 0.88, 0.9, 0.32],
    [0.45, 0.08, 0.55, 0.92],
    [0.05, 0.62, 0.95, 0.6],
    [0.25, 0.15, 0.72, 0.9]
  ]);

  drawPanelFrame(ctx1, 56, 116 + rowH + gap, colW, rowH, '3. Elipses (Passe por cima 2–3× sem tirar a caneta)');
  drawEllipsesBlock(ctx1, 56, 116 + rowH + gap, colW, rowH, 3, 5);

  drawPanelFrame(ctx1, 56 + colW + gap, 116 + rowH + gap, colW, rowH, '4. Curvas em S e Fluidez');
  drawCurvesBlock(ctx1, 56 + colW + gap, 116 + rowH + gap, colW, rowH, 5);

  // Frame 2: Full-page Straight Lines H & V
  const [c2, ctx2] = makeCanvas();
  drawHeader(
    ctx2,
    'Aquecimento 2/5 — Linhas Retas Horizontais e Verticais',
    'Traços firmes de uma ponta à outra usando o ombro e cotovelo (dica: evite desenhar devagar demais)'
  );
  drawStraightLinesBlock(ctx2, 56, 108, W - 112, H - 148);

  // Frame 3: Full-page Connect the Dots
  const [c3, ctx3] = makeCanvas();
  drawHeader(
    ctx3,
    'Aquecimento 3/5 — Pontos para Conectar (Precisão de Traço)',
    'Ligue cada par de pontos numerados em um único movimento rápido e confiante'
  );
  drawConnectDotsBlock(ctx3, 56, 108, W - 112, H - 148, [
    [0.04, 0.08, 0.45, 0.12],
    [0.52, 0.1, 0.96, 0.08],
    [0.05, 0.25, 0.94, 0.28],
    [0.08, 0.42, 0.48, 0.88],
    [0.54, 0.86, 0.92, 0.4],
    [0.12, 0.92, 0.88, 0.45],
    [0.06, 0.65, 0.42, 0.55],
    [0.58, 0.62, 0.95, 0.72],
    [0.32, 0.18, 0.34, 0.92],
    [0.68, 0.16, 0.66, 0.92]
  ]);

  // Frame 4: Full-page Ellipses Table
  const [c4, ctx4] = makeCanvas();
  drawHeader(
    ctx4,
    'Aquecimento 4/5 — Tabela de Elipses e Círculos',
    'Faça o movimento no ar antes de encostar e desenhe 2 a 3 voltas contínuas sobre cada elipse'
  );
  drawEllipsesBlock(ctx4, 56, 108, W - 112, H - 148, 4, 6);

  // Frame 5: Full-page S-Curves & Animation Arcs
  const [c5, ctx5] = makeCanvas();
  drawHeader(
    ctx5,
    'Aquecimento 5/5 — Curvas em S e Arcos de Animação',
    'Pratique controle de pressão e fluidez acompanhando as curvas de ponta a ponta'
  );
  drawCurvesBlock(ctx5, 56, 108, W - 112, H - 148, 8);

  return [
    ...exercises.map((name,index):DrawingLayer=>({
      id: sheetId(index+1),
      name: (index+1)+' · '+name,
      type: 'drawing',
      visible: true,
      locked: false,
      solo: false,
      holdFrames: false,
      opacity: 1,
      tagColor: '#4f9cf9',
      frames: { [index+1]: [] },
      nodeX: 160,
      nodeY: 110 + index*140
    })),
    {
      id: 'layer-warmup-guide',
      name: 'Guia_Aquecimento',
      type: 'drawing',
      visible: true,
      locked: true,
      solo: false,
      holdFrames: false,
      opacity: 0.65,
      tagColor: '#38bdf8',
      frames: {
        1: [toImageStroke('warmup-f1', c1.toDataURL('image/png'))],
        2: [toImageStroke('warmup-f2', c2.toDataURL('image/png'))],
        3: [toImageStroke('warmup-f3', c3.toDataURL('image/png'))],
        4: [toImageStroke('warmup-f4', c4.toDataURL('image/png'))],
        5: [toImageStroke('warmup-f5', c5.toDataURL('image/png'))]
      },
      nodeX: 380,
      nodeY: 110
    }
  ];
}

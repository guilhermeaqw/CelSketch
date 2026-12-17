import type { DrawingLayer, Stroke } from '../../src/types/harmony';

function pen(id: string, points: Stroke['points'], color: string): Stroke {
  return {
    id,
    tool: 'brush',
    preset: 'sai_pen',
    artLayer: 'LA',
    swatchId: 'sw-' + color.slice(1),
    color,
    size: 5,
    opacity: 1,
    smoothing: 0,
    points
  };
}

// UI order: the caller selects layers[0]. The seed resets for every scene.
export function fixture(width: number, height: number, count: number): DrawingLayer[] {
  let seed = 0x74ce15;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const radius = Math.min(22, width / 4, height / 4);
  return Array.from({ length: count }, (_, index): DrawingLayer => {
    const cx = radius + random() * (width - 2 * radius);
    const cy = radius + random() * (height - 2 * radius);
    const angle = random() * 2 * Math.PI;
    const dx = radius * Math.cos(angle);
    const dy = radius * Math.sin(angle);
    const points = Array.from({ length: 10 }, (_, i) => {
      const t = i / 9;
      const bend = 0.2 * Math.sin(Math.PI * t);
      return {
        x: cx + dx * (2 * t - 1) - dy * bend,
        y: cy + dy * (2 * t - 1) + dx * bend,
        pressure: 0.2 + 0.8 * random(),
        elapsedMs: i * 8
      };
    });
    const color = ['#184575', '#278467', '#744497'][index % 3];
    return {
      id: 'layer-' + index,
      name: 'Layer ' + index,
      type: 'drawing',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      tagColor: color,
      nodeX: 0,
      nodeY: index * 80,
      frames: { 1: [pen('base-' + index, points, color)] }
    };
  });
}

// Alternate central marks with crossings at nearby 256/512 px grid lines.
export function mark(width: number, height: number, index: number): Stroke {
  const grid = index % 2 === 0 ? 512 : 256;
  const anchor = (size: number) => {
    const center = size / 2;
    const seam = Math.round(center / grid) * grid;
    return index % 3 !== 2 && seam > 0 && seam < size ? seam : center;
  };
  const cx = anchor(width);
  const cy = anchor(height);
  const dx = Math.min(54, cx / 2, (width - cx) / 2);
  const dy = Math.min(42, cy / 2, (height - cy) / 2);
  const points = Array.from({ length: 20 }, (_, i) => {
    const t = i / 19;
    return {
      x: cx + dx * (2 * t - 1 + 0.4 * Math.sin(index)),
      y: cy + dy * (2 * t - 1 + 0.4 * Math.cos(index) + 0.2 * Math.sin(t * Math.PI * 2)),
      pressure: 0.2 + 0.8 * t,
      elapsedMs: i * 8
    };
  });
  return pen('mark-' + index, points, '#da4329');
}

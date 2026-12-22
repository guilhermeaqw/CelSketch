export type Watermark = {
  text: string;
  logo?: ImageBitmap;
  color: string;
  size: number;
  spacing: number;
  opacity: number;
  angle: number;
};

// Work in proportions of the long edge so the preview and PNG share a layout.
// The central stamp is always present, including on very narrow images.
export function stampCopyright(canvas: HTMLCanvasElement, mark: Watermark) {
  const ctx = canvas.getContext('2d');
  const {width, height} = canvas;
  const {logo} = mark;
  const name = mark.text.trim();
  if (!ctx || !width || !height || (!logo && !name)) throw Error('Escolha uma logo ou escreva seu nome.');
  ctx.save();
  try {
    ctx.resetTransform();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = mark.opacity / 100;
    ctx.fillStyle = mark.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 100px sans-serif';
    const text = name.startsWith('©') ? name : '© ' + name;
    const w = logo?.width ?? ctx.measureText(text).width;
    const h = logo?.height ?? 115;
    const side = Math.max(width, height);
    const scale = side * mark.size / (100 * Math.max(w,h));
    const gap = side * mark.spacing / 100;
    const dx = w * scale + gap, dy = h * scale + gap;
    if (!(dx > 0 && dy > 0 && scale > 0)) throw Error('Tamanho inválido.');
    const radius = Math.hypot(width, height) / 2;
    const columns = Math.ceil(radius / dx) + 1, rows = Math.ceil(radius / dy) + 1;
    ctx.translate(width / 2, height / 2);
    ctx.rotate(mark.angle * Math.PI / 180);
    ctx.scale(scale, scale);
    for (let row = -rows; row <= rows; row++) {
      const y = row * dy / scale;
      for (let col = -columns; col <= columns; col++) {
        const x = (col + (row & 1) / 2) * dx / scale;
        if (logo) ctx.drawImage(logo, x - w/2, y - h/2);
        else ctx.fillText(text, x, y);
      }
    }
  } finally { ctx.restore(); }
}

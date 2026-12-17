/**
 * Copies the full projection into an already sized Navigator canvas.
 * Pass null for a transparent background or a CSS color for the paper.
 * An empty source leaves only the background. Neither canvas is resized.
 *
 * The target must have no active clipping region for a full repaint.
 * Its drawing state is restored even if the copy fails. Passing the source
 * as the target is a no-op so the shared projection stays intact.
 */
export function presentProjection(
  source: HTMLCanvasElement,
  target: HTMLCanvasElement,
  paper: string | null,
): void {
  const { width, height } = target
  if (source === target || !width || !height) return

  const ctx = target.getContext('2d')
  if (!ctx) return

  ctx.save()
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.filter = 'none'
    ctx.shadowColor = 'transparent'
    // Opaque hex paper replaces every pixel. Other CSS colors may blend.
    if (paper === null || !/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(paper)) {
      ctx.clearRect(0, 0, width, height)
    }

    if (paper !== null) {
      ctx.fillStyle = paper
      ctx.fillRect(0, 0, width, height)
    }

    if (source.width && source.height) {
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(source, 0, 0, width, height)
    }
  } finally {
    ctx.restore()
  }
}

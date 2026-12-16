export function sanitizeExportName(name: string): string {
  const cleaned = (name || 'CelSketch').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'CelSketch';
}

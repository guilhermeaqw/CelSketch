export async function exportInfiniteView(projectName: string) {
  try {
    if (!window.harmonyAPI?.exportPng) throw new Error('Exportação de PNG indisponível.');

    // Capture inside the callback, before the stage restores its guides.
    let png = '';
    const capture = (canvas: HTMLCanvasElement) => {
      if (png || !canvas.width || !canvas.height) return;
      try {
        png = canvas.toDataURL('image/png');
      } catch {
        // Event listener exceptions do not propagate through dispatchEvent.
        png = '';
      }
    };
    window.dispatchEvent(new CustomEvent('celsketch:export-view', { detail: capture }));
    if (!png.startsWith('data:image/png;base64,')) {
      throw new Error('Não foi possível capturar a área visível.');
    }
    const name = (projectName.trim() || 'CelSketch').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const result = await window.harmonyAPI.exportPng(png, name + '_vista.png');
    if (result.error) throw new Error(result.error);
  } catch (error) {
    window.alert('Falha ao exportar a área visível em PNG. ' +
      (error instanceof Error ? error.message : String(error)));
  }
}

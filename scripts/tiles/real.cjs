'use strict';

const { readFile } = require('node:fs/promises');
const { unpackProjectPayload } = require('../../src/utils/projectCodec.ts');

// Mirror createDefaultLayers without initializing the editor preference store.
function emptyBackground() {
  return {
    id: 'layer-1',
    name: 'Background',
    type: 'drawing',
    background: true,
    visible: true,
    locked: false,
    solo: false,
    opacity: 1,
    tagColor: '#4f9cf9',
    frames: { 1: [] },
    nodeX: 160,
    nodeY: 110
  };
}

/**
 * Load a benchmark scene in editor order. The editor codec handles JSZip,
 * legacy JSON and embedded assets. Browser image decoding stays with the renderer.
 * @param {string} path
 * @returns {Promise<{width:number, height:number, layers:import('../../src/types/harmony').DrawingLayer[], frame:number}>}
 */
async function loadReal(path) {
  const data = await unpackProjectPayload({ bytes: await readFile(path) });
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      (data.layers != null && !Array.isArray(data.layers))) {
    throw new Error('Invalid CelSketch scene: ' + path);
  }

  // Match projectSlice.loadProjectData when opening a new tab.
  const total = Math.max(1, Math.min(1000, data.totalFrames || 60));
  return {
    width: data.width || 1920,
    height: data.height || 1080,
    layers: data.layers?.length ? data.layers : [emptyBackground()],
    frame: Math.max(1, Math.min(total, data.playStart ?? 1))
  };
}

module.exports = { loadReal };

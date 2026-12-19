// Synthetic PSD export benchmark: 1920x1080, 10 layers (one full-bleed,
// nine sparse like line/color work), Fundo and composite included. Measures
// the document assembly + serialization path of psdDocument.ts; rasterizing
// the layers themselves is the regular frame renderer, same as PNG export.
const { readPsd, initializeCanvas } = require('ag-psd');
const {
  assemblePsdChildren, cropToAlpha, solidPixels, writePsdBytes
} = require('../src/utils/psdDocument.ts');

initializeCanvas((width, height) => ({
  width, height,
  getContext: () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })
  })
}));

const W = 1920, H = 1080, LAYERS = 10;

function syntheticLayer(index) {
  const data = new Uint8ClampedArray(W * H * 4);
  if (index === 0) {
    // Full-bleed painted background layer.
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 240; data[i + 1] = 235; data[i + 2] = 220; data[i + 3] = 255;
    }
  } else {
    // Sparse strokes: a few hundred short horizontal runs.
    for (let s = 0; s < 400; s++) {
      const y = (s * 97 + index * 131) % H;
      const x = (s * 389 + index * 57) % (W - 220);
      for (let col = x; col < x + 200; col++) {
        const o = (y * W + col) * 4;
        data[o] = index * 25; data[o + 1] = 80; data[o + 2] = 160; data[o + 3] = 255;
      }
    }
  }
  return { data, width: W, height: H };
}

async function main() {
  const layers = [];
  const rendered = new Map();
  const synthetic = Array.from({ length: LAYERS }, (_, i) => syntheticLayer(i));
  const t0 = performance.now();
  for (let i = LAYERS - 1; i >= 0; i--) {
    const id = `layer-${i}`;
    layers.push({
      id, name: `Camada ${i + 1}`, type: 'drawing', visible: true, locked: false,
      solo: false, opacity: 1, blendMode: i === 9 ? 'multiply' : 'source-over',
      tagColor: '#000', frames: {}, nodeX: 0, nodeY: 0
    });
    rendered.set(id, cropToAlpha(synthetic[i]));
  }
  const tCrop = performance.now();

  const { children, layerCount } = assemblePsdChildren(
    layers, 1, rendered, { name: 'Fundo', imageData: solidPixels(W, H, '#ffffff') }
  );
  const bytes = await writePsdBytes({
    width: W, height: H, children, dpi: 300,
    composite: solidPixels(W, H, '#ffffff')
  });
  const tWrite = performance.now();

  const back = readPsd(bytes, { useImageData: true });
  const tRead = performance.now();

  console.log(`documento: ${W}x${H}, ${layerCount} camadas + Fundo + composite`);
  console.log(`recorte alpha (10 camadas): ${(tCrop - t0).toFixed(0)} ms`);
  console.log(`montagem + escrita PSD: ${(tWrite - tCrop).toFixed(0)} ms`);
  console.log(`total export (sem rasterizar): ${(tWrite - t0).toFixed(0)} ms`);
  console.log(`arquivo: ${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB`);
  console.log(`releitura readPsd: ${(tRead - tWrite).toFixed(0)} ms, ` +
    `${back.width}x${back.height}, ${back.children.length} filhos, ` +
    `topo="${back.children[back.children.length - 1].name}"`);
}

main().catch(err => { console.error(err); process.exitCode = 1; });

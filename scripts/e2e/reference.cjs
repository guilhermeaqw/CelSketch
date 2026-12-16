module.exports = async function testReference(createTestWin, distHtml, report) {
  // 3. Standalone Multi-Monitor Reference Window (?mode=reference)
  const refWin = createTestWin(600, 640);
  refWin.webContents.on('console-message', (_ev, level, msg) => {
    if (level >= 3) report.errors.push(`REF: ${msg}`);
  });
  await refWin.loadFile(distHtml, { query: { mode: 'reference' } });
  await new Promise((r) => setTimeout(r, 700));

  report.reference = await refWin.webContents.executeJavaScript(`
    (async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const hasImageDecoder = typeof window.ImageDecoder === 'function';
      const gifBytes = new Uint8Array([
        0x47,0x49,0x46,0x38,0x39,0x61,
        0x02,0x00,0x02,0x00, 0x80,0x00,0x00,
        0xff,0x00,0x00, 0x00,0x00,0xff,
        0x21,0xff,0x0b, 0x4e,0x45,0x54,0x53,0x43,0x41,0x50,0x45,0x32,0x2e,0x30, 0x03,0x01,0x00,0x00,0x00,
        0x21,0xf9,0x04, 0x04,0x0a,0x00,0x00,0x00,
        0x2c, 0x00,0x00,0x00,0x00, 0x02,0x00,0x02,0x00, 0x00,
        0x02, 0x02, 0x44, 0x01, 0x00,
        0x21,0xf9,0x04, 0x04,0x0a,0x00,0x00,0x00,
        0x2c, 0x00,0x00,0x00,0x00, 0x02,0x00,0x02,0x00, 0x00,
        0x02, 0x02, 0x4c, 0x01, 0x00,
        0x3b
      ]);
      let decodedGifFrames = 0;
      if (hasImageDecoder) {
        const dec = new window.ImageDecoder({ data: gifBytes, type: 'image/gif' });
        await dec.tracks.ready;
        decodedGifFrames = dec.tracks.selectedTrack.frameCount;
        dec.close();
      }

      const addTextBtn = document.querySelector('button[title="Adicionar Nota de Texto"]');
      addTextBtn && addTextBtn.click();
      await sleep(100);
      const ta1 = document.querySelector('textarea');
      if (ta1) ta1.blur();
      await sleep(80);
      addTextBtn && addTextBtn.click();
      await sleep(100);
      const ta2 = document.querySelector('textarea');
      if (ta2) ta2.blur();
      await sleep(80);

      const host = document.querySelector('[data-ref-window]');
      host && host.focus();
      await sleep(60);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
      await sleep(100);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true }));
      await sleep(150);
      const groupCreated = document.body.innerText.includes('Grupo 1 (2)');

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
      await sleep(100);
      window.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
      await sleep(150);
      const groupDuplicated = document.body.innerText.includes('Grupo 1 (cópia) (2)');

      // v1.7.0: ReferenceWindow F1 Flip + Rotation handle + ] / Shift+R shortcuts!
      const hasRotateHandle = Boolean(document.querySelector('[data-ref-rotate-handle="true"]'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true }));
      await sleep(100);
      const flippedWithF1 = Boolean(document.querySelector('[data-ref-item][data-flipx="true"]'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
      await sleep(100);
      const rotated15 = Boolean(document.querySelector('[data-ref-item][data-rotation="15"]'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'R', shiftKey: true, bubbles: true }));
      await sleep(100);
      const resetRot0 = !document.querySelector('[data-ref-item][data-rotation="15"]');

      return {
        rendered: Boolean(host),
        hasImageDecoder,
        decodedGifFrames,
        groupCreated,
        groupDuplicated,
        hasRotateHandle,
        flippedWithF1,
        rotated15,
        resetRot0
      };
    })()
  `);
  refWin.destroy();
};

module.exports = async function checkDrawing(sleep) {
  // v1.6.0: Grouped Shapes & Fill tool flyouts + Polygon/Star/Arrow!
  const shapesGroupBtn = document.querySelector('[data-tool-group="shapes"] button');
  const fillGroupBtn = document.querySelector('[data-tool-group="fill"] button');
  const hasGroupedTools = Boolean(shapesGroupBtn && fillGroupBtn);
  let shapesFlyoutHasNewTools = false;
  if (shapesGroupBtn) {
    shapesGroupBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await sleep(120);
    const flyout = document.querySelector('[data-tools-flyout="shapes"]');
    if (flyout) {
      const txt = flyout.innerText;
      shapesFlyoutHasNewTools =
        /Linha/i.test(txt) &&
        /Retângulo/i.test(txt) &&
        /Elipse/i.test(txt) &&
        /Polígono/i.test(txt) &&
        /Estrela/i.test(txt) &&
        /Seta/i.test(txt);
      const starBtn = Array.from(flyout.querySelectorAll('button')).find(b => /Estrela/i.test(b.textContent || ''));
      starBtn && starBtn.click();
      await sleep(80);
    }
  }

  // v1.6.0: Insert Layer ABOVE Selected Layer (not always top!)
  // Start by adding one layer at top, then select the bottom layer and press Ctrl+R -> new layer must appear right above bottom (index > 0)!
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
  await sleep(120);
  const rowsBeforeInsert = Array.from(document.querySelectorAll('[data-layer-row]'));
  const bottomRow = rowsBeforeInsert[rowsBeforeInsert.length - 1];
  const bottomLayerId = bottomRow ? bottomRow.getAttribute('data-layer-row') : null;
  if (bottomRow) {
    bottomRow.click();
    await sleep(80);
  }
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
  await sleep(140);
  const rowsAfterInsert = Array.from(document.querySelectorAll('[data-layer-row]'));
  const bottomIdxAfter = rowsAfterInsert.findIndex(r => r.getAttribute('data-layer-row') === bottomLayerId);
  const insertedAboveActive =
    rowsAfterInsert.length === rowsBeforeInsert.length + 1 &&
    bottomIdxAfter >= 2; // inserted right above bottom, NOT at index 0!

  // v1.6.0 + v1.8.1: Clipping Mask Ctrl+Alt+G + Unmistakable Visual Feedback (badge, toolbar button, status pill, no HUD toast)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, altKey: true, bubbles: true }));
  await sleep(160);
  const clipMaskToggled = Boolean(document.querySelector('[data-layer-row][data-clipping="true"]'));
  const clipMaskVisualFeedback = Boolean(
    document.querySelector('[data-clipping-badge="true"]') &&
    !document.querySelector('[data-status-clipping="true"]') &&
    !document.querySelector('[data-clipping-toast="true"]') &&
    /Clip ON/i.test(document.querySelector('[data-clipping-toolbar-btn="true"]')?.textContent || '')
  );
  // Toggle back off so merge test stays clean
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, altKey: true, bubbles: true }));
  await sleep(100);

  // v1.6.0: Right-Click Layer Context Menu + Merge Selected Layers (Ctrl+E)
  const rowsForMerge = Array.from(document.querySelectorAll('[data-layer-row]'));
  let contextMenuHasMerge = false;
  let mergedSelectedOk = false;
  if (rowsForMerge.length >= 2) {
    rowsForMerge[0].click();
    await sleep(60);
    rowsForMerge[1].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await sleep(80);
    rowsForMerge[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 500 }));
    await sleep(120);
    const ctxMenu = document.querySelector('[data-layer-context-menu]');
    contextMenuHasMerge = Boolean(ctxMenu && /Mesclar Camadas/i.test(ctxMenu.innerText) && /Ctrl\+Alt\+G/i.test(ctxMenu.innerText));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(80);
    const countBeforeMerge = document.querySelectorAll('[data-layer-row]').length;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true }));
    await sleep(180);
    const countAfterMerge = document.querySelectorAll('[data-layer-row]').length;
    mergedSelectedOk = countAfterMerge === countBeforeMerge - 1;
  }

  // v1.6.0: Real Pixel Liquify (J) smoke test (draw stroke, then warp with Liquify!)
  // The stacked Pincéis panel mounts brush-preview canvases before the
  // stage in the DOM, so a bare 'canvas' selector grabs a preview strip.
  const stageCanvas = document.querySelector('canvas[data-drawing-canvas]');
  let liquifyWorked = false;
  if (stageCanvas) {
    const rect = stageCanvas.getBoundingClientRect();
    // Keep committed ink out of the smart fill fixture at center.
    const cx = rect.left + rect.width * 0.5 - 190;
    const cy = rect.top + rect.height * 0.5;
    // Switch to brush (B) and draw a horizontal line
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    await sleep(60);
    stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx - 60, clientY: cy, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
    stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
    stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx + 60, clientY: cy, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
    stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx + 60, clientY: cy, buttons: 0, pointerId: 1, pointerType: 'mouse' }));
    await sleep(120);
    const beforeUrl = stageCanvas.toDataURL();
    // Switch to Liquify (J) and push the stroke vertically!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    await sleep(60);
    stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, buttons: 1, pointerId: 2, pointerType: 'mouse' }));
    // Keep each displacement within the brush footprint at low viewport scales.
    for (let dy = 2; dy <= 60; dy += 2) {
      stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy - dy, buttons: 1, pointerId: 2, pointerType: 'mouse' }));
    }
    stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx, clientY: cy - 60, buttons: 0, pointerId: 2, pointerType: 'mouse' }));
    for (let attempt = 0; attempt < 10 && !liquifyWorked; attempt++) {
      await sleep(160);
      liquifyWorked = beforeUrl !== stageCanvas.toDataURL();
    }
  }

  // v1.7.2: Comprehensive real-world Smart Fill tests:
  //  (1) Empty Color Layer above Line Art Layer + Enclose & Fill Lasso
  //  (2) Open Sketchy Lineart with ~18px gap (Auto-Gap Rescue!)
  //  (3) 1-Click Full-Frame Silhouette Fill button
  //  (4) Smart Fill Brush (Pincel Mágico) sweeping across enclosed area!
  let fillFlyoutHasEnclose = false;
  let encloseFillOnEmptyLayerWorked = false;
  let encloseFillOpenGapWorked = false;
  let oneClickSilhouetteWorked = false;
  let smartFillBrushWorked = false;
  let deleteAndRefillWorked = false;
  let specificLayerRefWorked = false;
  if (fillGroupBtn) {
    fillGroupBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await sleep(120);
    const fillFlyout = document.querySelector('[data-tools-flyout="fill"]');
    if (fillFlyout) {
      fillFlyoutHasEnclose = /Preenchimento Inteligente/i.test(fillFlyout.innerText);
      const encBtn = Array.from(fillFlyout.querySelectorAll('button')).find(b => /Preenchimento Inteligente/i.test(b.textContent || ''));
      encBtn && encBtn.click();
      await sleep(80);
    }
  }
  if (stageCanvas) {
    const rect = stageCanvas.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dragPath = async (pts, pid) => {
      stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: pts[0][0], clientY: pts[0][1], buttons: 1, pointerId: pid, pointerType: 'mouse' }));
      await sleep(45);
      for (let i = 1; i < pts.length; i++) {
        stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: pts[i][0], clientY: pts[i][1], buttons: 1, pointerId: pid, pointerType: 'mouse' }));
      }
      await sleep(30);
      const last = pts[pts.length - 1];
      stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: last[0], clientY: last[1], buttons: 0, pointerId: pid, pointerType: 'mouse' }));
      await sleep(80);
    };
    const sampleStagePixel = (clientX, clientY) => {
      const r = stageCanvas.getBoundingClientRect();
      const dpr = stageCanvas.width / Math.max(1, r.width);
      const px = Math.max(0, Math.min(stageCanvas.width - 1, Math.round((clientX - r.left) * dpr)));
      const py = Math.max(0, Math.min(stageCanvas.height - 1, Math.round((clientY - r.top) * dpr)));
      const ctx = stageCanvas.getContext('2d');
      return Array.from(ctx.getImageData(px, py, 1, 1).data);
    };

    // Draw closed Rectangle Line Art on Layer A, then create EMPTY Color Layer B above it!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
    await sleep(90);
    const sBtn = document.querySelector('[data-tool-group="shapes"] button');
    if (sBtn) {
      sBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await sleep(80);
      const sf = document.querySelector('[data-tools-flyout="shapes"]');
      const rectTool = sf && Array.from(sf.querySelectorAll('button')).find(b => /Retângulo/i.test(b.textContent || ''));
      rectTool && rectTool.click();
      await sleep(60);
    }
    await dragPath([[cx - 42, cy - 42], [cx + 42, cy + 42]], 3);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
    await sleep(90);

    // Open Tool Properties tab so we can switch between the 3 clean modes!
    const propTab = Array.from(document.querySelectorAll('.panel-tab')).find(b => /Ferramenta/i.test(b.textContent || ''));
    propTab && propTab.click();
    await sleep(100);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', shiftKey: true, bubbles: true }));
    await sleep(80);

    // Test 1: OUTSIDE-CLICK SILHOUETTE (Clicar Fora — default!) on EMPTY Layer B!
    const silBtn = document.querySelector('[data-enclose-mode="silhouette"]');
    silBtn && silBtn.click();
    await sleep(80);
    const centerBeforeOneClick = sampleStagePixel(cx, cy);
    // Click OUTSIDE the drawing in empty white background at (cx - 120, cy - 120)!
    stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 1, pointerId: 4, pointerType: 'mouse' }));
    stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 0, pointerId: 4, pointerType: 'mouse' }));
    await sleep(320);
    const oneClickToast = document.querySelector('[data-fill-toast]')?.textContent || 'none';
    const oneClickBbox = document.querySelector('[data-fill-toast]')?.getAttribute('data-fill-bbox') || '';
    const centerAfterOneClick = sampleStagePixel(cx, cy);
    const outsideAfterOneClick = sampleStagePixel(cx - 120, cy - 120);
    oneClickSilhouetteWorked =
      centerBeforeOneClick[0] > 200 && centerAfterOneClick[0] < 80 && outsideAfterOneClick[0] > 200;
    encloseFillOnEmptyLayerWorked = oneClickSilhouetteWorked;

    // Test 1B (v1.7.4 regression): DELETE the filled Color Layer B, pick specific Line Art layer in "Usar linhas de:", create a fresh Layer C, and re-fill!
    const delLayerBtn = document.querySelector('button[title*="Apagar Layer"]');
    delLayerBtn && delLayerBtn.click();
    await sleep(160);
    const centerAfterDelete = sampleStagePixel(cx, cy);
    // Re-fill directly after deleting the layer (and also test specific-layer dropdown!)
    const lineSourceSelect = document.querySelector('[data-fill-line-source="true"]');
    if (lineSourceSelect) {
      const layerOpts = Array.from(lineSourceSelect.options).filter(o => o.value !== 'all' && o.value !== 'active');
      specificLayerRefWorked = layerOpts.length >= 2;
    }
    // Create new Layer C and re-fill via Outside-Click!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
    await sleep(100);
    stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 1, pointerId: 14, pointerType: 'mouse' }));
    stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 0, pointerId: 14, pointerType: 'mouse' }));
    await sleep(320);
    const centerAfterRefill = sampleStagePixel(cx, cy);
    const outsideAfterRefill = sampleStagePixel(cx - 120, cy - 120);
    deleteAndRefillWorked =
      centerAfterDelete[0] > 200 && centerAfterRefill[0] < 80 && outsideAfterRefill[0] > 200;

    // Undo, Test 2: Switch to Circular (Lasso) and fill an open hand-drawn shape with ~18px gap!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    await sleep(90);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
    await sleep(60);
    const ox = Math.min(cx + 135, rect.right - 80);
    const oy = cy;
    await dragPath([[ox - 32, oy - 32], [ox + 32, oy - 32]], 5);
    await dragPath([[ox - 32, oy - 32], [ox - 32, oy + 32]], 6);
    await dragPath([[ox - 32, oy + 32], [ox + 32, oy + 32]], 7);
    await dragPath([[ox + 32, oy - 32], [ox + 32, oy - 9]], 8);
    await dragPath([[ox + 32, oy + 9], [ox + 32, oy + 32]], 9);
    await sleep(100);
    const gapCenterBefore = sampleStagePixel(ox, oy);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', shiftKey: true, bubbles: true }));
    await sleep(60);
    const lassoModeBtn = document.querySelector('[data-enclose-mode="lasso"]');
    lassoModeBtn && lassoModeBtn.click();
    await sleep(80);
    await dragPath([
      [ox - 55, oy - 55],
      [ox + 55, oy - 55],
      [ox + 55, oy + 55],
      [ox - 55, oy + 55]
    ], 10);
    let gapCenterAfter = sampleStagePixel(ox, oy);
    for (let attempt = 0; attempt < 12 && gapCenterAfter[0] >= 80; attempt++) {
      await sleep(160);
      gapCenterAfter = sampleStagePixel(ox, oy);
    }
    const gapOutsideAfter = sampleStagePixel(ox + 70, oy);
    encloseFillOpenGapWorked =
      gapCenterBefore[0] > 200 && gapCenterAfter[0] < 80 && gapOutsideAfter[0] > 200;

    // Undo, Test 3: Switch to Pincel (Smart Fill Brush) and sweep across the rectangle from outside to outside!
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    await sleep(120);
    const brushModeBtn = document.querySelector('[data-enclose-mode="brush"]');
    const brushModeBtnFound = Boolean(brushModeBtn);
    brushModeBtn && brushModeBtn.click();
    await sleep(90);
    const centerBeforeBrush = sampleStagePixel(cx, cy);
    await dragPath([[cx - 90, cy], [cx, cy], [cx + 90, cy]], 11);
    await sleep(320);
    const smartBrushToast = document.querySelector('[data-fill-toast]')?.textContent || 'none';
    const centerAfterBrush = sampleStagePixel(cx, cy);
    const outsideAfterBrush = sampleStagePixel(cx - 120, cy - 120);
    smartFillBrushWorked =
      centerBeforeBrush[0] > 200 && centerAfterBrush[0] < 80 && outsideAfterBrush[0] > 200;
    window.__smartFillDebug = {
      oneClickToast,
      oneClickBbox,
      brushModeBtnFound,
      smartBrushToast,
      gapCenterAfter: gapCenterAfter[0],
      centerAfterOneClick: centerAfterOneClick[0],
      centerAfterBrush: centerAfterBrush[0]
    };
  }
  return {
    hasGroupedTools,
    shapesFlyoutHasNewTools,
    insertedAboveActive,
    clipMaskToggled,
    clipMaskVisualFeedback,
    contextMenuHasMerge,
    mergedSelectedOk,
    liquifyWorked,
    fillFlyoutHasEnclose,
    encloseFillOnEmptyLayerWorked,
    encloseFillOpenGapWorked,
    oneClickSilhouetteWorked,
    smartFillBrushWorked,
    deleteAndRefillWorked,
    specificLayerRefWorked
  };
};

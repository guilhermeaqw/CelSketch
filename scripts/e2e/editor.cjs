const checkPanels = require('./panels.cjs');
const checkDrawing = require('./drawing.cjs');
const checkTimelineAndNotes = require('./timeline-notes.cjs');
const checkExportAndIllustration = require('./export-illustration.cjs');

// Serialize the scenarios into one renderer call so DOM references stay in Chromium.
module.exports = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  // v1.8.3: Verify Welcome Screen has zero duplicate New/Open buttons and Warmup is in left sidebar
  const sidebar = document.querySelector('[data-welcome-sidebar="true"]');
  const welcomeCleanSidebar = Boolean(
    sidebar && document.querySelector('main h1')?.textContent === 'Biblioteca' &&
    document.querySelectorAll('[data-welcome-new="true"]').length === 1 &&
    document.querySelectorAll('[data-welcome-open="true"]').length === 1 &&
    document.querySelectorAll('[data-welcome-warmup="true"]').length === 1 &&
    sidebar.contains(document.querySelector('[data-welcome-new="true"]')) &&
    sidebar.contains(document.querySelector('[data-welcome-open="true"]')) &&
    sidebar.contains(document.querySelector('[data-welcome-warmup="true"]'))
  );
  const btns = Array.from(document.querySelectorAll('button'));
  const startBtn = btns.find(b => /Novo Projeto|Criar/i.test(b.textContent || ''));
  if (startBtn) {
    startBtn.click();
    await sleep(400);
  }
  const newProjectModalOpened = Boolean(document.querySelector('[data-new-project-modal="true"]'));
  const form = document.querySelector('.project-form');
  if (!form || form.querySelector('[data-new-project-fps], [data-new-project-frames], details[open]')) throw new Error('Expected compact new project form');
  const format = form.querySelector('select');
  format.value = 'reels';
  format.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(40);
  if (form.querySelector('[data-new-project-height]').value !== '1920') throw new Error('Preset dimensions');
  format.value = 'fhd-24';
  format.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(40);
  if (document.querySelectorAll('.menu-btn').length === 0) {
    const b2 = document.querySelector('[data-new-project-create="true"]') || Array.from(document.querySelectorAll('button')).find(b => /Criar Cena|Criar/i.test(b.textContent || ''));
    if (b2) { b2.click(); await sleep(400); }
  }

  // Keep fixed screen-space gestures aligned with the fixture.
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'5',code:'Digit5',bubbles:true,cancelable:true}));
  await sleep(100);
  const workspaceMenu = async (text, category = null) => {
    document.querySelector(category ? '[data-action=view]' : '[data-action=layout]').click();
    await sleep(80);
    if (category) {
      const branch = Array.from(document.querySelectorAll('.dropdown-item')).find(el => el.textContent.includes(category));
      if (!branch) throw Error('Submenu ausente: ' + category);
      branch.click();
      await sleep(80);
    }
    const item = Array.from(document.querySelectorAll('.dropdown-item')).find(el => el.textContent.includes(text));
    if (!item) throw Error('Comando ausente: ' + text);
    item.click();
    await sleep(100);
  };
  if (!document.querySelector('.illustration-shelf') || document.querySelector('.top-toolbar, .timeline-pane')) throw Error('Layout inicial de ilustração');
  for (const label of ['Arquivo','Editar','Exibir','Inserir','Filtros','Opções']) {
    const button = Array.from(document.querySelectorAll('.menu-btn')).find(el=>el.textContent.trim()===label);
    button.click(); await sleep(90);
    const categories = [...button.parentElement.querySelectorAll('.dropdown-item')];
    if (!categories.length || categories.some(el=>el.getAttribute('aria-haspopup')!=='menu')) throw Error('Comando solto em '+label);
    if (label==='Exibir') {
      categories.find(el=>el.textContent.includes('Guias e animação')).click(); await sleep(90);
      const checks = [...button.parentElement.querySelectorAll('[role=menuitemcheckbox]')];
      if(checks.length<6 || checks.some(el=>!el.hasAttribute('aria-checked'))) throw Error('Estado das guias');
      categories.find(el=>el.textContent.includes('Navegação')).click(); await sleep(90);
      if(!button.parentElement.textContent.includes('Menu radial')) throw Error('Menu radial ausente');
    }
    button.click(); await sleep(80);
  }
  const menuLayout = document.querySelector('[data-action=view]');
  menuLayout.click(); await sleep(100);
  Array.from(document.querySelectorAll('.dropdown-item')).find(el=>el.textContent.includes('Painéis')).click();
  await sleep(100);
  for (const id of ['tools','color','recent','properties','brushes','layers','timeline','post','navigator']) {
    if (!document.querySelector('[data-panel-toggle='+id+']')) throw Error('Painel ausente '+id);
  }
  document.querySelector('[data-panel-toggle=layers]').click(); await sleep(100);
  if (document.querySelector('.illustration-shelf')) throw Error('Ocultar Camadas');
  document.querySelector('[data-panel-toggle=layers]').click(); await sleep(100);
  if (!document.querySelector('.illustration-shelf')) throw Error('Exibir Camadas');
  menuLayout.click(); await sleep(100);
  const layerRows = () => [...document.querySelectorAll('.illustration-shelf .layer-entry')];
  const onlyActiveLayer = name => {
    const rows = layerRows();
    const layer = rows[0];
    if (rows.length !== 1 || layer.dataset.active !== 'true' || layer.dataset.selected !== 'true' ||
        !layer.dataset.moveLayer || layer.querySelector('.layer-name')?.textContent !== name) {
      throw Error('Esperada uma única camada ativa e selecionada: ' + name);
    }
    return layer;
  };
  const undoLayerDeletion = async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', {key:'z',ctrlKey:true,bubbles:true}));
    await sleep(180);
  };
  const background = onlyActiveLayer('Background');
  const backgroundId = background.dataset.moveLayer;
  background.querySelector('.layer-trash').click();
  await sleep(150);
  const replacement = onlyActiveLayer('Camada 1');
  if (replacement.dataset.moveLayer === backgroundId) throw Error('A última camada não foi substituída');
  await undoLayerDeletion();
  const lastLayerDeleteUndo = onlyActiveLayer('Background').dataset.moveLayer === backgroundId;
  if (!lastLayerDeleteUndo) throw Error('Desfazer não restaurou o Background original');

  // Prepare the multi-layer cases through the same controls as the user.
  for (const count of [2, 3]) {
    document.querySelector('.illustration-shelf button[title="Nova camada"]').click();
    await sleep(150);
    if (layerRows().length !== count) throw Error('Falha ao criar camada ' + count);
  }
  const trash = document.querySelector('.layer-entry[data-active=false] .layer-trash');
  const deletedId = trash.closest('.layer-entry').dataset.moveLayer;
  const hasLayer = () => [...document.querySelectorAll('.layer-entry')].some(row=>row.dataset.moveLayer===deletedId);
  trash.click(); await sleep(150);
  if(hasLayer()) throw Error('Exclusão pela linha');
  await undoLayerDeletion();
  if(!hasLayer() || layerRows().length !== 3) throw Error('Desfazer exclusão pela linha');
  const originalLayer = document.querySelector('.layer-entry[data-active=true] button:last-child');
  const row = document.querySelector('.layer-entry[data-active=false] button:last-child');
  row.click(); await sleep(220);
  if(row.getAttribute('aria-pressed') !== 'true' || !document.querySelector('.layer-highlight')) throw Error('Seleção de camada');
  originalLayer.dispatchEvent(new MouseEvent('click', {ctrlKey:true, bubbles:true}));
  await sleep(80);
  if (document.querySelectorAll('.layer-entry[data-selected=true]').length !== 2) throw Error('Seleção múltipla');
  const layerOptions = document.querySelector('[aria-controls=layer-options]');
  layerOptions.click();
  await sleep(100);
  if (!document.querySelector('.layer-pop:popover-open')) throw Error('Menu de camadas');
  layerOptions.click();
  originalLayer.click();
  const fileMenu = async (category) => {
    Array.from(document.querySelectorAll('.menu-btn')).find(b=>b.textContent.trim()==='Arquivo').click();
    await sleep(120);
    Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes(category)).click();
    await sleep(100);
  };
  if(document.querySelector('.scene-actions [aria-label="Ações da cena"]')||!document.querySelector('.scene-header .quick-brush'))throw Error('Barra da cena');
  await workspaceMenu('Animação');
  const menuTexts = Array.from(document.querySelectorAll('.menu-btn')).map(b => (b.textContent || '').trim());
  await fileMenu('Importar');
  const toolbarTexts=Array.from(document.querySelectorAll('.dropdown-item')).map(b=>b.innerText.trim());
  for(const label of ['Abrir imagem','Inserir imagem como camada'])if(!toolbarTexts.some(t=>t.startsWith(label)))throw Error(label);

  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await sleep(90);
  const {
    postProcessOpened,
    blurModalOpened,
    hsvModalOpened,
    levelsModalOpened,
    settingsOpened,
    recPopoverOpen,
    guiasPopoverOpen,
    brushHudVisible
  } = await (${checkPanels})(sleep, workspaceMenu, menuLayout, toolbarTexts);
  const {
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
  } = await (${checkDrawing})(sleep);
  const {
    renderedRulerFrames,
    notesChecklistWorked,
    notesDockedMultiChecklistWorked,
    perSceneRefBoardIsolated
  } = await (${checkTimelineAndNotes})(sleep);
  const {
    gifOptSliderWorked,
    radialWorked,
    illustrationWorked
  } = await (${checkExportAndIllustration})(sleep, fileMenu, workspaceMenu);
  // Trigger Ctrl+S one more time so the saved ZIP includes our scene notes & per-scene referenceBoard!
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
  await sleep(260);

  return {
    menuTexts,
    toolbarTexts,
    postProcessOpened,
    blurModalOpened,
    hsvModalOpened,
    levelsModalOpened,
    settingsOpened,
    recPopoverOpen,
    guiasPopoverOpen,
    brushHudVisible,
    hasGroupedTools,
    shapesFlyoutHasNewTools,
    lastLayerDeleteUndo,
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
    specificLayerRefWorked,
    notesChecklistWorked,
    notesDockedMultiChecklistWorked,
    welcomeCleanSidebar,
    newProjectModalOpened,
    perSceneRefBoardIsolated,
    radialWorked,
    illustrationWorked,
    gifOptSliderWorked,
    smartFillDebug: window.__smartFillDebug || null,
    renderedRulerFramesFor600: renderedRulerFrames,
    timelineVirtualized: renderedRulerFrames > 10 && renderedRulerFrames < 140
  };
})()`;

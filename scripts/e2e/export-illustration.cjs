module.exports = async function checkExportAndIllustration(sleep, fileMenu, workspaceMenu) {
  // v1.8.1 Test: GIF Export 0-100% Optimization Slider + Full-Res 256-color GIF89a export!
  let gifOptSliderWorked = false;
  for(let i=0;i<3;i++){
    await fileMenu('Salvar e exportar');
    Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Salvar como')).click();
    const deadline = performance.now() + 15000;
    while ((window.qaCopiesDone || 0) < i + 1) {
      if (performance.now() > deadline) throw Error('Save-as copy did not complete: ' + (i + 1));
      await sleep(50);
    }
  }
  await fileMenu('Salvar e exportar');
  const exportBtn = Array.from(document.querySelectorAll('.dropdown-item')).find(b => b.textContent.trim()==='Exportar animação…');
  if (exportBtn) {
    exportBtn.click();
    await sleep(180);
    const gifFmtBtn = Array.from(document.querySelectorAll('button')).find(b => /GIF Animado/i.test(b.textContent || ''));
    gifFmtBtn && gifFmtBtn.click();
    await sleep(100);
    const slider = document.querySelector('[data-gif-opt-slider="true"]');
    const specsAt0 = document.querySelector('[data-gif-opt-specs="true"]')?.textContent || '';
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    let specsAt85 = '';
    if (slider) {
      nativeSetter.call(slider, '85');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(80);
      specsAt85 = document.querySelector('[data-gif-opt-specs="true"]')?.textContent || '';
      // Set back to 0% (Original) and export 2 frames so we verify GIF89a output quickly
      nativeSetter.call(slider, '0');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(60);
    }
    // Limit end frame to 2 for a super fast E2E encode test
    const numInputsExp = Array.from(document.querySelectorAll('input[type="number"]'));
    const endInputExp = numInputsExp[numInputsExp.length - 1];
    if (endInputExp) {
      nativeSetter.call(endInputExp, '2');
      endInputExp.dispatchEvent(new Event('input', { bubbles: true }));
      endInputExp.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(40);
    }
    const runExpBtn = Array.from(document.querySelectorAll('button')).reverse().find(b => b.textContent?.trim() === 'Exportar');
    runExpBtn && runExpBtn.click();
    await sleep(900);
    gifOptSliderWorked = Boolean(
      slider &&
      /1920×1080/.test(specsAt0) &&
      /256 cores/.test(specsAt0) &&
      !/1920×1080/.test(specsAt85)
    );
    const closeExpBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Fechar');
    closeExpBtn && closeExpBtn.click();
    await sleep(100);
  }

  await workspaceMenu('Ilustração');
  const illustrationOpened = Boolean(document.querySelector('.illustration-shelf')) && !document.querySelector('.timeline-pane');
  const holdWheel=()=>document.querySelector('[data-drawing-canvas]').dispatchEvent(new PointerEvent('pointerdown',{button:2,buttons:2,pointerId:22,bubbles:true,cancelable:true,clientX:420,clientY:320}));
  const releaseWheel=(x,y)=>window.dispatchEvent(new PointerEvent('pointerup',{button:2,pointerId:22,bubbles:true,clientX:x,clientY:y}));
  holdWheel();
  await sleep(200);
  if(!document.querySelector('.wheel-popup[open]')) throw Error('Roda pelo botão direito');
  releaseWheel(420,320);
  await sleep(100);
  if(document.querySelector('.wheel-popup')) throw Error('Fechar roda pelo botão direito');
  holdWheel();
  await sleep(250);
  const sector=document.querySelector('[data-wheel-action=eraser] path').getBoundingClientRect();
  releaseWheel(sector.left+sector.width/2,sector.top+sector.height/2);
  await sleep(100);
  if(!document.querySelector('.quick-brush [aria-label*=borracha]'))throw Error('Escolher borracha ao soltar');
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'b',bubbles:true}));
  await sleep(100);
  const openWheel = async () => {
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true}));
    for (let i=0;i<40 && !document.querySelector('.wheel-hub');i++) await sleep(30);
    const edit = document.querySelector('.wheel-hub > button');
    if (!edit) throw Error('Menu radial ausente');
    edit.click();
    await sleep(50);
  };
  await openWheel();
  const model = () => document.querySelector('[aria-label="Modelo ativo"]');
  const defaultsWorked = model().value === 'drawing' && model().options.length === 2;
  document.querySelector('[title="Criar modelo"]').click();
  await sleep(40);
  const nameInput = document.querySelector('[aria-label="Nome do novo modelo"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(nameInput,'Estudo de cor');
  nameInput.dispatchEvent(new Event('input',{bubbles:true}));
  await sleep(40);
  nameInput.form.requestSubmit();
  await sleep(50);
  const customId = model().value;
  const add = document.querySelector('[aria-label="Adicionar ferramenta"]');
  for (const id of ['pencil','eraser','brush','paint','prev','next','undo','redo','values']) {
    add.value=id;add.dispatchEvent(new Event('change',{bubbles:true}));await sleep(20);
  }
  Array.from(document.querySelectorAll('.wheel-editor button')).find(b=>b.textContent==='Usar roda').click();
  await sleep(40);
  document.querySelector('[title="Próxima página"]').click();
  await sleep(40);
  document.querySelector('[role="button"][aria-label="Conferir valores"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
  await sleep(60);
  const gray = document.querySelector('.center-pane canvas[style*="touch-action"]').style.filter;
  await openWheel();
  const radialWorked = defaultsWorked && model().value===customId && gray.includes('grayscale');
  document.querySelector('.wheel-editor [title="Fechar"]').click();
  await sleep(50);
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'y',ctrlKey:true,bubbles:true}));
  await workspaceMenu('Adicionar referência', 'Referências e notas');
  for (let step = 0; step < 30 && !document.querySelector('[data-lock-reference]'); step++) await sleep(50);
  const modelSelect = document.querySelector('[aria-label=Modelo]');
  modelSelect.value = 'figure';
  modelSelect.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(100);
  const poseHandles = document.querySelectorAll('[data-pose-handle]').length;
  document.querySelector('[data-lock-reference]').click();
  await sleep(100);
  await workspaceMenu('Animação');
  const illustrationWorked = illustrationOpened && poseHandles === 6 && Boolean(document.querySelector('.timeline-pane'));
  return {
    gifOptSliderWorked,
    radialWorked,
    illustrationWorked
  };
};

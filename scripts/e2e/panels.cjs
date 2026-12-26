module.exports = async function checkPanels(sleep, workspaceMenu, menuLayout, toolbarTexts) {
  // Test Ajustes -> Lazy PostProcessModal (GPU WebGL2)
  const filtrosBtn = Array.from(document.querySelectorAll('.menu-btn')).find(b => b.textContent.trim() === 'Ajustes');
  filtrosBtn && filtrosBtn.click();
  await sleep(120);
  Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Efeitos')).click(); await sleep(100);
  const ppItem = Array.from(document.querySelectorAll('.dropdown-item')).find(b => /Pós-Produção/i.test(b.textContent || ''));
  ppItem && ppItem.click();
  await sleep(300);
  const postRoot = document.querySelector('[data-group=post]');
  const postProcessOpened = !!postRoot?.querySelector('input[type=range]');
  postRoot.querySelector('.post-pages button:last-child').click();
  await sleep(60);
  const vhs=Array.from(postRoot.querySelectorAll('.cs-post-factory button')).find(b=>b.textContent.includes('Fita VHS'));
  vhs.click();
  await sleep(120);
  if(vhs.getAttribute('aria-pressed')!=='true')throw Error('Estilo VHS');
  const pattern=postRoot.querySelector('.post-pattern select');
  pattern.value='4';
  pattern.dispatchEvent(new Event('change',{bubbles:true}));
  await sleep(120);
  if(pattern.value!=='4' || vhs.getAttribute('aria-pressed')!=='false')throw Error('Padrão personalizado');
  postRoot.querySelector('.cs-post-factory button').click();
  await sleep(120);
  const reveal = postRoot.querySelector('.compare-post:not([aria-pressed])');
  if (reveal) { reveal.click(); await sleep(100); }
  const comparePost = postRoot.querySelector('.compare-post[aria-pressed]');
  if(comparePost.disabled) throw Error('Comparação indisponível');
  for(const event of ['keydown','keyup']){
    comparePost.dispatchEvent(new KeyboardEvent(event,{key:'Enter',bubbles:true}));
    await sleep(90);
    if(comparePost.getAttribute('aria-pressed')!==String(event==='keydown')) throw Error('Comparar original');
  }
  const presetName = postRoot.querySelector('[aria-label="Nome do preset"]');
  const savePreset = presetName.parentElement.querySelector('button');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(presetName,'Teste de acabamento');
  presetName.dispatchEvent(new Event('input',{bubbles:true}));
  await sleep(100);
  savePreset.click();
  await sleep(100);
  const closePost = () => document.querySelector('[data-group=post] .panel-hide').click();
  closePost();
  await sleep(100);
  if (document.querySelector('[data-group=post]')) throw Error('Ocultar Pós-produção');
  const postRow = Array.from(document.querySelectorAll('.illustration-shelf .layer-name'))
    .find(el => el.textContent.trim() === 'Pós-produção');
  if (!postRow) throw Error('Preset não criou camada de pós-produção');
  postRow.dispatchEvent(new MouseEvent('dblclick', { bubbles:true }));
  await sleep(180);
  const dialog = document.querySelector('dialog.post-layer-editor[open]');
  if(!dialog)throw Error('Duplo clique na pós-produção');
  dialog.querySelector('.post-pages button:last-child').click();
  await sleep(120);
  const restored=dialog.querySelector('.cs-post-factory button[aria-pressed=true]');
  if(!restored?.textContent.includes('Brilho de anime'))throw Error('Estilo não restaurado na galeria');
  dialog.querySelector('.post-opacity button').click();
  await sleep(100);
  if (!dialog.querySelector('.post-opacity button[aria-pressed=true]')) throw Error('Chave de pós-produção');
  dialog.querySelector('button[aria-label="Fechar"]').click();
  await sleep(100);
  await workspaceMenu('Pós-produção','Painéis');
  menuLayout.click();
  await sleep(200);
  if (document.querySelector('[aria-label="Meus presets"]')?.value !== 'Teste de acabamento') throw Error('Preset de pós-produção não persistiu');
  closePost();
  await sleep(100);

  // Return a drawing-only stack to the following Ctrl+E merge test.
  document.querySelector('.illustration-shelf [aria-label="Excluir Pós-produção"]').click();
  await sleep(160);
  if (document.querySelector('.illustration-shelf [aria-label="Excluir Pós-produção"]')) throw Error('Excluir pós-produção');

  // Test Lazy BlurModal (Ctrl+Shift+B -> GPU Motion/Radial Blur)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, shiftKey: true, bubbles: true }));
  await sleep(300);
  const blurModalOpened = /Desfoque/i.test(document.body.innerText);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  // Test Lazy HsvModal (Ctrl+U -> GPU HSL)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', ctrlKey: true, bubbles: true }));
  await sleep(300);
  const createHsvLayer=document.querySelector('[data-live-filter]');
  if(!createHsvLayer||createHsvLayer.checked)throw Error('Ctrl+U deve ajustar a camada selecionada');
  const hsvModalOpened = /Matiz|Hue/i.test(document.body.innerText);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  filtrosBtn.click();
  await sleep(120);
  Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Cor e luz')).click();
  await sleep(100);
  Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Contraste')).click();
  await sleep(300);
  if (!document.querySelector('input[aria-label="Contraste"]') || document.body.innerText.includes('Sombras (Preto)'))
    throw Error('O ajuste de contraste deve abrir com um único controle');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  // Test Lazy LevelsModal (Ctrl+L -> GPU LUT Levels)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
  await sleep(300);
  const levelsModalOpened = document.body.innerText.includes('Sombras (Preto)');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  // Test Opções -> Lazy SettingsModal
  const opcoesBtn = Array.from(document.querySelectorAll('.menu-btn')).find(b => b.textContent.trim() === 'Opções');
  opcoesBtn && opcoesBtn.click();
  await sleep(120);
  Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Preferências')).click(); await sleep(100);
  const settingsItem = Array.from(document.querySelectorAll('.dropdown-item')).find(b => /Configurações e Atalhos/i.test(b.textContent || ''));
  settingsItem && settingsItem.click();
  await sleep(300);
  const settingsOpened = document.body.innerText.includes('Configurações do CelSketch');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  // Test REC & Guias popovers
  const recBtn = document.querySelector('.scene-actions [data-recording]');
  recBtn && recBtn.click();
  await sleep(120);
  const recEl = document.querySelector('[data-tb-popover]');
  const recPopoverOpen = Boolean(recEl) && /timelapse/i.test(recEl.innerText);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  Array.from(document.querySelectorAll('.menu-btn')).find(b=>b.textContent.trim()==='Exibir').click();
  await sleep(120);
  Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Guias e animação')).click();
  await sleep(120);
  const guiasPopoverOpen = Array.from(document.querySelectorAll('.dropdown-item')).some(b=>/grade 12-field/i.test(b.innerText)) && !toolbarTexts.some(t=>/Guias|Traço|Notas|Referências|Gravação/i.test(t));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(100);

  // Test Brush Size Visual HUD via ']'
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
  await sleep(150);
  const brushHudVisible = /\d+\s*px/.test(document.body.innerText) && (document.body.innerText.includes('Pincel') || document.body.innerText.includes('Lápis'));

  // Test Ctrl+S -> Binary ZIP .celsketch v2 codec
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
  await sleep(300);

  const perspective = document.querySelector('[data-tool-group="perspective"] button');
  const guideMenu = () => document.querySelector('[data-tools-flyout="perspective"]');
  if (!perspective || document.querySelector('.drawing-guides select')) throw Error('Perspective trigger');
  perspective.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await sleep(80);
  const hoveredMenu = guideMenu();
  perspective.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  await sleep(80);
  if (!hoveredMenu || guideMenu() !== hoveredMenu) throw Error('Perspective hover and click');
  const originalMode = hoveredMenu.querySelector('[data-current]').textContent;
  const nextMode = hoveredMenu.querySelector('button:not([data-current])');
  nextMode.click();
  await sleep(80);
  if (guideMenu()) throw Error('Perspective selection did not close');
  perspective.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  await sleep(80);
  if (guideMenu()?.querySelector('[data-current]')?.textContent !== nextMode.textContent) throw Error('Perspective selection');
  Array.from(guideMenu().querySelectorAll('button')).find(item => item.textContent === originalMode).click();
  await sleep(80);
  perspective.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  await sleep(80);
  if (!guideMenu() || document.activeElement !== guideMenu().querySelector('[data-current]')) throw Error('Perspective focus');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(80);
  if (guideMenu() || document.activeElement !== perspective) throw Error('Perspective Escape');
  perspective.blur();
  return {
    postProcessOpened,
    blurModalOpened,
    hsvModalOpened,
    levelsModalOpened,
    settingsOpened,
    recPopoverOpen,
    guiasPopoverOpen,
    brushHudVisible
  };
};

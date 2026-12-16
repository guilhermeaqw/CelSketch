async function checkMixer({ wc, pause, draw, js, mouse, ink }) {
  const key=async(keyCode,modifiers=[])=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers});
    await pause(230);
  };
  await draw(0);await pause(350);
  await key('F3');
  if(!await js("!!document.querySelector('.command-palette[open]')"))throw Error('F3');
  await wc.insertText('mixer');await pause(150);
  if(!await js("document.querySelector('#command-results').innerText.includes('Mixer')"))throw Error('Mixer search');
  await key('Enter');
  for(let step=0;step<2;step++){
    if(step)await key('I',['shift']);
    if(!await js("!!document.querySelector('[data-mixer-picker]')"))throw Error('Picker '+step);
    mouse('mouseDown',260,227);await pause(60);mouse('mouseMove',284,227);await pause(50);mouse('mouseUp',284,227);
    await pause(450);
    if(!await js("!!document.querySelector('.mixer-strip input')"))throw Error(await js("document.querySelector('.mixer-strip')?.innerText"));
    const before=await ink();
    await draw(step+1);await pause(500);
    if(await ink()<=before)throw Error('No sampled ink');
    await key('Escape');
    if(await js("!!document.querySelector('.mixer-strip')"))throw Error('Mixer escape');
  }
  console.log('PASS search, Mixer Brush and Shift+I');
}

async function checkColors({ js, pause }) {
  const tab = "document.querySelector('[data-panel-tab=color]')";
  const settings = "document.querySelector('.cs-color-panel .cs-color-settings')";
  await js(tab + ".click()");
  await pause(160);
  if (!await js(tab + ".getAttribute('aria-pressed')==='true'")) throw Error('Color tab inactive');
  await js("document.querySelector('.cs-color-settings[aria-expanded=false]')?.click()");
  await pause(160);
  if (!await js(settings + ".getAttribute('aria-expanded')==='true'")) throw Error('Color settings closed');

  for(const name of ['Quadrado','Esfera 3D','Triângulo']){
    const button="document.querySelector('.cs-color-panel button[aria-label="+JSON.stringify(name)+"]')";
    await js(button+'.click()');await pause(160);
    if(!await js(button+".getAttribute('aria-pressed')==='true'"))throw Error(name);
  }
  for(const name of ['RGB','Lab','HSV','HSL']){
    const button="Array.from(document.querySelectorAll('.cs-color-panel [aria-label=\"Modelo de cor\"] button')).find(b=>b.textContent==="+JSON.stringify(name)+")";
    await js(button+'.click()');await pause(120);
    if(!await js(button+".getAttribute('aria-pressed')==='true'"))throw Error(name);
  }
  console.log('PASS three fields and four slider modes');
}

async function checkAdjustment({ js, pause }) {
  const act=async s=>{await js(s);await pause(200)};
  const expect=async s=>{if(!await js(s))throw Error(s)};
  await act("document.querySelector('[data-shortcut-action]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))");
  await expect("!!document.querySelector('.tool-shortcut-dialog[open]')");
  await act("document.querySelector('.tool-shortcut-dialog').dispatchEvent(new Event('cancel',{cancelable:true}))");
  await act("document.querySelector('[aria-controls=layer-options]').click()");
  await act("[...document.querySelectorAll('#layer-options button')].find(b=>b.innerText.includes('Nova camada de ajuste')).click()");
  await expect("!!document.querySelector('.layer-adjustments[open]')");
  await act("(()=>{const e=document.querySelector('.layer-adjustments input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,5);e.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await act("document.querySelector('.layer-adjustments button[type=submit]').click()");
  await act("document.querySelector('.layer-preview[title*=ajuste]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await expect("document.querySelector('.layer-adjustments input').value==='5'");
  console.log('PASS tool shortcut and editable adjustment layer');
}

async function checkGraph({ js, pause }) {
  const act=async s=>{await js(s);await pause(210)};
  for(const count of [2,3]){
    await act("document.querySelector('.illustration-shelf button[title=\"Nova camada\"]').click()");
    if(!await js("document.querySelectorAll('.illustration-shelf .layer-entry').length==="+count))throw Error('Failed to add layer '+count);
  }
  const expect=async s=>{if(!await js(s))throw Error(s)};
  await act("document.querySelector('[aria-controls=layer-options]').click()");
  await act("[...document.querySelectorAll('#layer-options button')].find(b=>b.innerText.includes('Nós de camadas')).click()");
  await expect("document.querySelectorAll('dialog.nv[open] .nv-node').length===3");
  await act("document.querySelector('.nv header button').click()");
  await expect("document.querySelectorAll('.nv-node').length===4");
  await act("document.querySelector('.nv aside select:last-of-type') && document.querySelector('.nv [aria-label=Fechar]').click()");
  await act("document.querySelector('.panel-handle').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))");
  await expect("!!document.querySelector('.tool-shortcut-dialog[open]')");
  console.log('PASS graph, create layer, panel shortcut');
}

module.exports = { checkMixer, checkColors, checkAdjustment, checkGraph };

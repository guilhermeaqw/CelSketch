const fs = require('node:fs');

async function checkSmudge({ wc, pause, js, draw }) {
  const key=async keyCode=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode});
    await pause(280);
  };
  const name=()=>js("document.querySelector('.active-brush-sample strong')?.textContent");
  const click=async selector=>{
    await js("document.querySelector("+JSON.stringify(selector)+").click()");
    await pause(300);
  };
  const original=await name();
  await draw(1);
  await key('Q');
  if(await name()!=='Borrar / Misturar')throw Error('Q did not select smudge');
  await click('.active-brush-sample');
  await click('[data-new-smudge]');
  await js("(()=>{const b=document.querySelector('input[placeholder^=Nome][aria-label$=borrar]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(b,'Teste 28');b.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await pause(120);
  await click('form button:not([type])');
  if(await name()!=='Teste 28')throw Error('Custom smudge not selected');
  await click('.curve-open');
  await js("document.querySelector('.node-scroll').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:230,clientY:180}))");
  await pause(150);
  await click('[data-add-node=noise]');
  await click('.jack[data-source="4"]');
  await click('[data-node="3"] .jack[data-channel="0"]');
  await click('.brush-nodes>header button:last-child');
  await draw(2);
  await key('B');
  if(await name()!==original)throw Error('Lost paint brush');
  await key('Q');
  if(await name()!=='Teste 28')throw Error('Lost smudge brush');
  await click('.curve-open');
  if(!await js("document.querySelector('.route select').value==='4'"))throw Error('Lost graph');
  console.log('Smudge OK');
}

async function checkDryBrush({ js, pause, ink, draw }) {
  const brushes=['Kuro · Mangá','Mina · Sketch','Trama · Hachura'];
  const click=async selector=>{
    await js("document.querySelector("+JSON.stringify(selector)+").click()");
    await pause(350);
  };
  for(const [i,label] of brushes.entries()){
    await click('.active-brush-sample');
    const selector='button[title="'+label+'"]';
    if(!await js("!!document.querySelector("+JSON.stringify(selector)+")"))throw Error('Missing gallery brush: '+label);
    if(i===0){
      await js("document.querySelector("+JSON.stringify(selector)+").scrollIntoView({block:'center'})");
      await pause(250);
      const sample=await js(`(()=>{
        const sheet=document.createElement('canvas');sheet.width=432;sheet.height=180;
        const ctx=sheet.getContext('2d');
        ctx.fillStyle='#202024';ctx.fillRect(0,0,432,180);
        ctx.font='500 15px Segoe UI';ctx.fillStyle='#eeeef3';
        for(const [j,label] of ${JSON.stringify(brushes)}.entries()){
          const brush=document.querySelector('button[title="'+label+'"] canvas');
          ctx.fillText(label,20,36+j*60);
          ctx.drawImage(brush,184,11+j*60);
        }
        return sheet.toDataURL();
      })()`);
      fs.writeFileSync('../dry.png',Buffer.from(sample.split(',')[1],'base64'));
    }
    await click(selector);
    if(await js("document.querySelector('.active-brush-sample strong')?.textContent")!==label)throw Error('Wrong brush: '+label);
    const before=await ink();
    await draw(i+1);
    await pause(400);
    if(await ink()<=before)throw Error('No new ink: '+label);
    await click('.curve-open');
    if(await js("document.querySelector('.brush-nodes[open]>header strong')?.textContent")!==label ||
      !await js("!!document.querySelector('.brush-nodes[open] .node-board section')"))throw Error('Missing graph: '+label);
    await click('.brush-nodes>header button:last-child');
    if(await js("!!document.querySelector('.brush-nodes[open]')"))throw Error('Graph still open: '+label);
    console.log(label+' OK');
  }
}

async function checkStamp({ js, pause, draw, ink }) {
  await js("document.querySelector('.curve-open').click()");
  await pause(450);
  async function addStamp(index){
  await js("document.querySelector('.node-scroll').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:230,clientY:180}))");
  await pause(180);
  await js("document.querySelector('[data-add-node=stamp]').click()");
  await pause(180);
  await js(`(async()=>{
    const dt=new DataTransfer();
    for(const color of ${index}===0?['red','blue']:['green','orange']){
      const c=document.createElement('canvas');c.width=c.height=32;
      const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,32,32);
      dt.items.add(new File([await new Promise(r=>c.toBlob(r))],color+'.png',{type:'image/png'}))
    }
    const input=Array.from(document.querySelectorAll('.node-board input[type=file]')).at(-1);
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))
  })()`);
  await pause(800);
  if(!await js("document.querySelector('.node-board').innerText.includes('2 quadros')"))throw Error('Stamp failed to load');
  }
  await addStamp(0);
  const channels=()=>js("Array.from(document.querySelectorAll('.stamp-slot select'),s=>s.value).join(',')");
  for(const slot of ['x','y','rotation','aspect']){
    await js("document.querySelector('.jack[data-source=\"0\"]').click()");
    await pause(80);
    await js("document.querySelector('.stamp-slot [data-channel="+slot+"]').click()");
    await pause(80);
  }
  if(await channels()!=='0,0,0,0')throw Error('Pressure fan-out: '+await channels());
  await js("document.querySelector('.stamp-unlink').click()");
  await pause(100);
  if(await channels()!==',0,0,0')throw Error('Unlink affected another channel');
  await js("document.querySelector('.brush-nodes>header button:last-child').click()");
  await pause(150);
  await js("document.querySelector('.curve-open').click()");
  await pause(350);
  if(await channels()!==',0,0,0')throw Error('Lost stamp modulation');
  await addStamp(1);
  if(!await js("document.querySelectorAll('.node-board img').length>=2 && Array.from(document.querySelectorAll('select[aria-label^=\"Ponta animada\"]')).filter(el=>el.value).length===2"))throw Error('Two tips not linked');
  await js("document.querySelector('.jack[data-source=\"0\"]').click()");
  await pause(100);
  await js("document.querySelectorAll('[data-channel=weight]')[1].click()");
  await pause(120);
  if(!await js("document.querySelectorAll('.weight-slot select')[1].value==='0'"))throw Error('Weight link');
  await js("document.querySelector('.brush-nodes>header button:last-child').click()");
  await pause(150);await draw(1);await pause(450);
  if(!await ink())throw Error('Missing stamp');
  console.log('PASS stamp');
}

async function checkSumi({ js, pause, wc, draw, ink }) {
  for(const selector of ['.active-brush-sample','button[title="Sumi · Nós"]','.curve-open']){
    await js("document.querySelector("+JSON.stringify(selector)+").click()");
    await pause(400);
  }
  if(!await js("document.querySelectorAll('.node-board section').length===24"))throw Error('Sumi graph');
  require('fs').writeFileSync('../sumi.png',(await wc.capturePage()).toPNG());
  await js("document.querySelector('.brush-nodes>header button:last-child').click()");
  await pause(150);
  await draw(1);await pause(400);
  if(!await ink())throw Error('Sumi drawing');
  console.log('Sumi OK');
}

module.exports = { checkSmudge, checkDryBrush, checkStamp, checkSumi };

async function checkQuickBrush({ ink, js, mouse, pause, wc, w }) {
  const before=await ink();
  const values=()=>js("Array.from(document.querySelectorAll('.quick-brush input'),e=>Number(e.value))");
  async function drag(index,dx,cancel=false){
    const initial=await values();
    const [x,y]=await js("(()=>{const r=document.querySelectorAll('.quick-brush input')["+index+"].getBoundingClientRect();return [Math.round(r.x+10),Math.round(r.y+10)]})()");
    mouse('mouseDown',x,y);await pause(60);
    mouse('mouseMove',x+dx,y+30);
    await pause(240);
    if(!await js("!!document.querySelector('.quick-sample canvas')"))throw Error('Missing brush preview');
    const label=await js("document.querySelector('.quick-sample header').textContent");
    if(!label.includes(['Tamanho','Opacidade','Estabilizador'][index])||!label.includes('→'))throw Error(label);
    if(process.env.CS_CAPTURE && !cancel) require('fs').writeFileSync('../brush14-'+index+'-'+dx+'.png',(await wc.capturePage()).toPNG());
    if(cancel)await js("document.querySelectorAll('.quick-brush input')["+index+"].dispatchEvent(new PointerEvent('pointercancel',{bubbles:true}))");
    mouse('mouseUp',x+dx,y+30);
    await pause(140);
    const expected=cancel?initial[index]:Math.min(index?100:200,Math.max(index===2?0:index?5:1,initial[index]+dx/(index?2:1)));
    if((await values())[index]!==expected||await js("!!document.querySelector('.quick-sample')"))throw Error('Brush commit '+await values()+' expected '+expected);
  }
  await drag(0,72);
  await drag(1,-84);
  await drag(0,-50,true);
  w.setSize(1390,740);
  await pause(400);
  await drag(2,60);
  const entered=await js("(()=>{const input=document.querySelector('.quick-brush input');input.focus();return input.value;})()");
  async function typeSize(key){
    await js("(()=>{const input=document.querySelector('.quick-brush input');input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'42');input.dispatchEvent(new Event('input',{bubbles:true}))})()");
    await pause(80);
    await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'"+key+"',bubbles:true}))");
    await pause(100);
  }
  await typeSize('Escape');
  if((await values())[0]!==Number(entered))throw Error('Cancel type');
  await typeSize('Enter');
  if((await values())[0]!==42)throw Error('Enter size');
  const normal=await values();
  await js("document.querySelector('.focus-enter').click()");
  await pause(240);
  if(String(normal)!==String(await values()))throw Error('Focus values '+normal+' '+await values());
  await drag(1,-30);
  await drag(2,-160);
  const brush=await values();
  await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'e',bubbles:true}))");
  await pause(160);
  if(!await js("!!document.querySelector('.quick-brush [aria-label*=borracha]')"))throw Error('Eraser controls');
  await drag(1,-50);
  await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'b',bubbles:true}))");
  await pause(160);
  if(String(brush)!==String(await values()))throw Error('Brush changed with eraser');
  if(await ink()!==before)throw Error('Unexpected ink');
  console.log('Quick brush OK',await values());
}

module.exports = { checkQuickBrush };

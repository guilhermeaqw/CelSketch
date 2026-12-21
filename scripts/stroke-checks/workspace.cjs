async function checkUI({ js, pause }) {
  const click=async (selector,label='')=>{
    await js("Array.from(document.querySelectorAll("+JSON.stringify(selector)+")).find(b=>b.textContent.includes("+JSON.stringify(label)+")).click()");
    await pause(240);
  };
  const check=async selector=>{if(!await js("!!document.querySelector("+JSON.stringify(selector)+")"))throw Error(selector)};
  await click('.menu-btn','Arquivo');
  await click('.dropdown-item','Projetos recentes');
  await click('.dropdown-item','Ver todos os projetos');
  await check('.recent-projects-dialog[open]');
  await click('.recent-projects-dialog button');
  await click('.menu-btn','Opções');
  await click('.dropdown-item','Configurações e atalhos');
  await click('.cs-settings button','Temas');
  await click('.cs-theme label:nth-child(2) input');
  await check('.cs-theme select');
  await js("const themeSelect=document.querySelector('.cs-theme select');themeSelect.value='ocean';themeSelect.dispatchEvent(new Event('change',{bubbles:true}))");
  await pause(120);
  await check('html[data-tinted]');
  await click('[aria-label="Fechar configurações"]');
  await click('.drawing-guides button');
  await check('.drawing-guides button[aria-pressed=true]');
  await js("const guide=document.querySelector('.drawing-guides select');guide.value='2';guide.dispatchEvent(new Event('change',{bubbles:true}))");
  await pause(120);
  await check('.drawing-guides label[data-enabled=true]');
  console.log('UI OK');
}

async function checkDock({ js, wc, pause, mouse }) {
  const rect=async(id,selector='')=>js("(()=>{const r=document.querySelector('[data-group="+id+"] "+selector+"').getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)})()");
  const order=()=>js("Array.from(document.querySelectorAll('.rail-right>.panel-unit'),n=>n.dataset.group).join()");
  const dragPanel=async(id,x,y)=>{
    const [l,t]=await rect(id,'.panel-handle button');
    wc.sendInputEvent({type:'mouseDown',x:l+10,y:t+10,button:'left',clickCount:1,modifiers:['leftButtonDown']});
    await pause(70);mouse('mouseMove',x,y);await pause(130);
    console.log(await js("document.querySelector('.panel-preview')?.textContent"));
    mouse('mouseUp',x,y);await pause(170);
  };
  if(await order()!=='color,recent,layers')throw Error('Initial '+await order());
  if(process.env.CS_CAPTURE)require('fs').writeFileSync('../panels16.png',(await wc.capturePage()).toPNG());
  const contiguous=async()=>{
    if(!await js(`Array.from(document.querySelectorAll('.rail-right.rail-panels')).some(col=>{
      const bars=col.querySelectorAll('.panel-resize.right');
      if(bars.length!==1)return false;
      const b=bars[0].getBoundingClientRect(), c=col.getBoundingClientRect();
      return Math.abs(b.y+b.height/2-c.y-c.height/2)<1 &&
        [.05,.5,.95].every(f=>document.elementFromPoint(b.x+b.width/2,b.y+b.height*f)===bars[0]);
    })`))throw Error('Expected one centered, unobstructed column divider');
    const [color,recent,layers]=await Promise.all(['color','recent','layers'].map(id=>rect(id)));
    if(Math.abs(color[1]+color[3]-recent[1])>1||Math.abs(recent[1]+recent[3]-layers[1])>1)throw Error('Gap between panels');
    if(!await js("Array.from(document.querySelectorAll('.rail-right .panel-resize.split')).every(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+50,r.y+3)===el})"))throw Error('Divider blocked');
  };
  await contiguous();
  await dragPanel('layers',245,180);
  const [l,t]=await rect('layers','.panel-redock');
  if(!await js("!!document.elementFromPoint("+l+"+8,"+t+"+8)?.closest('.panel-redock')"))throw Error('Redock blocked');
  await js("document.querySelector('.panel-redock').click()");
  await pause(140);
  if(await order()!=='color,recent,layers')throw Error('Restore '+await order());
  await contiguous();
  const [x,y,width,height]=await rect('recent');
  await dragPanel('layers',x+85,y+6);
  if(await order()!=='color,layers,recent')throw Error('Before '+await order());
  const r=await rect('recent');
  await dragPanel('layers',x+80,r[1]+r[3]-7);
  if(await order()!=='color,recent,layers')throw Error('After '+await order());
  await dragPanel('layers',x+85,y+Math.round(height/2));
  if(!await js("!!document.querySelector('[data-group=layers] [aria-label=\"Cores recentes\"]')"))throw Error('Group '+await order());
  console.log('Dock OK');
}

module.exports = { checkUI, checkDock };

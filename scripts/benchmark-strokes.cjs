// Adapted from ../../thumb-preview.cjs. Only shell IPC is simulated.
const {app, BrowserWindow, ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(__dirname,'..');
const version=require('../package.json').version;
if(process.argv.includes('--software-only')) app.disableHardwareAcceleration();
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-perf-'));
app.setPath('userData',profile);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
for(const [key,value] of Object.entries({
  'file:getLaunchFile':null,'file:listRecoveries':[],'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true},'ref:getBoardState':null,'file:autoSave':{ok:true}
})) ipcMain.handle(key,()=>value);
const testRec = process.argv.includes('--rec-check');
const recording=testRec || process.argv.includes('--record');
let saved=0;
if(testRec)ipcMain.handle('file:saveBinaryFile',(_,data)=>{
  const file=path.join(profile,'rec-'+(++saved)+'.mp4');
  fs.writeFileSync(file,data.bytes);
  return {canceled:false,filePath:file};
});
const width=process.argv.includes('--4k')?3840:1920;
const count=process.argv.includes('--100')?100:50;
const mode=process.argv.includes('--eco')?'eco':'auto';
const frames=[];
const audit=process.argv.includes('--audit');
const hashes=new Set();
const sequence=[];
const crypto=require('node:crypto');
ipcMain.handle('file:pickDirectory',()=>({canceled:false,dirPath:profile}));
ipcMain.handle('file:getNextStepNumber',()=>1);
ipcMain.handle('file:writeFrameToDir',(_,frame)=>{
  if(!frame.dataUrl.startsWith('data:image/jpeg;base64,')) throw Error('Invalid frame');
  if(audit){const hash=crypto.createHash('sha256').update(frame.dataUrl).digest('hex');hashes.add(hash);sequence.push(hash)}
  if(process.argv.includes('--disk')){
    const folder=path.join(profile,'jpeg-copies');
    fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,path.basename(frame.name)),Buffer.from(frame.dataUrl.split(',')[1],'base64'));
  }
  frames.push(frame.name);
  return {ok:true};
});
const watchdog=setTimeout(()=>app.exit(2),180000);
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:1024,height:680,show:false,webPreferences:{
    backgroundThrottling:false,preload:path.join(root,'dist-electron/preload.js'),
    contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc=w.webContents, js=q=>wc.executeJavaScript(q).catch(err=>{console.error(q);throw err});
  const load=()=>w.loadFile(path.join(root,process.env.CELSKETCH_BENCH_DIR||'dist','index.html'));
  w.showInactive();
  await load(); await pause(800);
  await js("localStorage.setItem('celsketch_user_prefs',JSON.stringify({performanceMode:'"+mode+"'}))");
  await load(); await pause(600);
  await js("document.querySelector('[data-welcome-new]').click()"); await pause(200);
  for(const [axis,n] of [['width',width],['height',width*9/16]]) {
    await js("(()=>{const el=document.querySelector('[data-new-project-"+axis+"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'"+n+"');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
  }
  await pause(100);
  await js("document.querySelector('[data-new-project-create]').click()"); await pause(600);
  if(!await js("document.querySelector('.scene-title').innerText.includes('"+width+"')"))throw Error('Wrong project size');
  const graphCheck=process.argv.includes('--graph-check');
  const initialLayers=await js("Array.from(document.querySelectorAll('.illustration-shelf .layer-entry'),r=>r.querySelector('.layer-name')?.textContent)");
  if(initialLayers.length!==1||initialLayers[0]!=='Background')throw Error('Expected only Background, got '+JSON.stringify(initialLayers));
  if(!graphCheck&&!process.argv.includes('--illustration')&&!process.argv.includes('--dock-check')){
    await js("document.querySelector('[data-action=layout]').click()");
    await pause(100);
    await js("Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Animação')).click()");
    await pause(450);
  }
  if(recording){
    await js("document.querySelector('.scene-actions button[data-recording]').click()");
    await pause(180);
    await js("document.querySelector('.rec-actions details').open=true; document.querySelector('.rec-actions details button').click()");
    await pause(90);
    await js("document.querySelector('.rec-actions button').click()");
    await pause(250);
  }
  await js("window.stalls=[];new PerformanceObserver(l=>window.stalls.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});void 0");
  if(process.argv.includes('--inspect-sampling')){
    await js(`
      window.rawCount=0;window.highCount=0;window.fullCount=0;
      const drawImage=CanvasRenderingContext2D.prototype.drawImage;
      const fine=document.createElement('canvas');
      fine.width=960;fine.height=540;
      const fineCtx=fine.getContext('2d',{willReadFrequently:true});
      fineCtx.imageSmoothingQuality='high';
      let lastFull,lastRaw,lastHigh;
      function changed(ctx,last){
        const bytes=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
        const view=new Uint32Array(bytes.buffer);
        if(last && view.every((v,i)=>v===last[i]))return null;
        return view;
      }
      CanvasRenderingContext2D.prototype.drawImage=function(src,...args){
        const result=drawImage.call(this,src,...args);
        if(this.canvas.width===960 && this.canvas.height===540 && src.width===3840 && src.height===2160){
          const full=changed(src.getContext('2d'),lastFull);
          if(full){lastFull=full;window.fullCount++}
          const raw=changed(this,lastRaw);
          if(raw){lastRaw=raw;window.rawCount++}
          drawImage.call(fineCtx,src,...args);
          const high=changed(fineCtx,lastHigh);
          if(high){lastHigh=high;window.highCount++}
        }
        return result;
      };void 0`);
  }
  const info=await js(`({
    bundle:document.querySelector('script[src]').src.split('/').pop(),dpr:devicePixelRatio,
    canvases:Array.from(document.querySelectorAll('canvas'),c=>[c.className,c.width,c.height]).slice(0,10)
  })`);
  console.log(JSON.stringify({version,...info,electron:process.versions.electron,cpu:os.cpus()[0].model,profile}));
  const memory=()=>app.getAppMetrics().find(m=>m.pid===wc.getOSProcessId()).memory.workingSetSize/1024;
  const ink=()=>js(`Array.from(document.querySelectorAll('.layer-thumbnail'),c=>{
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let n=0;for(let i=3;i<d.length;i+=4)n+=d[i];return n
  }).reduce((a,b)=>a+b,0)`);
  const mouse=(type,x,y)=>wc.sendInputEvent({type,x,y,button:'left',clickCount:1,
    modifiers:(type==='mouseMove'||(type==='mouseDown'&&(process.argv.includes('--quick-brush-check')||process.argv.includes('--curve-check'))))?['leftButtonDown']:[]});
  const draw=async k=>{
    await js(`window.done=new Promise(resolve=>window.addEventListener('pointerup',()=>
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))),{once:true,capture:true}));void 0`);
    const grid=process.argv.includes('--grid');
    const x=i=>grid?190+(k%15)*22+Math.round(i/7):180+i*4;
    const y=i=>grid?180+Math.floor(k/15)*18:Math.round(200+((k*37)%60)+30*Math.sin(i/10+k*.4));
    const start=performance.now();
    mouse('mouseDown',x(0),y(0));
    for(let i=0;i<90;i++)mouse('mouseMove',x(i),y(i));
    mouse('mouseUp',x(89),y(89));
    await js('window.done');
    return performance.now()-start;
  };
  if(process.argv.includes('--mixer-check')){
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
    console.log('PASS search, Mixer Brush and Shift+I');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--colors-check')){
    for(const name of ['Quadrado','Esfera 3D','Triângulo']){
      const button="document.querySelector('button[aria-label="+JSON.stringify(name)+"]')";
      await js(button+'.click()');await pause(160);
      if(!await js(button+".getAttribute('aria-pressed')==='true'"))throw Error(name);
    }
    for(const name of ['RGB','Lab','HSV','HSL']){
      const button="Array.from(document.querySelectorAll('[aria-label=\"Modelo de cor\"] button')).find(b=>b.textContent==="+JSON.stringify(name)+")";
      await js(button+'.click()');await pause(120);
      if(!await js(button+".getAttribute('aria-pressed')==='true'"))throw Error(name);
    }
    console.log('PASS three fields and four slider modes');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--adjustment-check')){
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
    console.log('PASS tool shortcut and editable adjustment layer');w.destroy();app.exit(0);return;
  }
  if(graphCheck){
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
    console.log('PASS graph, create layer, panel shortcut');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--ui-check')){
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
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--dock-check')){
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
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--smudge-check')){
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
    console.log('Smudge OK');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--dry-check')){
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
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--stamp-check')){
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
    console.log('PASS stamp');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--sumi-check')){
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
    console.log('Sumi OK');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--curve-check')){
    await js("Array.from(document.querySelectorAll('.panel-tab')).find(b=>/Ferramenta/i.test(b.textContent))?.click()");
    await pause(250);
    await js("document.querySelector('.brush-pressure summary').click()");
    await pause(120);
    await js("const select=document.querySelector('.brush-pressure select');select.value='Suave';select.dispatchEvent(new Event('change',{bubbles:true}))");
    await pause(150);
    if(!await js("localStorage.getItem('studio.pressure.v1')?.includes('[0.7,0.92]')"))throw Error('Persistence');
    await js("document.querySelector('.brush-pressure circle').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))");
    await pause(100);
    if(!await js("document.querySelector('.brush-pressure circle').getAttribute('aria-valuenow')==='68'"))throw Error('Curve edit');
    const thumb=()=>js("Array.from(document.querySelectorAll('canvas')).find(c=>c.width===220&&c.height===38).toDataURL()");
    const original=await thumb();
    await js("document.querySelector('.curve-tabs button:last-child').click()");
    await pause(100);
    const alpha=async value=>{
      await js("var currentAlpha=document.querySelector('.brush-pressure select');currentAlpha.value='"+value+"';currentAlpha.dispatchEvent(new Event('change',{bubbles:true}))");
      await pause(180);
    };
    await alpha('Firme');
    const firm=await thumb();
    await alpha('Suave');
    if(original===firm || firm===await thumb())throw Error('No opacity response');
    await alpha('original');
    if(original!==await thumb())throw Error('Original changed');
    await js("document.querySelector('.curve-tabs button:first-child').click()");
    await pause(100);
    if(!await js("document.querySelector('.brush-pressure circle').getAttribute('aria-valuenow')==='68'"))throw Error('Size changed');
    const click=async selector=>{
      await js("document.querySelector("+JSON.stringify(selector)+").click()");
      await pause(160);
    };
    await click('.curve-open');
    await pause(300);
    await js("const alphaNode=document.querySelector('.node-board section:nth-of-type(3) select');alphaNode.value='Firme';alphaNode.dispatchEvent(new Event('change',{bubbles:true}))");
    await pause(200);
    if(process.env.CS_CAPTURE)require('fs').writeFileSync('../nodes19.png',(await wc.capturePage()).toPNG());
    await click('.node-link');
    await js("document.querySelector('.node-board circle[role=slider]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))");
    await click('.brush-nodes>header button:last-child');
    if(!await js("document.querySelector('.brush-pressure circle').getAttribute('aria-valuenow')==='66'"))throw Error('Node sync');
    await click('.curve-tabs button:last-child');
    await click('.curve-unlink');
    if(!await js("document.querySelector('.brush-pressure select').value==='Firme'"))throw Error('Unlink lost curve');
    await click('.brush-pressure summary');
    if(!await js("document.querySelector('.curve-open')?.getClientRects().length"))throw Error('Nodes hidden with pressure collapsed');
    await click('.curve-open');
    await pause(200);
    await click('.jack[data-source="2"]');
    await click('.jack[data-channel="0"]');
    await click('.jack[data-source="1"]');
    await click('.jack[data-channel="1"]');
    await click('.brush-nodes>header button:last-child');
    await click('.curve-open');
    await pause(200);
    if(!await js("Array.from(document.querySelectorAll('.route select'),s=>s.value).slice(0,2).join() === '2,1'"))throw Error('Lost output routing');
    await click('.jack[data-source="3"]');
    await click('[data-node="3"] .jack[data-channel="0"]');
    await click('.brush-nodes>header button:last-child');
    await click('.curve-open');
    await pause(200);
    if(!await js("document.querySelector('.route select').value==='3'"))throw Error('Lost mix');
    async function addNode(kind,y){
      await js("(()=>{const b=document.querySelector('.node-scroll'),r=b.getBoundingClientRect();b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.x+12,clientY:r.y+"+y+"}))})()");
      await pause(100);
      await click('[data-add-node='+kind+']');
    }
    await addNode('curve',10);
    await addNode('mix',310);
    await click('.jack[data-source="4"]');
    await click('[data-node="6"] .jack[data-channel="0"]');
    await click('.jack[data-source="3"]');
    await click('[data-node="6"] .jack[data-channel="1"]');
    await click('.jack[data-source="5"]');
    if(!await js("document.querySelectorAll('.node-board section')[4].querySelector('.jack[data-channel]').disabled"))throw Error('Cycle allowed');
    await click('[data-node="3"] .jack[data-channel="0"]');
    await click('.brush-nodes>header button:last-child');
    await click('.curve-open');
    await pause(200);
    if(!await js("Array.from(document.querySelectorAll('.route select'),e=>e.value).join()==='5,1,1,2,4,3'"))throw Error('Graph not restored');
    await addNode('curve',10);
    await click('[data-node="7"] .remove-node');
    if(!await js("document.querySelectorAll('.node-board section').length===7"))throw Error('Delete failed');
    await js("document.querySelector('.node-scroll').scrollTop=0");
    await pause(120);
    const coords=await js("Array.from(document.querySelectorAll('.jack.out, .jack[data-channel]'),b=>{const r=b.getBoundingClientRect();return [Math.round(r.x+10),Math.round(r.y+10)]})");
    const [sx,sy]=coords[0], [tx,ty]=coords[3];
    mouse('mouseDown',sx,sy);await pause(80);
    mouse('mouseMove',sx+30,sy);await pause(80);
    mouse('mouseMove',tx,ty);await pause(80);
    mouse('mouseUp',tx,ty);await pause(200);
    if(!await js("document.querySelector('.route select').value==='0'"))throw Error('Cable drag failed');
    const transform=()=>js("document.querySelector('.node-board').style.transform");
    const startView=await transform();
    await js("document.querySelector('.node-scroll').dispatchEvent(new WheelEvent('wheel',{clientX:300,clientY:250,deltaY:-120,bubbles:true}))");
    await pause(150);
    const zoomed=await transform();
    if(zoomed===startView)throw Error('Zoom failed');
    for(const [type,x] of [['mouseDown',310],['mouseMove',390],['mouseUp',390]]){
      wc.sendInputEvent({type,x,y:280,button:'middle',clickCount:1,modifiers:type==='mouseUp'?[]:['middleButtonDown']});
      await pause(100);
    }
    if(zoomed===await transform())throw Error('Pan failed');
    await js("document.querySelector('.brush-nodes').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,code:'KeyA',shiftKey:true}))");
    await pause(120);
    await js("(()=>{const box=document.querySelector('.node-picker input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(box,'pressao');box.dispatchEvent(new Event('input',{bubbles:true}))})()");
    await pause(120);
    if(!await js("document.querySelectorAll('[data-add-node]').length===1&&!!document.querySelector('[data-add-node=curve]')"))throw Error('Search failed');
    await js("document.querySelector('.node-picker input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await pause(120);
    for(const [i,kind] of ['math','noise','random','time'].entries()){
      const count=await js("document.querySelectorAll('.node-board section').length");
      await addNode(kind,10+i*140);
      const source=await js("document.querySelectorAll('.node-board section')["+count+"]?.querySelector('.jack.out')?.dataset.source");
      if(!source)throw Error('Missing output for '+kind);
      await click('.jack[data-source="'+source+'"]');
      await click('[data-node="3"] .jack[data-channel="0"]');
      if(await js("document.querySelector('[data-node=\"3\"] .route select').value")!==source)throw Error('Result connection failed for '+kind);
    }
    await click('.jack[data-source="7"]');
    await click('[data-node="7"] .jack[data-channel="0"]');
    await click('.jack[data-source="9"]');
    await click('[data-node="7"] .jack[data-channel="1"]');
    await click('.jack[data-source="6"]');
    await click('[data-node="3"] .jack[data-channel="0"]');
    await click('.jack[data-source="7"]');
    await click('[data-node="3"] .jack[data-channel="1"]');
    await click('.brush-nodes>header button:last-child');
    await click('.curve-open');
    if(!await js("!!document.querySelector('.node-board input[aria-label*=Hz]')"))throw Error('Tempo not restored');
    await click('.brush-nodes>header button:last-child');
    const clean=await ink();
    await draw(3);await pause(400);
    if(await ink()<=clean)throw Error('Procedural graph produced no ink');
    console.log('Curve and nodes OK');
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--history-bench')){
    const batch=10;
    const snapshot=()=>js("Array.from(document.querySelectorAll('.layer-thumbnail'),c=>c.toDataURL()).join('|')");
    const checkpoints=[];
    for(let k=0;k<count;k++){
      await draw(k);
      if(k+1===count-batch || k+1===count){
        await pause(500);
        checkpoints.push(await snapshot());
      }
    }
    if(!checkpoints[0] || checkpoints[0]===checkpoints[1])throw Error('Indistinguishable history checkpoints');
    for(let round=1;round<=3;round++){
      for(const redo of [false,true]){
        const modifiers=redo?['control','shift']:['control'];
        await js(`window.stalls.length=0;
          window.batchDone=new Promise(resolve=>{
            let remaining=${batch};
            function onKey(e){
              if(!e.ctrlKey || e.shiftKey!==${redo} || e.code!=='KeyZ' || --remaining)return;
              window.removeEventListener('keyup',onKey,true);
              requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
            }
            window.addEventListener('keyup',onKey,true);
          });void 0`);
        const start=performance.now();
        for(let i=0;i<batch;i++){
          for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Z',modifiers});
        }
        await js('window.batchDone');
        const ms=performance.now()-start;
        // Validate the debounced thumbnail outside the input-to-frame measurement.
        await pause(500);
        const match=await snapshot()===checkpoints[Number(redo)];
        console.log(JSON.stringify({count,width,round,action:redo?'redo':'undo',batch,ms:+ms.toFixed(1),match}));
        if(!match)throw Error('History checkpoint mismatch');
      }
    }
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--history-check')){
    const shortcut=async shift=>{
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Z',modifiers:shift?['control','shift']:['control']});
      await pause(420);
      return ink();
    };
    for(const focus of [false,true]){

      const before=await ink();
      await draw(focus?2:1);await pause(450);
      if(focus && !await js("(()=>{const s=document.querySelector('select');s.focus();return document.activeElement===s})()"))throw Error('Select not focused');
      const after=await ink(),undo=await shortcut(false),redo=await shortcut(true);
      console.log({before,after,undo,redo,focus});
      if(after<=before||undo!==before||redo<=undo||Math.abs(redo-after)>after*.05)throw Error('History mismatch');
    }
    console.log('History OK');w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--quick-brush-check')){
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
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--update-check')){
    const actions=[];
    let attempt=0;
    const saved=path.join(profile,'Retorno ação.celsketch');
    const marker=path.join(profile,'resume.json');
    ipcMain.handle('file:saveProject',(_,{content})=>{
      actions.push('save');
      attempt++;
      if(attempt===1)return {canceled:true};
      if(attempt===2)return {error:'Disco cheio'};
      fs.writeFileSync(saved,content);return {filePath:saved,canceled:false};
    });
    ipcMain.handle('launcher:openLauncher',(_,v)=>{actions.push(v);return {ok:true}});
    ipcMain.handle('window:confirmClose',(_,discard,file)=>{
      if(file!==(discard?undefined:saved))throw Error('Wrong resume project '+file);
      if(file)fs.writeFileSync(marker,JSON.stringify({file,version:'2.0.0',created:Date.now()}));
      actions.push(discard?'discard':'close');
    });
    await draw(1);
    await pause(200);
    wc.send('updater:statusChanged',{updateAvailable:true,latestVersion:'2.0.0',installMode:'installed'});
    await pause(200);
    for(let i=0;i<3;i++){
      await js("document.querySelector('[data-update-accept]').click()");
      await pause(600);
      if(i<2 && actions.length!==i+1)throw Error('Unexpected close '+actions);
    }
    if(actions.join()!=='save,save,save,2.0.0,close')throw Error(actions.join());
    if(await js("!!document.querySelector('[data-update-discard]')"))throw Error('Unexpected discard');
    await draw(2);
    await pause(200);
    for(const confirm of [false,true]){
      await js("document.querySelector('[data-update-discard]').click()");
      await pause(150);
      if(!await js("document.activeElement.textContent.trim()==='Cancelar'"))throw Error('Unsafe initial focus');
      await js(confirm?"document.querySelector('[data-confirm-discard]').click()":"document.activeElement.click()");
      await pause(300);
      if(actions.length!==(confirm?7:5))throw Error(actions.join());
    }
    if(actions.slice(-2).join()!=='2.0.0,discard')throw Error(actions.join());
    const {consumeResume}=require('../dist-electron/updateResume.js');
    ipcMain.removeHandler('file:getLaunchFile');
    ipcMain.handle('file:getLaunchFile',()=>consumeResume(marker,'2.0.0',null));
    ipcMain.handle('file:openProjectByPath',(_,{filePath})=>{
      if(filePath!==saved)throw Error('Unexpected file');
      return {filePath,bytes:fs.readFileSync(saved)};
    });
    await js("localStorage.removeItem('celsketch_recent_projects')");
    await load();
    const reopened=async()=>await js("JSON.parse(localStorage.getItem('celsketch_recent_projects')||'[]')[0]")===saved &&
      await js("!!document.querySelector('[data-drawing-canvas]')");
    for(let i=0;i<60 && !await reopened();i++)await pause(100);
    if(!await reopened())throw Error('Project did not reopen');
    console.log('Save, discard and saved project reload OK');
    w.destroy();app.exit(0);return;
  }
  if(testRec){
    await js('window.alert=msg=>{window.err=msg};void 0');
    async function exportRec(){
      await pause(300);
      await js("document.querySelector('.scene-actions button[data-recording]').click()");
      await pause(180);
      const prev=saved;
      await js("Array.from(document.querySelectorAll('.rec-actions button')).find(b=>b.textContent.includes('Exportar timelapse')).click()");
      await pause(600);
      await js("document.querySelector('.rec-studio footer button').click()");
      for(let i=0;i<100&&saved===prev;i++){
        await pause(120);
        const err=await js('window.err');
        if(err)throw Error(err);
      }
      if(saved===prev)throw Error('Timeout');
    }
    await draw(1);await exportRec();
    for(let k=2;k<=30;k++)await draw(k);
    await exportRec();

    const {execFileSync}=require('node:child_process');
    for(const [i,count] of [1,30].entries()){
      const file=path.join(profile,'rec-'+(i+1)+'.mp4');
      const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',file])).streams[0];
      if(stream.codec_name!=='h264'||Number(stream.nb_read_frames)!==count||Math.abs(Number(stream.duration)-Math.max(1,count/15))>.001)throw Error('Invalid MP4 '+file);
      console.log('MP4 OK',count,stream.width,stream.height);
    }
    w.destroy();app.exit(0);return;
  }
  if(process.argv.includes('--brushes')){
    const presets=await js("window.benchPresets");
    if(!presets?.length)throw Error('Run node scripts/build-brush-bench.cjs first and set CELSKETCH_BENCH_DIR');
    await draw(0);
    await pause(200);
    for(const id of presets){
      await js("window.benchStore.getState().selectBrushPreset("+JSON.stringify(id)+")");
      await pause(100);
      const times=[];
      await js("window.stalls.length=0");
      for(let k=0;k<10;k++){
        const t=performance.now();
        mouse('mouseDown',195,210+k*8);
        for(let i=1;i<=128;i++){
          mouse('mouseMove',195+3*i,Math.round(210+k*8+28*Math.sin(i/9)));
          if(i%16===0)await js("new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))");
        }
        mouse('mouseUp',579,Math.round(210+k*8+28*Math.sin(128/9)));
        await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
        times.push(Math.round(performance.now()-t));
      }
      await pause(200);
      const result=await js("(()=>{const s=window.benchStore.getState();const strokes=s.layers.find(l=>l.id===s.activeLayerId).frames[s.currentFrame];return [s.activeBrushPreset,s.brushSize,stalls.length,strokes.filter(st=>st.preset===s.activeBrushPreset).length]})()");
      if(result[0]!==id || result[3]<10)throw Error(id+JSON.stringify(result));
      times.sort((a,b)=>a-b);
      console.log(JSON.stringify({id,size:result[1],width,median:(times[4]+times[5])/2,max:times[9],stalls:result[2],mb:Math.round(memory())}));
      for(let k=0;k<10;k++)await js('window.benchStore.getState().undo()');
      await pause(180);
    }
    w.destroy();app.exit(0);return;
  }
  const blank=await ink();
  for(let k=0;k<5;k++)await draw(k);
  await pause(500);
  const warm=await ink(),before=memory(),times=[];
  let peak=before;
  await js("window.stalls.length=0");
  const start=performance.now();
  for(let k=5;k<count+5;k++){
    times.push(await draw(k));
    peak=Math.max(peak,memory());
  }
  const total=performance.now()-start,after=memory();
  await pause(2000);
  const idle=memory(),end=await ink();
  if(process.argv.includes('--inspect-sampling'))console.log(await js('({fullCount,rawCount,highCount})'));
  const sorted=times.slice().sort((a,b)=>a-b);
  console.log(JSON.stringify({blank,warm,end,before,peak,after,idle,total,width,mode,recording,count,software:process.argv.includes('--software-only'),frames:frames.length,digest:audit?crypto.createHash('sha256').update(sequence.join('')).digest('hex'):undefined,distinct:audit?hashes.size:undefined,stalls:await js("window.stalls.length"),max:sorted[count-1],p50:sorted[count/2-1],p95:sorted[Math.ceil(.95*count)-1],times:times.map(t=>+t.toFixed(1))}));
  if(recording && (frames.length!==count+5||frames.some((name,i)=>!name.endsWith('step_'+String(i+1).padStart(4,'0')+'.jpg'))))throw Error('Capture count/order');
  if(audit&&recording&&hashes.size!==frames.length)throw Error('Repeated captures: '+(frames.length-hashes.size));
  if(!(end>warm && warm>blank))throw Error('Thumbnail validation failed');
  clearTimeout(watchdog);w.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});

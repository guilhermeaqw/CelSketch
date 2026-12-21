// From CelSketch: electron scripts/qa-new-project.cjs [before|after] (uses existing renderer and preload).
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const phase = process.argv.includes('before') ? 'before' : 'after';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-modal-' + phase + '-'));
const profile = process.env.CELSKETCH_TEST_PROFILE || path.join(out,'profile');
fs.mkdirSync(profile,{recursive:true});
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
console.log('QA artifacts:', out);

// Only the desktop shell is simulated. Keep the editor, tools and rendering intact.
for (const [channel, result] of Object.entries({
  'file:getLaunchFile': null, 'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
  'app:getInfo': { version: require('../package.json').version, installMode: 'installed',
    platform: process.platform, editorOpen: false },
  'launcher:getPrefs': { autoLaunchIfUpToDate: false },
  'updater:check': { updateAvailable: false }, 'updater:getLastCheck': null,
  'window:setDirty': null, 'system:listFonts': ['Segoe UI', 'Arial'],
  'ref:setBoardState': { ok: true }, 'ref:getBoardState': null, 'file:autoSave': { ok: true }
})) ipcMain.handle(channel, () => result);

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, label) {
  const deadline = Date.now() + 5000;
  do {
    const result = await read();
    if (result) return result;
    await pause(50);
  } while (Date.now() < deadline);
  throw Error('Timeout: ' + label);
}
app.on('window-all-closed', () => {}); // Keep Electron alive between cases.
const actions = new Map();
ipcMain.handle('file:openProjectByPath',(_,arg)=>arg?.filePath?.startsWith('C:/QA/cover')?
  {content:JSON.stringify({width:64,height:64,layers:[{id:'test',visible:true,opacity:1,frames:{1:[]}}]})}:{canceled:true});
ipcMain.handle('launcher:launchEditor', ({sender}, opts) => {
  actions.set(sender.id, opts.action);
  return {ok:true};
});
ipcMain.handle('launcher:takeAction', ({sender}) => actions.get(sender.id) || null);
const report = [];

async function scenario(host,width,height,infinite) {
  const name = host+'-'+width+'x'+height+'-'+(infinite?'infinite':'fixed');
  const dir = path.join(out,name);
  fs.mkdirSync(dir);
  const result = {name, theme:width===1024?'light':'dark', shots:[]};
  report.push(result);
  let win;
  const js = code => win.webContents.executeJavaScript(code);
  const field = key => '[data-new-project-'+key+']';
  const el = q => 'document.querySelector('+JSON.stringify(q)+')';
  const input = key => el(field(key));
  async function open(launcher,action) {
    win = new BrowserWindow({width,height,frame:false,useContentSize:true,show:false,
      webPreferences:{partition:'qa-'+name,preload:path.join(root,'dist-electron/preload.js'),
        backgroundThrottling:false,sandbox:true,nodeIntegration:false,contextIsolation:true}});
    if(action) actions.set(win.webContents.id,action);
    const load=()=>win.loadFile(path.join(root,'dist','index.html'),{query:launcher?{mode:'launcher'}:action?{libraryAction:'1'}:{}});
    await load();
    if(result.theme==='light'&&!action){
      await js("localStorage.setItem('celsketch.theme','light')");
      await load();
    }
    assert.equal(await js("document.documentElement.dataset.theme || 'dark'"),result.theme);
  }
  async function click(q){
    await until(()=>js('!!'+el(q)+' && !'+el(q)+'.disabled'),q);
    await js(`(()=>{const e=${el(q)};e.scrollIntoView({block:'nearest'});e.click()})()`);
    await pause(80);
  }
  async function set(key,value){
    await js(`(()=>{const e=${input(key)};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(value))});
      e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  }
  async function shot(id){
    await js('document.fonts.ready.then(()=>true)');
    await pause(260);
    const img=await win.webContents.capturePage();
    assert(!img.isEmpty());
    fs.writeFileSync(path.join(dir,id+'.png'),img.toPNG());
    const layout=await js(`(()=>{
      const form=document.querySelector('[data-new-project-modal] form');
      if(!form)return null;
      const r=form.getBoundingClientRect(), b=${input('create')}.getBoundingClientRect();
      return {overflowX:form.scrollWidth-form.clientWidth,scrollY:form.scrollHeight-form.clientHeight,
        contained:r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
        submitVisible:b.bottom<=Math.min(innerHeight,r.bottom)&&b.top>=r.top};
    })()`);
    result.shots.push({id,layout});
  }
  async function mode(on){
    const radio=result.control==='radio';
    await click(field(on||!radio?'infinite':'fixed'));
    assert.equal(await js(input('infinite')+'.checked'),on);
    if(radio) assert.equal(await js(input('fixed')+'.checked'),!on);
    for(const k of ['width','height']) assert.equal(await js('!!'+input(k)),!on);
  }
  async function checkIllustrationTiming(){
    const category = id => click('[data-new-project-category="'+id+'"]');
    const timing = () => js('['+input('fps')+'?.value,'+input('frames')+'?.value]');
    const assertHidden = async () => {
      assert(await js(el('[data-new-project-category="illustration"]')+'.checked'));
      for(const key of ['fps','frames']) assert(await js('!'+input(key)),key+' in illustration');
      assert(await js('!'+input('modal')+'.querySelector("details summary")'),'Timing summary in illustration');
    };
    await category('animation');
    assert.deepEqual(await timing(),['24','60']);
    await category('storyboard');
    assert.deepEqual(await timing(),['12','48']);
    await category('animation');
    await set('fps',37);
    await set('frames',93);
    assert.deepEqual(await timing(),['37','93']);
    await category('illustration');
    await assertHidden();
    await js(`(()=>{
      const preset=${input('preset')};
      preset.value='a4-p';
      preset.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    assert.equal(await js(input('width')+'.value'),'2480');
    assert.equal(await js(input('height')+'.value'),'3508');
    await assertHidden();
    await category('animation');
    assert.deepEqual(await timing(),['37','93'],'Illustration preset changed animation timing');
    await category('illustration');
    await assertHidden();
  }
  async function keyboard(start){
    const wc=win.webContents;
    wc.focus();
    const key=async(keyCode,modifiers=[])=>{
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers});
      await pause(100);
    };
    const focused=k=>js('document.activeElement === '+input(k));
    assert(await focused('name'),'Initial focus should be on name');
    await key('Tab');
    assert(await focused('fixed'),'Tab should reach selected fixed radio');
    await shot('01-tab');
    await key('Tab',['shift']);
    assert(await focused('name'),'Shift+Tab should return to name');
    await key('Escape');
    await until(()=>js('!'+input('modal')),'Escape closes dialog');
    assert(!actions.has(wc.id)&&!await js("!!document.querySelector('[data-drawing-canvas]')"),
      'Escape unexpectedly created a scene');
    await shot('01-escape');
    await click(start);
    await until(()=>focused('name'),'name focused on reopen');
    result.keyboard=['Tab','Shift+Tab','Escape','reopen'];
  }
  try {
    const launcher=host==='launcher';
    await open(launcher);
    const start=launcher?'[data-launcher-open-btn][data-welcome-new]':'[data-welcome-new]';
    await until(()=>js('!!'+el(start)),start);
    result.bundle=await js("document.querySelector('script[src]').src.split('/').pop()");
    assert.deepEqual(await js('[innerWidth,innerHeight]'),[width,height]);
    await shot('00-welcome');
    await click(start);
    await until(()=>js('!!'+input('modal')),'modal');
    result.control=await js(input('infinite')+'.type');
    assert(['checkbox','radio'].includes(result.control));
    if(phase==='after') assert.equal(result.control,'radio');
    assert.equal(await js(input('infinite')+'.checked'),false);
    await shot('01-fixed');
    if(result.control==='radio') await keyboard(start);
    if(phase==='after') await checkIllustrationTiming();
    await mode(true);
    await shot('02-infinite');
    await mode(false);
    if(phase==='before') await click(field('modal')+' details summary');
    await set('name',name);
    await set('dpi',300);
    await set('width',960);
    await set('height',540);
    if(phase==='before'){
      await set('fps',30);
      await set('frames',90);
    }
    await shot('03-custom');
    await set('width',1);
    assert.equal(await js(input('width')+'.validity.valid'),false);
    await click(field('create'));
    assert(await js('!!'+input('modal')),'Invalid dimensions accepted');
    assert(!actions.has(win.webContents.id));
    await set('width',960);
    await mode(true);
    await mode(false);
    assert.equal(await js(input('width')+'.value'),'960');
    assert.equal(await js(input('height')+'.value'),'540');
    if(infinite) await mode(true);
    await shot('04-ready');
    await click(field('create'));
    await until(()=>js('!'+input('modal')),'close modal');
    if(launcher){
      const action=await until(()=>actions.get(win.webContents.id),'launcher action');
      assert.deepEqual(action,{name,width:infinite?1920:960,height:infinite?1080:540,
        fps:phase==='after'?37:30,frames:phase==='after'?93:90,infiniteCanvas:infinite,workspace:"illustration",dpi:infinite?96:300});
      win.destroy();
      await open(false,action);
    }
    await until(()=>js("!!document.querySelector('[data-drawing-canvas]')"),'editor');
    await shot('05-created');
    result.title=await js("document.querySelector('.scene-title')?.textContent");
    assert(result.title?.includes(name+'.celsketch')&&result.title.endsWith(infinite?'Tela infinita':'960×540'),result.title);
    assert(result.shots.every(({layout:l})=>!l||(l.contained&&l.overflowX<=1)),'Modal clipped or horizontal overflow');
    console.log('PASS',name,result.control);
  }catch(error){
    result.error=String(error);
    console.error(name,error);
    if(win&&!win.isDestroyed())await shot('failure').catch(console.error);
  }finally{
    if(win&&!win.isDestroyed())win.destroy();
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  }
}
setTimeout(()=>app.exit(2),150000);
app.whenReady().then(async()=>{
  if (process.argv.includes('--library-only')) {
    await libraryQA();
    return app.exit(0);
  }
  if(phase==='after')await libraryQA();
  for(const [w,h,infinite] of [[1280,800,false],[800,480,true],[1024,600,false]]){
    for(const host of ['launcher','editor'])await scenario(host,w,h,infinite);
  }
  app.exit(report.some(r=>r.error)?1:0);
}).catch(error=>{console.error(error);app.exit(2)});


async function libraryQA(){
  const win = new BrowserWindow({show:false,width:1024,height:700,webPreferences:{
    partition:'qa-library',preload:path.join(root,'dist-electron/preload.js'),backgroundThrottling:false}});
  const load=()=>win.loadFile(path.join(root,'dist','index.html'),{query:{mode:'launcher'}});
  const js=code=>win.webContents.executeJavaScript(code);
  await load();
  await js("localStorage.setItem('celsketch_recent_projects',JSON.stringify(['C:/QA/teste.celsketch']))");
  await load(); await until(()=>js("!!document.querySelector('.client-picker select')"),'project folder control');
  await js(`(async()=>{
    const q=s=>document.querySelector(s), wait=()=>new Promise(r=>setTimeout(r,90));
    q('.folder-heading [aria-label="Adicionar"]').click(); await wait();
    q('.folder-heading [aria-label="Nova pasta"]').click(); await wait();
    q('.client-dialog input').value='Cliente X';
    q('.client-dialog button[type=submit]').click(); await wait();
    const picker=q('.client-picker select');
    const dragTo=async target=>{
      target.scrollIntoView({block:'center'});
      const r=target.getBoundingClientRect();
      const point={clientX:r.left+r.width/2,clientY:r.top+r.height/2};
      q('.studio-card').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
      for(const type of ['pointermove','pointerup'])window.dispatchEvent(new PointerEvent(type,point));
      await wait();
    };
    await dragTo(q('[data-library-folder][title="Cliente X"]'));
    if(picker.selectedIndex!==1)throw Error('drag into folder');
    await dragTo(q('[data-library-folder=""]'));
    if(picker.selectedIndex!==0)throw Error('drag out of folder');
    picker.selectedIndex=1;
    picker.dispatchEvent(new Event('change',{bubbles:true}));
    await wait();
    localStorage.removeItem('celsketch_recent_projects');
  })()`);
  await load(); await until(()=>js("document.querySelector('.client-picker select')?.selectedOptions[0]?.textContent==='Cliente X'"),'saved folder');
  await js(`(async()=>{
    const q=s=>document.querySelector(s), wait=()=>new Promise(r=>setTimeout(r,90));
    const folder=q('[data-library-folder][title="Cliente X"]');
    if(folder.querySelector('small').textContent!=='1')throw Error('folder count');
  })()`);
  await require('./qa-library-boards.cjs')(js);
  await require('./qa-batch.cjs')(js,until,ipcMain);
  await js(`(async()=>{
    const q=s=>document.querySelector(s), wait=()=>new Promise(r=>setTimeout(r,90));
    q('[data-library-folder][title="Cliente X"]').click(); await wait();
    if(q('.folder-title h1').textContent!=='Cliente X')throw Error('folder navigation');
    q('[title="Renomear ou mover pasta"]').click(); await wait();
    q('.client-dialog input').value='Cliente Y';
    q('.client-dialog button[type=submit]').click(); await wait();
    if(q('.client-picker select').selectedOptions[0].textContent!=='Cliente Y')throw Error('rename');
    q('[title="Remover pasta"]').click(); await wait();
    q('.client-dialog button[type=submit]').click(); await wait();
    if(q('.client-picker select').value!=='')throw Error('missing project');
    q('.studio-remove').click(); await wait();
    if(q('.client-picker'))throw Error('remove from library');
  })()`);
  await require('./qa-image-drops.cjs')(win,actions,until,root);
  await require('./qa-library-boards.cjs').covers(js,load,until);
  win.destroy();
  console.log('PASS project folders and PNG drop');
}

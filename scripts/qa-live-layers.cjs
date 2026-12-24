// node scripts/qa-live-layers.cjs [8192]
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(process.env.QA_APP_ROOT || '.');
async function start(){
  const size=Number(process.argv[2]||3072);
  if(![3072,8192].includes(size)) throw Error('size');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qa-live-layers-'));
  try{
    const file=path.join(dir,'test.celsketch');
    const zip=await require('jszip').loadAsync(await require('./interaction/fixture.cjs').selectionBytes(null,2));
    const scene=JSON.parse(await zip.file('scene.json').async('string'));
    scene.width=scene.height=size;
    const layer=scene.layers[0];
    scene.layers=[layer];
    layer.frames[1]=[{id:'line',tool:'brush',preset:'sai_pen',size:200,opacity:1,color:'#111111',
      artLayer:'LA',points:[{x:size/4,y:size/2,pressure:1},{x:size*3/4,y:size/2,pressure:1}]}];
    zip.file('scene.json',JSON.stringify(scene));
    fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
    const run=require('node:child_process').spawnSync(require('electron'),[__filename,'--user-data-dir='+dir],
      {stdio:'inherit',timeout:100000,env:{...process.env,QA_GRAPHICS83_FILE:file,QA_FOREGROUND:'1'}});
    process.exitCode=run.status??1;
  } finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}
}
async function exercise(){
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const byText=label=>[...document.querySelectorAll('button')].find(el=>(el.firstElementChild?.textContent||el.textContent).trim()===label);
  async function wait(fn,label){
    for(let i=0;i<300;i++){if(fn())return fn(); await sleep(50)}
    throw Error(label);
  }
  await wait(()=>document.querySelector('.layer-entry'),'open');

  const rows=()=>Array.from(document.querySelectorAll('.illustration-shelf .layer-name'));
  await sleep(700);
  async function menu(label){
    (byText('Ajustes') ?? byText('Filtros')).click();
    (await wait(()=>byText('Efeitos'),'effects')).click();
    (await wait(()=>[...document.querySelectorAll('button[role=menuitem]')].find(el=>el.firstElementChild?.textContent===label),label)).click();
    await sleep(450);
  }
  await menu('Desfoque…');
  if(!document.querySelector('[data-live-filter]:checked'))throw Error('missing default');
  const slider=document.querySelector('.studio-dialog input[type=range]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'12');
  slider.dispatchEvent(new Event('input',{bubbles:true}));
  await sleep(220);
  byText('Aplicar').click();
  const blur=await wait(()=>rows().find(l=>l.textContent.includes('Desfoque')),'blur layer');
  blur.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
  await wait(()=>document.querySelector('dialog.layer-adjustments[open]'),'edit dialog');
  const cancel=document.querySelector('dialog.layer-adjustments .adjust-actions button');
  cancel.click();
  await sleep(250);
  await menu('Pós-produção');
  await menu('Pós-produção');
  if(rows().filter(l=>l.textContent.includes('Pós-produção')).length!==2)throw Error(rows().map(l=>l.textContent).join('/'));
  return rows().map(l=>l.textContent);
}
if(process.versions.electron) require('./qa-graphics83.cjs').electronMain(async(_,win)=>{
  await win.loadFile(path.join(root,'dist/index.html'));
  console.log(await win.webContents.executeJavaScript('('+exercise.toString()+')()'));
});
else start().catch(e=>{console.error(e);process.exitCode=1});

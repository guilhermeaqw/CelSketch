// node scripts/qa-blur91.cjs [8192]
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const root=path.resolve(process.env.QA_APP_ROOT || '.');
async function start(){
  const size=Number(process.argv[2]||3072);
  if(![3072,8192].includes(size)) throw Error('size');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qa-blur-'));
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
  const stats={started:0,preview:0,encoded:0};
  const Native=window.Worker;
  window.Worker=class extends Native{
    constructor(url,opt){
      super(url,opt);
      if(String(url).includes('blur.worker')){
        stats.started++;
        this.addEventListener('message',e=>{
          if(e.data.result) stats.preview++;
          if(e.data.url) stats.encoded++;
        });
      }
    }
  };
  await sleep(700);
  (byText('Ajustes') ?? byText('Filtros')).click();
  (await wait(()=>byText('Efeitos'),'effects')).click();
  (await wait(()=>byText('Desfoque…'),'blur')).click();
  (await wait(()=>byText('Gaussiano'),'gaussian')).click();
  document.querySelector('[data-live-filter]:checked')?.click();
  await new Promise(r=>requestAnimationFrame(r));
  const slider=document.querySelector('.studio-dialog input[type=range]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'22');
  slider.dispatchEvent(new Event('input',{bubbles:true}));
  await wait(()=>stats.preview,'preview');
  const apply=()=>byText('Aplicar');
  // Exercise the explicit raster path, including encoding cancellation.
  document.querySelector('[data-live-filter]:checked')?.click();
  await new Promise(r=>requestAnimationFrame(r));
  apply().click();
  await wait(()=>stats.started>stats.preview,'start');
  byText('Cancelar').click();
  await sleep(300);
  if(stats.encoded)throw Error('cancel failed');
  (byText('Ajustes') ?? byText('Filtros')).click();
  (await wait(()=>byText('Efeitos'),'effects')).click();
  (await wait(()=>byText('Desfoque…'),'blur')).click();
  await wait(apply,'apply');
  const time=performance.now();
  let ticks=0;
  const timer=setInterval(()=>ticks++,10);
  // Exercise the explicit raster path, including encoding cancellation.
  document.querySelector('[data-live-filter]:checked')?.click();
  await new Promise(r=>requestAnimationFrame(r));
  apply().click();
  await wait(()=>stats.encoded && !byText('Gaussiano'),'commit');
  clearInterval(timer);
  return {stats,ticks,ms:Math.round(performance.now()-time)};
}
if(process.versions.electron) require('./qa-graphics83.cjs').electronMain(async(_,win)=>{
  await win.loadFile(path.join(root,'dist/index.html'));
  if(process.env.QA_HIDDEN!=='1')win.show();
  console.log(await win.webContents.executeJavaScript('('+exercise.toString()+')()'));
});
else start().catch(e=>{console.error(e);process.exitCode=1});

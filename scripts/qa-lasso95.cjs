const path=require('node:path');
const {launch,electronMain}=require('./qa-graphics83.cjs');
const root=path.resolve(process.env.QA_APP_ROOT||'.');
async function measure(){
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const frame=()=>new Promise(requestAnimationFrame);
  for(let i=0;i<300 && !document.querySelector('.layer-entry');i++)await wait(50);
  await wait(600);
  const c=document.querySelector('[data-drawing-canvas]');
  if(!c)throw Error('Missing canvas');
  document.body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'a',code:'KeyA'}));
  document.body.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,key:'a',code:'KeyA'}));
  await wait(300);
  const r=c.getBoundingClientRect(), x=r.x+r.width/2,y=r.y+r.height/2;
  const times=[];
  for(let n=0;n<8;n++){
    function dispatch(type,i){
      const a=i*Math.PI/512;
      c.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,button:type==='pointermove'?-1:0,
        buttons:type==='pointerup'?0:1,pointerType:'pen',pointerId:91,isPrimary:true,pressure:.65,
        clientX:x+(155+n*6)*Math.cos(a),clientY:y+120*Math.sin(a)}));
    }
    dispatch('pointerdown',0);if(n){await frame();await frame();}
    for(let i=1;i<1024;i++){dispatch('pointermove',i);if(n && i%128===0)await frame();}
    const t=performance.now();
    dispatch('pointerup',1024);
    const dispatchMs=performance.now()-t;
    await frame();await frame();
    const d=document.querySelector('[data-selection-outline] path')?.getAttribute('d');
    if(!d||d.length<80||d===window.priorPath)throw Error('Lasso did not produce a new contour '+n+' '+d?.length);
    window.priorPath=d;
    times.push([+dispatchMs.toFixed(2),+(performance.now()-t).toFixed(2)]);
  }
  return times;
}
if(process.versions.electron)electronMain(async(_,win)=>{
  await win.loadFile(path.join(root,'dist/index.html'));
  win.show();
  console.log('Lasso [dispatch, two frames] ms',JSON.stringify(await win.webContents.executeJavaScript('('+measure.toString()+')()')));
});
else launch(__filename).catch(e=>{console.error(e);process.exitCode=1});

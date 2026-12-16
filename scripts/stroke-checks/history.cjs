async function benchmarkHistory({ js, count, draw, pause, wc }) {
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
}

async function checkHistory({ wc, pause, ink, draw, js }) {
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
  console.log('History OK');
}

module.exports = { benchmarkHistory, checkHistory };

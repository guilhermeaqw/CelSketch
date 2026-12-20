module.exports=async function readProbe({run,wc,pause,js}){
  if(!process.argv.includes('--long')){
    for(let i=0;i<3;i++)await run('probe-'+i,600,600);
    return;
  }
  for(const [name,keyCode] of [['brush','B'],['eraser','E']]){
    wc.sendInputEvent({type:'keyDown',keyCode});
    wc.sendInputEvent({type:'keyUp',keyCode});
    await pause(200);
    const title=await js("document.querySelector('.tool-btn.active')?.title");
    if(!title?.startsWith(name==='brush'?'Pincel':'Borracha'))throw Error('Unexpected tool: '+title);
    await run(name,2500,2500,{compareEnds:true});
  }
};

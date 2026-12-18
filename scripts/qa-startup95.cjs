const path=require('node:path');
const {launch,electronMain}=require('./qa-graphics83.cjs');
const root=path.resolve(process.env.QA_APP_ROOT||'.');
async function measure(app,win){
  const wc=win.webContents;
  const samples=[];
  const collect=()=>{
    const editor=app.getAppMetrics().find(m=>m.pid===wc.getOSProcessId());
    if(editor)samples.push(Math.round(editor.memory.workingSetSize/1024));
  };
  const timer=setInterval(collect,100);
  try{
    await win.loadFile(path.join(root,'dist/index.html'),process.env.QA_LIBRARY?{query:{mode:'launcher'}}:{});
    const selector=process.env.QA_LIBRARY?'[data-welcome-new]':'[data-drawing-canvas]';
    await wc.executeJavaScript(`new Promise((resolve,reject)=>{
      const check=setInterval(()=>{if(document.querySelector('${selector}')){
        clearInterval(check);resolve(true)
      }},50);
      setTimeout(()=>{clearInterval(check);reject(Error("Missing startup target"))},25000)
    })`);
    await new Promise(r=>setTimeout(r,4000));
    collect();
    if(!samples.length)throw Error('No memory readings');
    console.log(JSON.stringify({mode:process.env.QA_LIBRARY?'launcher':'editor',peakMiB:Math.max(...samples),lastMiB:samples.at(-1)}));
  }finally{clearInterval(timer)}
}
if(process.versions.electron)electronMain(measure);
else (async()=>{
  for(const mode of ['1','']){
    process.env.QA_LIBRARY=mode;
    await launch(__filename);
    if(process.exitCode)break;
  }
})().catch(e=>{console.error(e);process.exitCode=1});

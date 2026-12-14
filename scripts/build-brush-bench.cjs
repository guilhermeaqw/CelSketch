// Isolated build. Never includes instrumentation in the shipping renderer.
require('vite').build({build:{outDir:'../bench-brush'},plugins:[{
  name:'brush-benchmark',
  transform(code,id){
    if(!id.endsWith('/store/useHarmonyStore.ts'))return;
    const presets=[...code.matchAll(/^\s+(\w+):\s*\{\s*size:\s*\d+,\s*minSize:/gm)].map(m=>m[1]);
    if(presets.length<14)throw Error('Preset list incomplete');
    return code+'\nwindow.benchStore=useHarmonyStore;window.benchPresets='+JSON.stringify(presets)+';';
  }
}]}).catch(e=>{console.error(e);process.exitCode=1});

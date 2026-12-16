const fs = require('node:fs');

async function fixtureBytes(fixture, stack){
  const bytes=fs.readFileSync(fixture);
  if(!stack)return bytes;
  const zip=await require('jszip').loadAsync(bytes);
  const p=JSON.parse(await zip.file('scene.json').async('string'));
  return buildStack(zip, p, stack);
}

// Selection counts include the base layer. Other benchmarks add to the full project.
async function selectionBytes(fixture, count) {
  const JSZip = require('jszip');
  const zip = fixture ? await JSZip.loadAsync(fs.readFileSync(fixture)) : new JSZip();
  const project = fixture ? JSON.parse(await zip.file('scene.json').async('string')) : {
    version: '2.0', name: 'Layer selection', width: 1920, height: 1080,
    fps: 24, totalFrames: 1, swatches: [], layers: []
  };
  return buildStack(zip, project, count - 1, true);
}

function buildStack(zip, p, stack, selection = false) {
  if(process.argv.includes('--post'))p.postProcess={enabled:true,bloomIntensity:0,bloomRadius:14,bloomThreshold:175,chromaticAberration:0,vignette:25,motionBlur:0,motionBlurAngle:0,filmGrain:0};
  const base=p.layers.find(l=>l.frames[1]?.[0]?.points?.length);
  const proof = process.argv.includes('--proof');
  const mark=proof || (selection && !base) ? {tool:'brush',preset:'sai_pen',color:'#236789',opacity:1,smoothing:0,minSizeRatio:1,smoothEdges:true} : base.frames[1][0];
  if (selection && !proof && p.layers.length) {
    const first = p.layers.find(layer => layer.type === 'drawing' && !layer.parentId);
    if (!first) throw Error('Selection fixture requires a top-level drawing layer');
    p.layers = [first];
    p.activeLayerId = first.id;
  } else if(proof || selection){
    p.layers=[{id:'background',name:'Background',type:'drawing',visible:true,locked:false,solo:false,opacity:1,frames:{1:[]}}];
    p.activeLayerId='background';
  }
  for(let i=0;i<stack;i++){
    const strokes=Array.from({length:3},(_,j)=>({...mark,id:'stress-'+i+'-'+j,size:4,points:
      Array.from({length:50},(_,k)=>({x:(.1+.75*((i*17+j*23)%100)/100+.002*k)*p.width,
        y:(.5+.39*Math.sin(i+j)+.04*Math.sin(k/9))*p.height,pressure:.6,elapsedMs:8*k}))}));
    p.layers.push({id:'stress-'+i,name:'Stress '+i,type:'drawing',visible:true,locked:false,solo:false,opacity:process.argv.includes('--proof') ? .1 : .65,frames:{1:strokes}});
  }
  zip.file('scene.json',JSON.stringify(p));
  return zip.generateAsync({type:'nodebuffer'});
}

module.exports = { fixtureBytes, selectionBytes };

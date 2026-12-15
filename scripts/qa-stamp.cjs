const {app,BrowserWindow}=require('electron');
const fs=require('fs');
async function check(inputs){
 const sequence=[];
 for(const name of ['10','2']){
  const c=document.createElement('canvas'); c.width=c.height=32;
  const ctx=c.getContext('2d');ctx.fillStyle=name==='2'?'red':'blue';ctx.fillRect(0,0,32,32);
  sequence.push(new File([await new Promise(r=>c.toBlob(r))],name+'.png',{type:'image/png'}))
 }
 const results=[];
 const extra=document.createElement('canvas');
 extra.width=extra.height=32;
 extra.getContext('2d').fillRect(0,0,32,32);
 const signal=[{kind:'time',wave:'triangle',frequency:2,amount:0.75}];
 for(const files of [sequence,...inputs.map(([name,type,data])=>[new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type})])]){
  const stamp={...await qa.importStamp(files),speed:1,spacing:80};
  if(new Set(stamp.frames).size<2)throw Error('Missing animation');
  const shared={...stamp,frames:[stamp.frames[0],extra.toDataURL()],durations:[80,120]};
  const layered={...stamp,weight:1,modulation:{x:signal},overlays:[
    {...shared,weight:0,weightCode:signal,modulation:{rotation:signal}},
    {...stamp,weight:0.4,modulation:{y:signal,aspect:signal}},
    {...shared,weight:1,weightCode:signal}
  ]};
  const strokes=[stamp,layered,layered].map(stamp=>({pressureMapping:{stamp}}));
  const expected=JSON.stringify(strokes);
  const bytes=await qa.packProjectToZip({layers:[{frames:{1:strokes}}]});
  if(JSON.stringify(strokes)!==expected)throw Error('Pack mutated shared frames');
  const zip=await qa.JSZip.loadAsync(bytes);
  const scene=JSON.parse(await zip.file('scene.json').async('string'));
  const refs=new Map();
  function verify(source,packed){
    source.frames.forEach((url,i)=>{
      const ref=packed.frames[i];
      if(!ref.startsWith('@asset:assets/')||!zip.file(ref.slice(7)))throw Error('Missing asset reference');
      if(refs.has(url)&&refs.get(url)!==ref)throw Error('Duplicate asset reference');
      refs.set(url,ref);
    });
    source.overlays?.forEach((overlay,i)=>verify(overlay,packed.overlays[i]));
  }
  strokes.forEach((s,i)=>verify(s.pressureMapping.stamp,scene.layers[0].frames[1][i].pressureMapping.stamp));
  const assets=zip.file(/^assets\//).length;
  if(assets!==refs.size)throw Error('Unexpected asset count');
  const project=await qa.unpackProjectPayload({bytes});
  if(JSON.stringify(project.layers[0].frames[1])!==expected)throw Error('Stamp roundtrip mismatch');
  results.push({file:files[0].name,frames:stamp.frames.length,overlays:layered.overlays.length,assets,bytes:bytes.length});
 }
 return results
}
app.whenReady().then(async()=>{
 const inputs=process.argv.slice(2).map(p=>[p,p.endsWith('.gif')?'image/gif':'video/mp4',fs.readFileSync(p,'base64')]);
 const code=require('esbuild').buildSync({stdin:{contents:"export {default as JSZip} from 'jszip';export {packProjectToZip,unpackProjectPayload} from './src/utils/projectCodec';export {importStamp} from './src/utils/importStamp'",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'iife',globalName:'qa'}).outputFiles[0].text;
 const w=new BrowserWindow({show:false});await w.loadFile(__filename);
 console.log(await w.webContents.executeJavaScript(code+'\n('+check+')('+JSON.stringify(inputs)+')'));
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})

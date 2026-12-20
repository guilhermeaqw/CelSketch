const byId=id=>document.getElementById(id);
async function releases(){
 const url='https://api.github.com/repos/guilhermeaqw/CelSketch/releases/latest';
 const response=await fetch(url,{signal:AbortSignal.timeout(5000)});
 if(!response.ok)return;
 const {tag_name:tag,assets}=await response.json();
 if(!/^v\d+\.\d+\.\d+$/.test(tag))return;
 const v=tag.slice(1);
 function file(id,name){
  const asset=assets.find(a=>a.name===name&&a.state==='uploaded'&&a.size>0);
  if(!asset)return false;
  byId(id).href='https://github.com/guilhermeaqw/CelSketch/releases/download/'+tag+'/'+name;
  return true;
 }
 if(file('win','CelSketch.Setup.'+v+'.exe')){
  byId('current').textContent=v;
  byId('winVersion').textContent=v+' · Instalador x64';
  byId('portable').hidden=!file('portable','CelSketch.'+v+'.exe');
 }
 if(file('linux','CelSketch-'+v+'-x86_64.AppImage'))byId('linuxVersion').textContent=v+' · AppImage x64';
}
releases().catch(()=>{});

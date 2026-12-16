const fs = require('node:fs');

const path = require('node:path');

async function checkUpdate({ profile, ipcMain, draw, pause, wc, js, load }) {
  const actions=[];
  let attempt=0;
  const saved=path.join(profile,'Retorno ação.celsketch');
  const marker=path.join(profile,'resume.json');
  ipcMain.handle('file:saveProject',(_,{content})=>{
    actions.push('save');
    attempt++;
    if(attempt===1)return {canceled:true};
    if(attempt===2)return {error:'Disco cheio'};
    fs.writeFileSync(saved,content);return {filePath:saved,canceled:false};
  });
  ipcMain.handle('launcher:openLauncher',(_,v)=>{actions.push(v);return {ok:true}});
  ipcMain.handle('window:confirmClose',(_,discard,file)=>{
    if(file!==(discard?undefined:saved))throw Error('Wrong resume project '+file);
    if(file)fs.writeFileSync(marker,JSON.stringify({file,version:'2.0.0',created:Date.now()}));
    actions.push(discard?'discard':'close');
  });
  await draw(1);
  await pause(200);
  wc.send('updater:statusChanged',{updateAvailable:true,latestVersion:'2.0.0',installMode:'installed'});
  await pause(200);
  for(let i=0;i<3;i++){
    await js("document.querySelector('[data-update-accept]').click()");
    await pause(600);
    if(i<2 && actions.length!==i+1)throw Error('Unexpected close '+actions);
  }
  if(actions.join()!=='save,save,save,2.0.0,close')throw Error(actions.join());
  if(await js("!!document.querySelector('[data-update-discard]')"))throw Error('Unexpected discard');
  await draw(2);
  await pause(200);
  for(const confirm of [false,true]){
    await js("document.querySelector('[data-update-discard]').click()");
    await pause(150);
    if(!await js("document.activeElement.textContent.trim()==='Cancelar'"))throw Error('Unsafe initial focus');
    await js(confirm?"document.querySelector('[data-confirm-discard]').click()":"document.activeElement.click()");
    await pause(300);
    if(actions.length!==(confirm?7:5))throw Error(actions.join());
  }
  if(actions.slice(-2).join()!=='2.0.0,discard')throw Error(actions.join());
  const {consumeResume}=require('../../dist-electron/updateResume.js');
  ipcMain.removeHandler('file:getLaunchFile');
  ipcMain.handle('file:getLaunchFile',()=>consumeResume(marker,'2.0.0',null));
  ipcMain.handle('file:openProjectByPath',(_,{filePath})=>{
    if(filePath!==saved)throw Error('Unexpected file');
    return {filePath,bytes:fs.readFileSync(saved)};
  });
  await js("localStorage.removeItem('celsketch_recent_projects')");
  await load();
  const reopened=async()=>await js("JSON.parse(localStorage.getItem('celsketch_recent_projects')||'[]')[0]")===saved &&
    await js("!!document.querySelector('[data-drawing-canvas]')");
  for(let i=0;i<60 && !await reopened();i++)await pause(100);
  if(!await reopened())throw Error('Project did not reopen');
  console.log('Save, discard and saved project reload OK');
}

module.exports = { checkUpdate };

const {app,BrowserWindow,ipcMain,Menu}=require('electron');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const root=path.resolve(__dirname,'..');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-demo-')));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let win, done=false, generation=0;
const version=()=>done?'1.26.2':'1.26.1';
const show=()=>win.loadFile(path.join(root,'dist/index.html'),{query:{mode:'launcher'}});
ipcMain.handle('app:getInfo',()=>({version:version(),installMode:'installed',editorOpen:false,platform:process.platform}));
ipcMain.handle('launcher:getPrefs',()=>({autoLaunchIfUpToDate:false}));
ipcMain.handle('updater:getLastCheck',()=>null);
ipcMain.handle('updater:check',async()=>{await delay(600);return {currentVersion:version(),latestVersion:'1.26.2',updateAvailable:!done,installMode:'installed',assetName:'demo.asar',assetSize:2000000,assetUrl:'https://example.invalid/demo.asar'}});
ipcMain.handle('updater:cancelDownload',()=>{generation++});
ipcMain.handle('updater:download',async e=>{
 const token=++generation;
 for(let i=0;i<=100;i++){
  await delay(120);
  if(token!==generation||e.sender.isDestroyed())return {canceled:true};
  e.sender.send('updater:progress',{stage:i===100?'verifying':'downloading',percent:i,totalBytes:2000000,downloadedBytes:20000*i,speedBytesPerSec:166667});
 }
 await delay(1200);
 return {ok:true,filePath:'demo.asar'};
});
ipcMain.handle('updater:install',()=>{
 const token=generation;
 setTimeout(async()=>{if(token!==generation||win.isDestroyed())return;done=true;win.hide();await show();win.show()},1800);
 return {ok:true};
});
app.whenReady().then(async()=>{
 win=new BrowserWindow({width:1100,height:730,webPreferences:{preload:path.join(root,'dist-electron/preload.js'),contextIsolation:true,nodeIntegration:false}});
 win.setMenu(Menu.buildFromTemplate([{label:'Simulação de atualização    •    Repetir (F5)',accelerator:'F5',click:()=>{generation++;done=false;show()}}]));
 win.on('closed',()=>app.quit());
 await show();win.show();win.focus();
});

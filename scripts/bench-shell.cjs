function registerBenchmarkShell(ipcMain, version) {
  for(const [key,value] of Object.entries({
    'file:getLaunchFile':null,'file:listRecoveries':[],'file:checkRecovery':{exists:false},
    'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
    'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},
    'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
    'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Segoe UI','Arial'],
    'monitor:sample':{cpu:1,gpu:1,ram:100,totalRam:8192,availableRam:4096,accelerated:true},'ref:setBoardState':{ok:true},'ref:getBoardState':null,'ref:listRecentProjects':[],'file:autoSave':{ok:true}
  })) ipcMain.handle(key,()=>value);
}

module.exports = { registerBenchmarkShell };

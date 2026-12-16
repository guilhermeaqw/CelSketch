// node_modules/.bin/electron scripts/recording-copy.electron.test.cjs
// Only the recording module is loaded. Real Chromium storage, isolated Zustand store.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const ts=require('typescript');
const dir=process.env.CELSKETCH_TEST_PROFILE||fs.mkdtempSync(path.join(os.tmpdir(),'qa-rec-save-as-'));
for(const name of ['userData','sessionData'])app.setPath(name,dir);
const html=path.join(dir,'test.html');
fs.writeFileSync(html,'<!doctype html><title>REC</title>');
const source=fs.readFileSync(path.resolve(__dirname,'../src/store/recordings.ts'),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020
}}).outputText;
const vanilla=fs.readFileSync(require.resolve('zustand/vanilla'),'utf8');

async function exercise(rec,createStore,mode){
  function check(value,label){if(!value)throw Error(mode+' / '+label)}
  const store=createStore(()=>({activeSceneId:'a',projectPath:null,openScenes:[{id:'a',path:null}]}));
  const api=rec(store);
  const key=p=>'celsketch.rec.v1:'+p;
  const get=p=>localStorage.getItem(key(p));
  const change=(id,path)=>store.setState({activeSceneId:id,projectPath:path,openScenes:[{id,path}]});
  const contents=async()=>{
    const r=await api.openReel();
    return Promise.all(Array.from({length:r.length},async(_,i)=>(await r.get(i)).text()));
  };
  const alerts=[];
  window.alert=msg=>alerts.push(msg);
  const stop=api.watchRecordings();
  change('a','A');
  store.setState({timelapseRecording:true});
  const append=text=>api.appendFrame(api.currentReel(),new Blob([text]));
  await append('first');await append('second');
  const original=get('A');
  if(mode!=='success'){
    change('b','B');await append('existing');
    store.setState({timelapseRecording:true});
    change('a','A');
  }
  const before=get('B');
  let writes=0,early=false,committed=false,aborted=false;
  // Register before the module's oncomplete, which resumes async work in a microtask.
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function(...args) {
    const tx = transaction.apply(this, args);
    if (args[1] === 'readwrite') {
      IDBDatabase.prototype.transaction = transaction;
      tx.addEventListener('complete', () => { committed = true; });
      tx.addEventListener('abort', () => { aborted = true; });
    }
    return tx;
  };
  const add=IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add=function(...args){
    ++writes;
    if(mode==='quota'&&writes===2)throw new DOMException('Full','QuotaExceededError');
    return add.apply(this,args);
  };
  const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){
    if(k===key('B')){
      if(!committed)early=new Error().stack;
      if(mode==='link')throw new DOMException('Full','QuotaExceededError');
    }
    return set.call(this,k,v);
  };
  change('a','B');
  store.setState({timelapseRecording:false});
  check(get('B')===before&&!early,'destination published before commit');
  await api.flushRecording();
  check(!early&&writes===2,'copy order '+JSON.stringify({early,writes,alerts,committed,aborted}));
  check(mode==='quota'?aborted&&!committed:committed,'transaction outcome');
  IDBObjectStore.prototype.add=add;
  Storage.prototype.setItem=set;
  check(get('A')===original,'source link changed');
  if(mode==='success'){
    check(!alerts.length&&get('B')!==original&&JSON.parse(get('B')).enabled===false,'new link');
    await append('third');
  }else{
    check(alerts.length===1&&get('B')===before,'failure overwrote existing destination');
    check((await contents()).join()==='existing','active destination after failure');
  }
  stop();
  return true;
}

async function run(){
  const win=new BrowserWindow({show:false,webPreferences:{partition:'rec-save-as',sandbox:true}});
  for(const mode of ['quota','link','success']){
    const wc=win.webContents;
    const load=async code=>{
      await win.loadFile(html);
      return wc.executeJavaScript(`(async()=>{
        const exports={};
        ${vanilla}
        function rec(store){
          const exports={},require=()=>({useHarmonyStore:store});
          ${js}
          return exports;
        }
        ${code}
      })()`);
    };
    await load(`localStorage.clear();return (${exercise})(rec,exports.createStore,'${mode}')`);
    for(const name of ['A','B']){
      const actual=await load(`
        const store=exports.createStore(()=>({activeSceneId:'reopen',projectPath:'${name}',openScenes:[]}));
        const api=rec(store);api.watchRecordings();
        const r=await api.openReel();
        return Promise.all(Array.from({length:r.length},async(_,i)=>(await r.get(i)).text()));
      `);
      require('node:assert/strict').deepEqual(actual,name==='A'?['first','second']:
        mode==='success'?['first','second','third']:['existing']);
    }
    console.log('PASS',mode,'reopened A and B');
  }
}
setTimeout(()=>app.exit(2),20000);
app.whenReady().then(run).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)});

const assert=require('node:assert/strict');
module.exports=async(js,until,ipc)=>{
  let batch;
  ipc.handle('file:createBatch',(_,files)=>{
    batch=files;
    return {paths:files.map(f=>'C:/QA/'+f.name+'.celsketch'),error:''};
  });
  try{
    await js("document.querySelector('[data-welcome-new]').click()");
    await until(()=>js("!!document.querySelector('.batch-names textarea')"),'batch names');
    const dims=await js("[...document.querySelectorAll('[data-new-project-width],[data-new-project-height]')].map(n=>Number(n.value))");
    await js(`(async()=>{
      const q=s=>document.querySelector(s), field=q('.batch-names textarea');
      async function fill(text){
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,text);
        field.dispatchEvent(new Event('input',{bubbles:true}));
        await new Promise(r=>setTimeout(r,60));
      }
      await fill('Lua\\nlua');
      if(!q('[data-new-project-create]').disabled)throw Error('duplicate');
      await fill('Lua\\n\\nSol');
      if(q('[data-new-project-create]').textContent!=='Criar 2 projetos')throw Error('count');
      q('[data-new-project-create]').click();
    })()`);
    await until(()=>js("!document.querySelector('.batch-names') && document.querySelectorAll('.studio-card').length===3"),'saved batch');
    assert.deepEqual(batch.map(f=>f.name),['Lua','Sol']);
    for(const file of batch){
      const archive=await require('jszip').loadAsync(file.bytes);
      const scene=JSON.parse(await archive.file('scene.json').async('string'));
      assert.equal(scene.name,file.name);
      assert.deepEqual([scene.width,scene.height],dims);
      assert.equal(scene.layers.length,1);
      assert.equal(scene.layers[0].background,true);
      assert.equal(scene.layerPaper,true);
    }
    await js(`(()=>{
      const key='celsketch_library_v1',data=JSON.parse(localStorage.getItem(key));
      for(const n of ['Lua','Sol'])delete data.projects['C:/QA/'+n+'.celsketch'];
      localStorage.setItem(key,JSON.stringify(data));
      window.dispatchEvent(new StorageEvent('storage',{key}));
    })()`);
  }finally{ipc.removeHandler('file:createBatch')}
};

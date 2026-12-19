const assert = require('node:assert/strict');

module.exports = async function imageDrops(win,actions,until,root){
  const path=require('node:path');
  const js=code=>win.webContents.executeJavaScript(code);
  const name='drop-'+Date.now(), id=win.webContents.id;
  actions.delete(id);

  async function drop(selector,filename){
    const canvas=document.createElement('canvas'), dataTransfer=new DataTransfer();
    canvas.width=320; canvas.height=180;
    canvas.getContext('2d').fillRect(0,0,60,60);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    dataTransfer.items.add(new File([blob],filename+'.png',{type:'image/png'}));
    const target=document.querySelector(selector);
    const rect=target.getBoundingClientRect();
    for(const type of ['dragover','drop']) {
      const event=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,
        clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2});
      if(target.dispatchEvent(event)) throw Error('Unhandled '+type+' on '+selector);
    }
    return canvas.toDataURL();
  }
  const send=(selector,title)=>js('('+drop+')('+JSON.stringify(selector)+','+JSON.stringify(title)+')');
  const imageDataUrl=await send('.studio-gallery',name);
  const action=await until(()=>actions.get(id),'launcher:launchEditor PNG');
  assert.deepEqual([action.width,action.height,action.name,action.imageDataUrl],[320,180,name,imageDataUrl]);

  await win.loadFile(path.join(root,'dist','index.html'),{query:{libraryAction:'1'}});
  const count=selector=>js('document.querySelectorAll('+JSON.stringify(selector)+').length');
  await until(()=>js("!!document.querySelector('[data-drawing-canvas]') && document.querySelectorAll('.layer-entry').length===2"),'image scene');
  const scenes=await count('.scene-name');
  assert.ok(scenes>0);
  await send('[data-drawing-canvas]','CamadaTeste');
  await until(async()=>await count('.layer-entry')===3,'new image layer');
  assert.equal(await count('.scene-name'),scenes);
  await send('.scene-strip','CenaTeste');
  await until(async()=>await count('.scene-name')===scenes+1,'new tab from drop');
  assert.equal(await count('.layer-entry'),2);
};

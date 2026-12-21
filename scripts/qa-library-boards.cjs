module.exports=async function boards(js){
  await js(`(async()=>{
    const q=s=>document.querySelector(s),wait=()=>new Promise(r=>setTimeout(r,100));
    q('.board-create button').click();await wait();
    q('.board-create div button:last-child').click();await wait();
    const destination=q('.board-drawer select');
    if(document.querySelectorAll('.board-drawer select').length!==1||destination.value!=='')throw Error('single destination');
    for(const group of ['Projetos','Pastas']){
      destination.value=destination.querySelector('optgroup[label="'+group+'"] option').value;
      destination.dispatchEvent(new Event('change',{bubbles:true}));await wait();
      if(!!q('.board-badges button')!==(group==='Projetos'))throw Error('board destination '+group);
    }
    const input=q('.board-drawer form input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Sketch');
    input.dispatchEvent(new Event('input',{bubbles:true}));await wait();
    q('.board-drawer form button').click();await wait();
    q('.board-drawer input[type=checkbox]').click();await wait();
    q('.board-drawer header button').click();await wait();
    const dataTransfer=new DataTransfer();
    q('.board-row').dispatchEvent(new DragEvent('dragstart',{dataTransfer,bubbles:true}));
    q('.studio-card').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
    await wait();
    if(q('[title="Cliente X"][data-library-folder] .board-progress')?.textContent!=='100%')throw Error('board progress');
    q('.board-badges button').click();await wait();
    if(!q('.board-drawer input[type=checkbox]').checked)throw Error('task state');
    q('.board-drawer header button').click();await wait();
    q('[data-library-folder][title="Cliente X"]').click();await wait();
    q('[title="Editar pasta e cobrança"]').click();await wait();
    q('.client-dialog input[name=work]').click();await wait();
    q('.client-dialog input[name=rate]').value='15';
    q('.client-dialog select[name=currency]').value='USD';
    q('.client-dialog button[type=submit]').click();await wait();
    if(!q('.commission-summary summary').textContent.includes('15,00'))throw Error('commission rate');
    q('.commission-summary summary').click();await wait();
    q('.commission-price').click();await wait();
    q('.commission-row input[name=price]').value='22.50';
    q('.commission-row button[type=submit]').click();await wait();
    if(!q('.commission-summary summary b').textContent.includes('22,50'))throw Error('custom price');
    q('[title="Usar o preço da pasta"]').click();await wait();
    if(!q('.commission-price').textContent.includes('15,00'))throw Error('default price');
    q('.commission-summary input').click();await wait();
    if(!q('.commission-summary summary span').textContent.includes('1/1'))throw Error('commission completion');
  })()`);
};

module.exports.covers=async function(js,load,until){
  await js(`localStorage.setItem('celsketch_library_v1',JSON.stringify({clients:[],projects:
    Object.fromEntries(Array.from({length:10},(_,i)=>['C:/QA/cover'+i+'.celsketch','']))}))`);
  await load();
  await until(()=>js("document.querySelectorAll('.studio-card').length>=10"),'cover cards');
  await js("document.querySelector('.studio-card:last-child').scrollIntoView()");
  await until(()=>js("document.querySelector('.studio-card:last-child .studio-preview img')?.naturalWidth>0"),'cover without hover');
};

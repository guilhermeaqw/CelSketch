module.exports=async function boards(js){
  await js(`(async()=>{
    const q=s=>document.querySelector(s),wait=()=>new Promise(r=>setTimeout(r,100));
    q('.board-create button').click();await wait();
    q('.board-create div button:last-child').click();await wait();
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
  })()`);
};

import {useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {type ProfileEdit,useLayoutStore} from '../store/panelLayout';
import './LayoutDialog.css';

export function LayoutDialog({operation,close}:{operation:ProfileEdit;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const name=useLayoutStore(s=>s.profiles.find(p=>p.id===s.active)?.name);
  const [error,setError]=useState('');
  const remove=operation==='delete';
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector('input')?.select();
    return ()=>el.close();
  },[]);
  return createPortal(<dialog ref={dialog} className="layout-dialog no-drag" aria-labelledby="layout-title" onCancel={close}>
    <form onSubmit={e=>{
      e.preventDefault();
      const result=useLayoutStore.getState().edit(operation,String(new FormData(e.currentTarget).get('name')??''));
      if(result)setError(result);
      else close();
    }}>
      <h2 id="layout-title">{remove?'Excluir layout?':operation==='create'?'Criar novo layout':'Renomear layout'}</h2>
      {remove?<p>O layout “{name}” será excluído. Seus projetos serão mantidos.</p>:
        <label>Nome do layout
          <input data-layout-name name="name" autoComplete="off" required maxLength={48}
            defaultValue={operation==='rename'?name:''} placeholder="Meu layout" onChange={()=>setError('')}/>
        </label>}
      {operation==='create'&&<p>Salva a disposição atual. As próximas mudanças serão salvas automaticamente neste layout.</p>}
      {error&&<p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={close}>Cancelar</button>
        <button type="submit" data-remove={remove}>{remove?'Excluir':operation==='create'?'Criar layout':'Salvar'}</button>
      </footer>
    </form>
  </dialog>,document.body);
}

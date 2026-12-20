const links=document.querySelectorAll('.switch a');
function show(){
 const current=Array.from(links).find(a=>a.hash===location.hash)||links[0];
 for(const link of links){
  const active=link===current;
  document.getElementById(link.hash.slice(1)).hidden=!active;
  if(active)link.setAttribute('aria-current','true');
  else link.removeAttribute('aria-current');
 }
 document.getElementById('beta').classList.add('ready');
}
for(const link of links)link.addEventListener('click',event=>{
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 if(location.hash!==link.hash)history.pushState(null,'',link.hash);
 show();
});
window.addEventListener('popstate',show);
window.addEventListener('hashchange',show);
show();

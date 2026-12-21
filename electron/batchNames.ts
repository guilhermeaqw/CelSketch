export function batchNames(lines:string){
  const names=lines.split(/\r?\n/).map(n=>n.trim().replace(/\.celsketch$/i,'').trim()).filter(Boolean);
  const seen=new Set<string>();
  for(const name of names){
    const key=name.normalize('NFC').toLowerCase();
    if(seen.has(key))return {names,error:'Nome repetido: '+name};
    if(name.length>220||/[<>:"/\\|?*\x00-\x1f]|\.$/.test(name)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
      return {names,error:'Nome inválido: '+name};
    seen.add(key);
  }
  return {names,error:''};
}

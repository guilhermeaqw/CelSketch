// The visible tip and its paint share the same distance along each path.
(() => {
  const svg = document.querySelector('.painting');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const emblem = svg.querySelector('[mask]');
  const brush = svg.querySelector('#brush');
  const tip = svg.querySelector('#tip');
  const paths = ['paint-pass','front-arc','back-arc'].map(id=>svg.querySelector('#'+id));
  const lengths = paths.map(path=>path.getTotalLength());
  let frame;
  const finish = () => {
    cancelAnimationFrame(frame);
    reduced.removeEventListener('change',finish);
    window.removeEventListener('pagehide',finish);
    brush.setAttribute('opacity','0');
    emblem.removeAttribute('mask');
    for(const path of paths){ path.style.strokeDasharray='none';path.style.visibility=''; }
  };
  if(reduced.matches || !svg.getClientRects().length) return finish();

  const ease = t=>t*t*(3-2*t);
  const clamp = t=>Math.min(1,Math.max(0,t));
  const point = (index,t)=>paths[index].getPointAtLength(lengths[index]*t);
  function reveal(i,t){
    paths[i].style.visibility=t>0?'':'hidden';
    paths[i].style.strokeDasharray=(lengths[i]*t)+' '+(lengths[i]+2);
  }
  let start;
  function paint(now){
    start??=now;
    const time=now-start;
    if(time>=3100) return finish();
    let p,angle=-46;
    if(time<1630){
      const t=clamp((time-140)/1490);
      const fraction=.45*t+.55*ease(t);
      p=point(0,fraction);
      reveal(0,fraction);
      angle+=Math.sin(fraction*9*Math.PI)*7;
    }else if(time<1870){
      emblem.removeAttribute('mask');
      const t=ease((time-1630)/240);
      const a=point(0,1),b=point(1,0);
      p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t-36*Math.sin(t*Math.PI)};
    }else{
      const t=ease(clamp((time-1870)/1120))*2;
      reveal(1,Math.min(t,1));
      reveal(2,Math.max(t-1,0));
      p=t<1?point(1,t):point(2,t-1);
      angle-=18*Math.sin(t*Math.PI/2);
      tip.style.fill='hsl('+(188+110*clamp(p.x/500))+' 95% 75%)';
      if(t>1 && brush.nextElementSibling!==emblem.parentNode)svg.insertBefore(brush,emblem.parentNode);
    }
    brush.setAttribute('opacity',String(clamp(time/145)*clamp((3100-time)/180)));
    brush.setAttribute('transform','translate('+p.x+' '+p.y+') rotate('+angle+')');
    frame=requestAnimationFrame(paint);
  }
  for(const i of [0,1,2])reveal(i,0);
  reduced.addEventListener('change',finish);
  window.addEventListener('pagehide',finish);
  frame=requestAnimationFrame(paint);
})();

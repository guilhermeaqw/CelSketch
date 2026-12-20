// The visible tip and its paint share the same distance along each path.
(() => {
  const svg = document.querySelector('.painting');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const emblem = svg.querySelector('[mask]');
  const brush = svg.querySelector('#brush');
  const tip = svg.querySelector('#tip');
  const paths = ['paint-pass','front-arc','back-arc'].map(id=>svg.querySelector('#'+id));
  const lengths = paths.map(path=>path.getTotalLength());
  const tool=svg.querySelector('#transform-tool');
  const box=tool.querySelector('#selection');
  const handles=tool.querySelectorAll('#bounds g rect');
  const cursor=tool.querySelector('#pointer');
  const click=tool.querySelector('#click');
  const initial=.78;
  function resize(scale){
    emblem.parentNode.setAttribute('transform','translate(250 250) scale('+scale+') translate(-250 -250)');
  }
  let frame;
  const finish = () => {
    cancelAnimationFrame(frame);
    reduced.removeEventListener('change',finish);
    window.removeEventListener('pagehide',finish);
    brush.setAttribute('opacity','0');
    tool.setAttribute('opacity','0');
    emblem.parentNode.removeAttribute('transform');
    emblem.removeAttribute('mask');
    for(const path of paths){ path.style.strokeDasharray='none';path.style.visibility=''; }
  };
  if(reduced.matches || !svg.getClientRects().length) return finish();

  const ease = t=>t*t*(3-2*t);
  const clamp = t=>Math.min(1,Math.max(0,t));
  const point = (index,t)=>paths[index].getPointAtLength(lengths[index]*t);
  function paintPoint(t){
    const p=point(0,t);
    return {x:250+(p.x-250)*initial,y:250+(p.y-250)*initial};
  }
  function reveal(i,t){
    paths[i].style.visibility=t>0?'':'hidden';
    paths[i].style.strokeDasharray=(lengths[i]*t)+' '+(lengths[i]+2);
  }
  // The box follows the tilted artwork. Keep handles and cursor at a constant size.
  function transform(ms){
    const grab=ease(clamp(ms/260));
    const pull=ease(clamp((ms-350)/580));
    const settle=ease(clamp((ms-930)/210));
    const scale=initial+(.25*pull)-(.03*settle);
    resize(scale);
    const radius=130*scale+6;
    const edge=250-radius;
    box.setAttribute('x',edge);
    box.setAttribute('y',edge);
    box.setAttribute('width',radius*2);
    box.setAttribute('height',radius*2);
    handles.forEach((h,i)=>{
      const index=i<4?i:i+1;
      h.setAttribute('x',edge+index%3*radius-5);
      h.setAttribute('y',edge+Math.floor(index/3)*radius-5);
    });
    const angle=Math.PI/15;
    const x=250+radius*(Math.cos(angle)-Math.sin(angle));
    const y=250+radius*(Math.cos(angle)+Math.sin(angle));
    const press=clamp((ms-245)/90)*clamp((1210-ms)/90);
    const lift=ease(clamp((ms-1180)/230));
    cursor.setAttribute('transform','translate('+(x+45*(1-grab)+18*lift)+' '+(y+12*(1-grab)-10*lift)+') scale('+(1-.13*press)+')');
    click.setAttribute('r',17);
    click.setAttribute('opacity',.38*press);
    tool.setAttribute('opacity',clamp(ms/145)*clamp((1410-ms)/200));
  }
  let start;
  function paint(now){
    start??=now;
    const time=now-start;
    if(time>=4510) return finish();
    if(time>=3100){
      brush.setAttribute('opacity','0');
      if(emblem.hasAttribute('mask')) emblem.removeAttribute('mask');
      if(paths[2].style.strokeDasharray!=='none'){
        for(const path of paths){path.style.strokeDasharray='none';path.style.visibility='';}
      }
      transform(time-3100);
      frame=requestAnimationFrame(paint);
      return;
    }
    let p,angle=-46;
    if(time<1630){
      const t=clamp((time-140)/1490);
      const fraction=.45*t+.55*ease(t);
      p=paintPoint(fraction);
      reveal(0,fraction);
      angle+=Math.sin(fraction*9*Math.PI)*7;
    }else if(time<1870){
      emblem.removeAttribute('mask');
      const t=ease((time-1630)/240);
      const a=paintPoint(1),b=point(1,0);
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
  resize(initial);
  for(const i of [0,1,2])reveal(i,0);
  reduced.addEventListener('change',finish);
  window.addEventListener('pagehide',finish);
  frame=requestAnimationFrame(paint);
})();

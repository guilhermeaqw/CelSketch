export function timelapsePlan(length:number, seconds:number){
  const duration=Math.max(.1,seconds);
  const last=length-1;
  const intro=last ? Math.min(.8,duration*.12) : 0;
  const fade=last ? Math.min(.5,duration*.1) : 0;
  const hold=last ? Math.min(1.5,duration*.18) : 0;
  const start=intro+fade;
  const end=duration-hold;
  const steps=last ? Math.max(1,Math.round(fade*60)) : 0;
  // The last capture gets its own hold instead of a second identical packet.
  const body=Math.min(last,Math.max(1,Math.floor((end-start)*60)));
  const count=last ? steps+body+2 : 1;

  function sample(slot:number){
    if(slot===0)return {index:last,opacity:0,time:0,span:last?intro:duration};
    if(slot<=steps){
      const t=slot/(steps+1);
      return {index:0,opacity:1-t*t*(3-2*t),time:intro+(slot-1)*fade/steps,span:fade/steps};
    }
    if(slot===count-1)return {index:last,opacity:0,time:end,span:hold};
    const i=slot-steps-1;
    const span=(end-start)/body;
    return {index:Math.floor(i*last/body),opacity:0,time:start+i*span,span};
  }
  function preview(fraction:number){
    const t=fraction*duration;
    if(!last || t<intro)return sample(0);
    if(t<start)return sample(Math.min(steps,1+Math.floor((t-intro)*steps/fade)));
    if(t>=end)return sample(count-1);
    return sample(Math.min(count-2,steps+1+Math.floor((t-start)*body/(end-start))));
  }
  return {count,sample,preview};
}

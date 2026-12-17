// Replay the displayed frame without the regional clip, including paper and
// overlays. Enable only for pixel tests: readback distorts the frame timings.
module.exports = function mirrorStage() {
  const stats = window.stageComparison = { frames:0, max:0, outside:0 };
  const proto = CanvasRenderingContext2D.prototype;
  let target, full, depth;
  const buf = document.createElement('canvas');
  const reader = document.createElement('canvas');
  const read = reader.getContext('2d',{willReadFrequently:true});
  function pixels(c){
    read.drawImage(c,0,0);
    return read.getImageData(0,0,c.width,c.height).data;
  }
  function compare(){
    const a=pixels(target.canvas), b=pixels(buf);
    for(let i=0;i<a.length;i++){
      const delta=Math.abs(a[i]-b[i]);
      if(delta>2)stats.outside++;
      if(delta>stats.max)stats.max=delta;
    }
    stats.frames++;
    target=undefined;
  }
  for(const key of Object.getOwnPropertyNames(proto)){
    if(key==='constructor')continue;
    const desc=Object.getOwnPropertyDescriptor(proto,key);
    if(desc.set && desc.configurable){
      const set=desc.set;
      Object.defineProperty(proto,key,{...desc,set(v){
        if(this===target)set.call(full,v);
        set.call(this,v);
      }});
    }
    const run=desc.value;
    if(typeof run!=='function'||!desc.writable)continue;
    proto[key]=function(...args){
      if(!target && key==='clip' && args[0] instanceof Path2D && this.canvas.hasAttribute('data-drawing-canvas')){
        target=this;
        if(buf.width!==this.canvas.width || buf.height!==this.canvas.height){
          reader.width=buf.width=this.canvas.width;
          reader.height=buf.height=this.canvas.height;
        }
        full=buf.getContext('2d',{alpha:false});
        full.save();
        depth=1;
      }else if(this===target){
        if(key==='save')depth++;
        if(key==='restore')depth--;
        run.apply(full,args);
      }
      const result=run.apply(this,args);
      if(this===target && !depth)compare();
      return result;
    };
  }
};

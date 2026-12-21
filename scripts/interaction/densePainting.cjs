// Keep the active layer clear so the eraser can restore the exact background.
// Every underlying layer crosses the brush path, including the mask source.
module.exports = (scene,width) => {
  const height=width*9/16;
  Object.assign(scene,{width,height,name:'Dense painting'});
  scene.layers.forEach((layer,i)=>{
    // The empty background has no template. Without a tool the renderer
    // silently skips all marks on the very layer used for the pen probe.
    const template=layer.frames[1][0] ?? {tool:'brush',preset:'sai_pen',minSizeRatio:1,smoothing:0,smoothEdges:true};
    layer.frames[1]=Array.from({length:i ? 48 : 3},(_,j)=>({
      ...template,id:'dense-'+i+'-'+j, size:Math.round(width/55),
      color:['#89b6cf','#dfaa85','#af95ce'][i%3],opacity:.75,
      points:Array.from({length:81},(_,k)=>{
        const t=k/80;
        return {x:width*(.05+.9*t),y:height*(i ? .5+.39*Math.sin((t-.5)*(3+j%5)+i*.013+j*.007) : .08+j*.03),
          pressure:.65+.25*Math.sin(k*.2),elapsedMs:k*8};
      })
    }));
  });
  scene.layers[3].maskLayerId=scene.layers[4].id;
  scene.layers[6].clippingMask=true;
  scene.layers[8].blendMode='multiply';
  scene.layers[9].blendMode='overlay';
  scene.activeLayerId=scene.layers[0].id;
};

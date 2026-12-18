type Runs = ReadonlyMap<number, {left:number; right:number}>;
export const liveTiles = { count:0, total:0, partial:false, time:0, unique:0, frames:0, full:0, scene:'' };
let lastId:string|undefined;
let columns=0;
let used=new Uint8Array();
let pending:Runs|undefined;
let tileCount=0;

export function startPaint() { pending=undefined; }
export function markClip(rows:Runs, count:number) {
  pending=rows;
  tileCount=count;
}

// Count completed onscreen draft passes only. A full redraw is not a tiled
// pass and must never turn the first frame into 100% tile coverage.
export function finishPaint(canvas:HTMLCanvasElement, id:string, scene:string) {
  const width=Math.ceil(canvas.width/64);
  const total=width*Math.ceil(canvas.height/64);
  const stats=liveTiles;
  if(lastId!==id || stats.scene!==scene || total!==stats.total || width!==columns) {
    lastId=id;
    columns=width;
    stats.scene=scene;
    stats.total=total;
    stats.frames=stats.full=stats.unique=0;
    if(used.length!==total)used=new Uint8Array(total);
    else used.fill(0);
  }
  stats.frames++;
  stats.time=performance.now();
  stats.partial=!!pending;
  stats.count=pending ? tileCount : 0;
  if(!pending){stats.full++;return;}
  for(const [row,{left,right}] of pending){
    const offset=row*columns;
    for(let i=offset+left;i<offset+right;i++){
      if(!used[i]){used[i]=1;stats.unique++;}
    }
  }
  pending=undefined;
}

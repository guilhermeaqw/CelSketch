import { dropHint, names, type Drop, type Panel } from '../store/panelDock';

export type PanelDrag = Drop & { id:Panel };

const clamp = (v:number,max:number,min=0) => Math.max(min,Math.min(v,max));

// Rendered only while a panel is being dragged: a placeholder marking the
// exact destination (column, insertion half or tab group), an outline of
// the panel following the cursor, and a hint naming the outcome.
export function PanelDragPreview({drag}:{drag:PanelDrag}) {
  const hint = dropHint(drag,drag.id);
  const insertClass = drag.kind==='insert'
    ? ' insert-'+(drag.side==='bottom'?'col':'row')+'-'+drag.position : '';
  return <>
    {drag.kind!=='float' && <div aria-hidden
      className={'panel-zone zone-'+drag.kind+insertClass}
      data-label={drag.kind==='insert'?undefined:hint}
      style={drag.zone}/>}
    <div aria-hidden className={'panel-ghost'+(drag.kind==='float'?' ghost-float':'')}
      style={{
        width:drag.ghost.width,height:drag.ghost.height,
        transform:'translate('+drag.ghost.left+'px,'+drag.ghost.top+'px)',
      }}>
      <span>{names[drag.id]}</span>
    </div>
    <div className="panel-preview" style={{
      left:clamp(drag.x+12,innerWidth-160),
      top:clamp(drag.y+12,innerHeight-40),
    }}>{hint}</div>
  </>;
}

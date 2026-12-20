import { Checklist } from './BoardTools';
import { RefGifCard, type GifCardProps } from './RefGifCard';
import { RefVideoCard } from './RefVideoCard';
import { getNoteStyle, type RefItem } from './types';

interface ContentProps extends GifCardProps {
  boardZoom: number;
  isEditingText: boolean;
  setItems: React.Dispatch<React.SetStateAction<RefItem[]>>;
  onFinishEditing: () => void;
}

export function RefItemContent({
  item, isSelected, dropperMode, onSampleColor, stepSignal, togglePlaySignal,
  boardZoom, isEditingText, setItems, onFinishEditing
}: ContentProps) {
  const noteTheme = getNoteStyle(item.noteColor);
  return (
    <>
      {item.kind==='checklist'&&<Checklist item={item} change={next=>setItems(p=>p.map(it=>it.id===item.id?next:it))}/>}
      {item.kind==='drawing'&&<svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none" style={{transform:item.flipX?'scaleX(-1)':undefined}}>
        <path d={item.ink} fill="none" stroke="#ff8368" strokeWidth={3*boardZoom} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>}
      {Array.isArray(item.marks) && item.marks.length>0 && (
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"
          style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',zIndex:1,
            transform:item.flipX?'scaleX(-1)':undefined}}>
          {item.marks.map((path,i)=>Array.isArray(path)&&<path key={i} d={'M'+path.join('L')} fill="none"
            stroke="#ff8368" strokeWidth={3*boardZoom} vectorEffect="non-scaling-stroke"
            strokeLinecap="round" strokeLinejoin="round"/>)}
        </svg>
      )}
      {item.kind === 'image' && (
        <img
          src={item.src}
          draggable={false}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            objectFit: 'contain',
            transform: item.flipX ? 'scaleX(-1)' : 'none',
            pointerEvents: 'none'
          }}
        />
      )}
      {item.kind === 'gif' && (
        <RefGifCard
          item={item}
          isSelected={isSelected}
          dropperMode={dropperMode}
          onSampleColor={onSampleColor}
          stepSignal={stepSignal}
          togglePlaySignal={togglePlaySignal}
        />
      )}
      {item.kind === 'video' && (
        <RefVideoCard
          item={item}
          isSelected={isSelected}
          dropperMode={dropperMode}
          onSampleColor={onSampleColor}
          stepSignal={stepSignal}
          togglePlaySignal={togglePlaySignal}
        />
      )}
      {item.kind === 'text' && (
        <div
          style={{
            width: '100%',
            height: '100%',
            background: noteTheme.bg,
            border: `1px solid ${noteTheme.border}`,
            borderRadius: 7,
            padding: '8px 10px',
            boxSizing: 'border-box',
            color: noteTheme.text,
            fontSize: item.fontSize || 13,
            lineHeight: 1.4,
            overflow: 'hidden',
            boxShadow: '0 6px 16px rgba(0,0,0,0.35)'
          }}
        >
          {isEditingText ? (
            <textarea
              autoFocus
              value={item.text || ''}
              onChange={(e) =>
                setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, text: e.target.value } : it)))
              }
              onBlur={() => onFinishEditing()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') onFinishEditing();
              }}
              style={{
                width: '100%',
                height: '100%',
                background: 'transparent',
                border: 'none',
                color: noteTheme.text,
                fontSize: item.fontSize || 13,
                lineHeight: 1.4,
                fontFamily: 'inherit',
                resize: 'none',
                outline: 'none'
              }}
            />
          ) : (
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{item.text || ''}</div>
          )}
        </div>
      )}
    </>
  );
}

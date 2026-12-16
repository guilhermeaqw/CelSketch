import React, { useMemo } from 'react';

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) tokens.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith('**')) {
      tokens.push(
        <strong key={key++} style={{ color: '#f8fafc', fontWeight: 600 }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else {
      tokens.push(
        <code
          key={key++}
          style={{
            background: 'rgba(59, 130, 246, 0.16)',
            color: '#93c5fd',
            padding: '1px 5px',
            borderRadius: 4,
            fontSize: 11,
            fontFamily: 'Consolas, monospace'
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) tokens.push(text.slice(lastIndex));
  return tokens;
}

export const ReleaseNotesBody: React.FC<{ notes: string }> = ({ notes }) => {
  const lines = useMemo(() => (notes || '').split(/\r?\n/), [notes]);
  if (!notes.trim()) {
    return (
      <div style={{ color: '#64748b', fontSize: 12.5, lineHeight: 1.6 }}>
        Conecte-se à internet ou clique em verificar atualizações para carregar as notas oficiais de lançamento do GitHub.
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, lineHeight: 1.58, color: '#cbd5e1' }}>
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} style={{ height: 4 }} />;
        if (line.startsWith('### ')) {
          return (
            <div key={idx} style={{ fontSize: 12.5, fontWeight: 700, color: '#7dd3fc', marginTop: 8 }}>
              {renderInlineMarkdown(line.slice(4))}
            </div>
          );
        }
        if (line.startsWith('## ') || line.startsWith('# ')) {
          return (
            <div key={idx} style={{ fontSize: 14, fontWeight: 700, color: '#f8fafc', marginTop: idx === 0 ? 0 : 10 }}>
              {renderInlineMarkdown(line.replace(/^#+\s*/, ''))}
            </div>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 8, paddingLeft: 2 }}>
              <span style={{ color: '#3b82f6', fontWeight: 700 }}>•</span>
              <span>{renderInlineMarkdown(line.slice(2))}</span>
            </div>
          );
        }
        return <div key={idx}>{renderInlineMarkdown(line)}</div>;
      })}
    </div>
  );
};

export const pendingKey = 'celsketch.update.pending';
export function markPending(version?: string) {
  try {
    if (version) localStorage.setItem(pendingKey, version);
    else localStorage.removeItem(pendingKey);
  } catch { /* Storage is optional for the restart notice. */ }
}

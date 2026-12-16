interface FeedbackProps {
  pickedHex: string | null;
  statusToast: string | null;
}

export function ReferenceFeedback({ pickedHex, statusToast }: FeedbackProps) {
  return (
    <>
      {pickedHex && (
        <div
          style={{
            position: 'absolute',
            left: 8,
            bottom: 8,
            background: 'rgba(20,22,28,0.94)',
            border: '1px solid #4b5563',
            borderRadius: 6,
            padding: '4px 8px',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11,
            fontFamily: 'monospace',
            color: '#f3f4f6',
            pointerEvents: 'none',
            zIndex: 50
          }}
        >
          <span
            style={{
              width: 13,
              height: 13,
              borderRadius: 3,
              background: pickedHex,
              border: '1px solid #fff'
            }}
          />
          {pickedHex.toUpperCase()}
        </div>
      )}

      {statusToast && (
        <div
          style={{
            position: 'absolute',
            right: 12,
            bottom: 10,
            background: 'rgba(20, 23, 30, 0.92)',
            border: '1px solid #3c4252',
            borderRadius: 6,
            padding: '4px 9px',
            fontSize: 10.5,
            color: '#cbd5e1',
            pointerEvents: 'none',
            zIndex: 50
          }}
        >
          {statusToast}
        </div>
      )}
    </>
  );
}

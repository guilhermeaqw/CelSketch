interface Props {
  hue: number;
  sat: number;
  val: number;
  setHue: (value: number) => void;
  setSat: (value: number) => void;
  setVal: (value: number) => void;
}

export function HsvControls({
  hue, sat, val,
  setHue, setSat, setVal
}: Props) {
  const clampNum = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v)));
  const previewHueDeg = ((hue % 360) + 360) % 360;
  return (
    <>
      {/* Hue */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <span style={{ fontWeight: 500 }}>Matiz (Hue)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <input
              type="number"
              min={-180}
              max={180}
              aria-label="Matiz"
              value={hue}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isNaN(n)) setHue(clampNum(n, -180, 180));
              }}
              style={{
                width: 52,
                background: 'var(--bg-input)',
                border: '1px solid var(--studio-line)',
                borderRadius: 4,
                color: 'var(--signal)',
                fontFamily: 'monospace',
                fontSize: 11,
                textAlign: 'right',
                padding: '2px 4px'
              }}
            />
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>°</span>
          </div>
        </div>
        <div
          style={{
            height: 6,
            borderRadius: 3,
            marginBottom: 3,
            background:
              'linear-gradient(to right, #00ffff, #0000ff, #ff00ff, #ff0000, #ffff00, #00ff00, #00ffff)'
          }}
        />
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          aria-label="Matiz"
          value={hue}
          onChange={(e) => setHue(Number(e.target.value))}
          onDoubleClick={() => setHue(0)}
          title="Duplo clique para zerar"
          style={{ width: '100%', accentColor: 'var(--accent-blue)', margin: 0 }}
        />
      </div>

      {/* Saturation */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <span style={{ fontWeight: 500 }}>Saturação</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <input
              type="number"
              min={-100}
              max={100}
              aria-label="Saturação"
              value={sat}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isNaN(n)) setSat(clampNum(n, -100, 100));
              }}
              style={{
                width: 52,
                background: 'var(--bg-input)',
                border: '1px solid var(--studio-line)',
                borderRadius: 4,
                color: 'var(--signal)',
                fontFamily: 'monospace',
                fontSize: 11,
                textAlign: 'right',
                padding: '2px 4px'
              }}
            />
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>%</span>
          </div>
        </div>
        <div
          style={{
            height: 6,
            borderRadius: 3,
            marginBottom: 3,
            background: `linear-gradient(to right, #808080, hsl(${previewHueDeg}, 100%, 50%))`
          }}
        />
        <input
          type="range"
          min={-100}
          max={100}
          step={1}
          aria-label="Saturação"
          value={sat}
          onChange={(e) => setSat(Number(e.target.value))}
          onDoubleClick={() => setSat(0)}
          title="Duplo clique para zerar"
          style={{ width: '100%', accentColor: 'var(--accent-blue)', margin: 0 }}
        />
      </div>

      {/* Lightness / Value */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <span style={{ fontWeight: 500 }}>Luminosidade</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <input
              type="number"
              min={-100}
              max={100}
              aria-label="Luminosidade"
              value={val}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isNaN(n)) setVal(clampNum(n, -100, 100));
              }}
              style={{
                width: 52,
                background: 'var(--bg-input)',
                border: '1px solid var(--studio-line)',
                borderRadius: 4,
                color: 'var(--signal)',
                fontFamily: 'monospace',
                fontSize: 11,
                textAlign: 'right',
                padding: '2px 4px'
              }}
            />
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>%</span>
          </div>
        </div>
        <div
          style={{
            height: 6,
            borderRadius: 3,
            marginBottom: 3,
            background: 'linear-gradient(to right, #000000, #808080, #ffffff)'
          }}
        />
        <input
          type="range"
          min={-100}
          max={100}
          step={1}
          aria-label="Luminosidade"
          value={val}
          onChange={(e) => setVal(Number(e.target.value))}
          onDoubleClick={() => setVal(0)}
          title="Duplo clique para zerar"
          style={{ width: '100%', accentColor: 'var(--accent-blue)', margin: 0 }}
        />
      </div>
    </>
  );
}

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
  const color='hsl('+((hue%360+360)%360)+',100%,50%)';
  return <>
    <ColorRange label="Matiz" limit={180} value={hue} set={setHue} gradient="cyan,blue,magenta,red,yellow,lime,cyan"/>
    <ColorRange label="Saturação" limit={100} value={sat} set={setSat} gradient={'#808080,'+color}/>
    <ColorRange label="Luminosidade" limit={100} value={val} set={setVal} gradient="black,#808080,white"/>
  </>;
}

function ColorRange({label,value,limit,set,gradient}:{
  label:string; value:number; limit:number; set:(n:number)=>void; gradient:string;
}) {
  return <div className="adj-range">
    <span>{label}<span>
      <input aria-label={label} type="number" min={-limit} max={limit} value={value}
        onChange={e=>set(Math.max(-limit,Math.min(limit,Math.round(Number(e.target.value)))))}/>
      {limit===180?' °':' %'}
    </span></span>
    <div className="adj-values" style={{marginTop:6,background:'linear-gradient(to right,'+gradient+')'}}/>
    <input aria-label={label} type="range" min={-limit} max={limit} value={value}
      onChange={e=>set(e.target.valueAsNumber)} onDoubleClick={()=>set(0)}/>
  </div>;
}

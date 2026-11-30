import {I,Tool} from "./ui-kit";
import {cableKinds} from "../lib/stage.js";

export function BoxBar({box,canEdit,move,power,data,inspect,deselect}){
 return <section className="routingBar" aria-label="Selected equipment">
  <div className="routingIdentity"><i className="ctlMark"><I n="box" size={18}/></i><strong>{box.name}</strong></div>
  <div className="routingActions">
   <button disabled={!canEdit||box.locked} onClick={move}><I n="move"/>{box.point?"Move":"Place"}</button>
   <button className="powerRoute" disabled={!canEdit||!box.point} onClick={power}><I n="power"/>Power</button>
   <button className="dataRoute" disabled={!canEdit||!box.point} onClick={data}><I n="network"/>Data</button>
   <button onClick={inspect}><I n="settings"/>Inspect</button>
   <Tool n="x" label="Deselect box" action={deselect}/>
  </div>
 </section>
}

export function RoutingBar({cable,ends,setEnd,snap,toggleSnap,lift,setLift,back,canBack,finish,canFinish,cancel}){
 const selectors=[["from","From"],["to","To"]];
 return <section className="routingBar cableRouting" aria-label="Cable routing">
  <div className="routingIdentity"><i className="wire" style={{"--c":cable.color}}/><strong>{cableKinds[cable.kind].name}</strong></div>
  <div className="routeEnds">{selectors.map(([key,label])=><label key={key}>{label}<select aria-label={"Cable "+label.toLowerCase()} value={cable[key]||""} onChange={e=>setEnd(key,e.target.value)}>
   <option value="">Pick on model</option>
   {ends.filter(end=>end.id!==cable[key==="from"?"to":"from"]&&(end.item.visible!==false||end.id===cable[key])).map(end=><option key={end.id} value={end.id}>{end.name}</option>)}
  </select></label>)}</div>
  <div className="routingActions">
   <button className="snapControl" aria-pressed={snap} onClick={toggleSnap}><I n="magnet"/>Snap</button>
   <label className="lift">Lift (m)<input type="number" aria-label="Cable lift (m)" step=".1" min="-15" max="30" value={lift} onChange={e=>setLift(Math.max(-15,Math.min(30,Number(e.target.value))))}/></label>
   <Tool n="undo" label="Undo last bend" disabled={!canBack} action={back}/>
   <button className="primary" disabled={!canFinish} onClick={finish}>Finish</button>
   <button onClick={cancel}>Cancel</button>
  </div>
 </section>
}

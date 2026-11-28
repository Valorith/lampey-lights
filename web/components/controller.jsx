import {useState} from "react";
import {fixtureLocation} from "../lib/matrix";
import {Field,options,Modal} from "./forms";
import {I} from "./ui-kit";
import {hardware,profile,isSerial,address} from "../lib/show";
import {cordLabel,fixtureLeads,connected,sceneCables} from "../lib/stage";
export function Controller({box,design,routes,save,route,routeData,routePower,routeDataNew,selectCable,editCable,assign,details,close,lockButton,full=false,edit,move,toggle,issues=[]}){
 const [v,set]=useState(box),[choice,choose]=useState(""),[port,channel]=useState(1);
 const u=(k,val)=>set(o=>({...o,[k]:val})),m=profile(v),network=design.networks.find(n=>n.id===v.net);
 const assigned=design.fixtures.filter(f=>f.device===box.id).sort((a,b)=>a.port-b.port||a.name.localeCompare(b.name));
 const unused=design.fixtures.filter(f=>!f.device);
 const allCables=routes?.cables(design)??sceneCables(design);const wired=f=>fixtureLeads(f,allCables)[0];
 const parentBox=box.parent&&design.devices.find(d=>d.id===box.parent&&d.point);
 const parentCable=parentBox&&design.cables.find(c=>[c.from,c.to].includes("d/"+box.id)&&[c.from,c.to].includes("d/"+parentBox.id));
 const boxCables=design.cables.filter(c=>[c.from,c.to].includes("d/"+box.id)&&!assigned.some(f=>[c.from,c.to].includes("f/"+f.id))&&c!==parentCable);
 const changed=["name","net","model","ip","unit","portCount"].some(k=>v[k]!==box[k]);
 const content=<><div className="ctlTitle"><i className="ctlMark"><I n="box" size={19}/></i><div><strong>{box.name}</strong><small>{hardware[box.model].name}</small></div>{!full&&<button type="button" aria-label="Close controller inspector" onClick={close}><I n="x" size={15}/></button>}</div>
 <form onSubmit={e=>{e.preventDefault();save(v)}}><div className="ctlFields">{full&&<Field label="Box label"><input required maxLength={160} value={v.name} onChange={e=>u("name",e.target.value)}/></Field>}<Field label="Hardware"><select value={v.model} onChange={e=>u("model",e.target.value)}>{options(hardware)}</select></Field>
 <Field label="Network"><select value={v.net} onChange={e=>u("net",e.target.value)}>{design.networks.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></Field>
 {m.ports>0&&isSerial(network)?<Field label="Unit ID (hex)"><input required maxLength={2} pattern="[0-9A-Fa-f]{2}" value={v.unit} onChange={e=>u("unit",e.target.value.toUpperCase())}/></Field>:network?.protocol==="sacn"?<Field label="IP address"><input value={v.ip} maxLength={45} onChange={e=>u("ip",e.target.value)}/></Field>:null}
 {v.model==="generic"&&<Field label="Physical outputs"><input required type="number" min="1" max="128" value={v.portCount??16} onChange={e=>u("portCount",Number(e.target.value))}/></Field>}<div className="ctlCapacity"><b>{m.ports}</b> {m.kind==="pixel"?"pixel ports":m.kind==="dmx"?"addresses":"outputs"}</div></div>{changed&&<button className="primary" type="submit">Apply settings</button>}</form>
 <div className="ctlLinks"><header><b>Power &amp; Data</b><span className="ctlQuick"><button type="button" disabled={!box.point} onClick={routePower}>+ Power</button><button type="button" disabled={!box.point} onClick={routeDataNew}>+ Data</button></span></header>
  {parentBox&&<div className="ctlRow"><b>In</b><span title={parentBox.name}>{parentBox.name}{parentCable&&<small>{cordLabel(parentCable,routes?.cable(parentCable,design))}</small>}</span><button type="button" disabled={!box.point} onClick={()=>parentCable?selectCable(parentCable):routeData(parentBox)}>{parentCable?"Shape":"Trace"}</button></div>}
  {boxCables.map(c=><div className="ctlRow" key={c.id}><i className="wireDot" style={{background:c.color}}/><span title={c.name}>{c.name}<small>{cordLabel(c,routes?.cable(c,design))}</small></span><button type="button" onClick={()=>selectCable(c)}>Shape</button></div>)}
 </div>
 <div className="ctlPatch"><header><b>Channel connections</b><small>{assigned.length}</small></header>{assigned.map(f=>{const c=wired(f);return <div className="ctlRow" key={f.id}><b>{hardware[box.model].kind==="pixel"?"P":"Ch"} {f.port}</b><button className="powerToggle" aria-label={(box.offPorts?.includes(f.port)?"Enable":"Disable")+" output "+f.port} aria-pressed={!box.offPorts?.includes(f.port)} onClick={()=>toggle(f.port)}><I n="power" size={14}/></button><span title={f.name}>{f.name}{full&&<small>{[fixtureLocation(f,design),address(f,box,network)].filter(Boolean).join(" · ")}{c&&" · "+(c.inferred?"Estimated ":"")+cordLabel(c,routes?.cable(c,design))}</small>}</span><button disabled={!box.point||!f.points.length} onClick={()=>c?selectCable(c):route(f)}>{c?"Shape":"Route"}</button></div>})}{!assigned.length&&<p>No fixtures assigned</p>}</div>
 {full&&<><div className="ctlAssign"><Field label="Unpatched fixture"><select value={choice} onChange={e=>choose(e.target.value)}><option value="">Select fixture</option>{unused.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></Field><Field label="Output"><input type="number" min={1} max={m.ports} value={port} onChange={e=>channel(Number(e.target.value))}/></Field><button disabled={!choice||!Number.isInteger(port)||port<1||port>m.ports} onClick={()=>{assign(choice,port);choose("")}}>Assign</button></div><h3>Connected cables</h3>{design.cables.filter(c=>connected(c,box.id,design)).map(c=><button className="ctlCable" key={c.id} onClick={()=>editCable(c)}><i style={{background:c.color}}/>{c.name} · {cordLabel(c,routes?.cable(c,design))}</button>)}{issues.filter(i=>i.id===box.id||assigned.some(f=>f.id===i.id)).map(i=><p className="ctlIssue" key={i.id+i.message}>{i.name} · {i.message}</p>)}</>}
 <footer>{lockButton}{full?<><button disabled={box.locked} onClick={move}><I n="move" size={15}/>Move in scene</button><button onClick={edit}>Hardware settings</button></>:<><button disabled={box.locked} onClick={move}><I n="move" size={15}/>Move</button><button onClick={details}>Full editor<I n="external" size={14}/></button></>}</footer></>;
 return full?<Modal title="Controller workspace" close={close} className="wide"><div className="controllerFull">{content}</div></Modal>:<div className="boxPopover" role="region" aria-label="Controller inspector">{content}</div>
}


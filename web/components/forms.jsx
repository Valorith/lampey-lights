import {useEffect,useRef,useState} from "react";
import {beamDefaults} from "../lib/stage";
import {strandToBush} from "../lib/bush-net.js";
import {fixtureRectangle} from "../lib/strand-rect.js";
import {fmMessage,minFm,maxFm} from "../lib/fm-sign.js";
import {I} from "./ui-kit";
import {fixtures,shapes,hardware,protocols,mounts,mountNames,palette,effects,isPixel,isSerial,wirePoints} from "../lib/show";
export function Modal({title,close,children,className}){
 // showModal focuses the first control, which is the close button; move focus to the field or action the dialog is about.
 const ref=useRef(null);useEffect(()=>{const dlg=ref.current;dlg.showModal();const target=dlg.querySelector("[data-focus]")||(window.matchMedia("(hover:hover)").matches?dlg.querySelector(".modal input:not([type=color]):not([type=number])"):null);target?.focus();return()=>dlg.close()},[]);
 return <dialog ref={ref} className={className} aria-label={title} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}><section className="modal"><header><h2>{title}</h2><button type="button" className="tool" aria-label="Close dialog" onClick={close}><I n="x"/></button></header>{children}</section></dialog>
}
export function Field({label,children,wide}){return <label className={wide?"field wide":"field"}><span>{label}</span>{children}</label>}
const sideNames=["Top","Right","Bottom","Left"];
export function BushFitForm({fixture,choices,commit,close}){
 const [selected,select]=useState(fixture.plant||choices[0]?.id||"");
 return <Modal title="Fit to bush" close={close}><form onSubmit={e=>{e.preventDefault();if(selected)commit(selected)}}>
  <Field label="Bush"><select data-focus value={selected} onChange={e=>select(e.target.value)}>
   {choices.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
  </select></Field>
  <footer><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!choices.some(p=>p.id===selected)}>Fit lights</button></footer>
 </form></Modal>
}
const previewEdges=["M36 28H204","M204 28V112","M204 112H36","M36 112V28"];
export function RectangleSideForm({commit,close}){
 const [side,setSide]=useState(null);
 return <Modal title="Remove a side" close={close}><form onSubmit={e=>{e.preventDefault();if(side!==null)commit(side)}}>
  <div className="sidePicker" role="radiogroup" aria-label="Side to remove">
   <svg viewBox="0 0 240 140" aria-hidden="true">{previewEdges.map((d,i)=><g key={d} onClick={()=>setSide(i)}>
    <path d={d} className={i===side?"removedEdge":"strandEdge"}/><path d={d} className="edgeTarget"/>
   </g>)}</svg>
   {sideNames.map((name,i)=><label className={"sideChoice side"+name} key={name}>
    <input type="radio" name="rectangle-side" checked={side===i} onChange={()=>setSide(i)}/>{name}
   </label>)}
  </div>
  <footer><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={side===null}>Remove side</button></footer>
 </form></Modal>
}
export function FmSignForm({frequency,commit,close}){
 const [value,setValue]=useState(frequency?.toFixed(1)??"");
 const mhz=Number(value);
 const valid=value!==""&&mhz>=minFm&&mhz<=maxFm&&Number.isInteger(mhz*10);
 return <Modal title="FM Sign" close={close}><form onSubmit={event=>{event.preventDefault();if(valid)commit(mhz)}}>
  <Field label="FM frequency (MHz)"><input data-focus type="number" required min={minFm} max={maxFm} step=".1" placeholder="99.5" value={value} onChange={event=>setValue(event.target.value)}/></Field>
  {valid&&<output className="fmPreview">{fmMessage(mhz)}</output>}
  <footer><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!valid}>Apply</button></footer>
 </form></Modal>
}
export const options=obj=>Object.entries(obj).map(([v,n])=><option key={v} value={v}>{typeof n==="string"?n:n.name}</option>);
function useFields(initial){const [v,set]=useState(initial);const update=(k,val)=>set(o=>({...o,[k]:val}));const field=(label,k,choices=null,config={})=><Field key={k} label={label} wide={config.wide}>{choices?<select value={v[k]??""} onChange={e=>update(k,e.target.value)}>{options(choices)}</select>:<input type="text" maxLength={160} {...config.input} value={v[k]??""} onChange={e=>update(k,config.input?.type==="number"?Number(e.target.value):e.target.value)}/>}</Field>;
 const number=(label,k,max,min=1,step=1)=>field(label,k,null,{input:{type:"number",required:true,min,max,step}});
 return {v,set,update,field,number}
}
const deviceOptions=(ds,empty)=>Object.fromEntries([["",empty],...ds.map(d=>[d.id,d.name])]);
export function FixtureForm({initial,design,commit,close,remove,existing,transform=false}){
 const {v,set,update,field,number}=useFields({...beamDefaults,...initial});
 const [geometry,setGeometry]=useState(transform);
 const details=!existing||!geometry,placementFields=!existing||geometry;
 const [placement,setPlacement]=useState(existing?"keep":initial.reference?"later":"mount");
 const device=design.devices.find(d=>d.id===v.device),bus=design.networks.find(n=>n.id===device?.net);
 const pickMode=v.shape==="run"?"draw":"prop";
 function submit(e){e.preventDefault();let f={...v,name:v.name.trim(),zone:v.zone.trim(),state:v.state||"Planned",reference:v.reference||""};
  if(!f.name||!f.zone)return;
  if(f.shape==="bushNet"&&initial.shape==="run"&&placement==="keep"){
   const bush=strandToBush({...f,shape:"run"});
   if(bush)f={...bush,size:v.size===initial.size?bush.size:v.size};
  }
  if(f.shape!=="bushNet")delete f.bushAspect;
  if(f.shape!==initial.shape){delete f.icicle;delete f.fmFrequency;delete f.normals}
  const keepBush=placement==="keep"&&initial.shape==="bushNet"&&f.shape==="bushNet";
  if(placement!=="keep"||(f.shape!=="run"&&!keepBush)){delete f.plant;delete f.dressing;delete f.endPlant}
  if(placement==="mount"){const points=mounts[f.mount]||Object.values(mounts)[0];f.points=f.shape==="run"?points:[points[0]]}
  if(placement==="later"||placement==="pick"){f.points=[];f.mount=""}
  if(f.shape!=="run"&&f.points.length>1)f.points=[f.points[0]];
  if(f.shape==="run"&&f.points.length===1){
   f.points=placement==="keep"&&initial.shape!=="run"?wirePoints(initial):[];
   if(f.points.length>160){const full=f.points;f.points=Array.from({length:160},(_,i)=>full[Math.round(i*(full.length-1)/159)])}
   f.mount="";
  }
  if(f.fmFrequency&&!fixtureRectangle(f))delete f.fmFrequency;
  commit(f,placement==="pick"?pickMode:null)}
 return <Modal title={geometry?"Shape & placement":existing?"Edit fixture":"Add lights"} close={close}><form onSubmit={submit}><div className="fields">
 {details&&<>{field("Fixture name","name",null,{input:{required:true}})}{field("Area","zone",null,{input:{required:true,list:"zoneList"}})}
 <datalist id="zoneList">{[...new Set(design.fixtures.map(f=>f.zone))].map(z=><option key={z}>{z}</option>)}</datalist>
 {field("Light type","type",fixtures)}{number(isPixel(v)?"Pixels":"Lamps","count",2048)}
 {field("Installation","state",{"Planned":"Planned","Installed":"Installed","Needs check":"Needs check","Spare":"Spare"})}</>}
 {placementFields&&<><Field label="Shape"><select disabled={v.locked} value={v.shape} onChange={e=>update("shape",e.target.value)}>{options({...shapes,icicles:"Icicle curtain"})}</select></Field>
 <Field label="Placement"><select disabled={v.locked} value={placement} onChange={e=>{setPlacement(e.target.value);if(e.target.value==="mount"&&!v.mount)update("mount","porch.fascia")}}>{existing&&<option value="keep">Keep position</option>}<option value="mount">Use house feature</option><option value="pick">{v.shape==="run"?"Draw on model":"Place on model"}</option><option value="later">Place later</option></select></Field>
 {placement==="mount"&&field("House feature","mount",mountNames)}
 {v.shape==="flood"&&<>{number("Aim left / right (°)","yaw",180,-180)}{number("Aim elevation (°)","pitch",90,-90)}{number("Beam angle (°)","spread",110,6)}{number("Throw (m)","reach",35,.5,.1)}</>}
 {v.shape!=="run"&&field("Prop height (m)","size",null,{input:{type:"number",required:true,min:.1,max:20,step:"any",disabled:v.locked||(v.shape==="bushNet"&&v.plant&&placement==="keep")}})}</>}
 </div>{details&&<><h3>Appearance</h3><div className="fields">{field("Effect","effect",effects)}{number("Brightness (%)","brightness",100)}{isPixel(v)&&field("Color order","order",Object.fromEntries(["RGB","RBG","GRB","GBR","BRG","BGR","RGBW","GRBW"].map(x=>[x,x])))}
 <Field label="Light color" wide><div className="swatches">{palette.map(c=><button type="button" aria-label={"Choose "+c} aria-pressed={v.color===c} key={c} style={{background:c}} onClick={()=>update("color",c)}/>)}<input aria-label="Custom light color" type="color" value={v.color} onChange={e=>update("color",e.target.value)}/></div></Field>
 {v.effect==="alternate"&&field("Second color","color2",null,{input:{type:"color"}})}</div>
 <h3>Controller patch</h3><div className="fields">{field("Controller","device",deviceOptions(design.devices.filter(d=>hardware[d.model].ports),"Unpatched"))}
 {device&&number(hardware[device.model].kind==="dc"&&v.type==="rgb"?"RGB group":"Output / port","port",512)}
 {device&&isPixel(v)&&number("First pixel on port","offset",2048)}
 {bus&&!isSerial(bus)&&<>{number("Start universe","universe",63999)}{number("Start channel","slot",512)}</>}
 {field("Previous patch","reference")}{field("Setup notes","notes",null,{wide:true,input:{maxLength:800}})}</div></>}
 <footer>{existing&&!geometry&&<button type="button" className="danger" onClick={remove}><I n="trash" size={15}/>Remove</button>}{existing&&!geometry&&!v.locked&&<button type="button" onClick={()=>setGeometry(true)}><I n="move" size={15}/>Transform…</button>}{geometry&&!transform&&<button type="button" onClick={()=>setGeometry(false)}>Details</button>}<button type="button" onClick={close}>Cancel</button><button className="primary">{placement==="pick"?"Continue on model":geometry?"Apply":existing?"Save fixture":"Add fixture"}</button></footer></form></Modal>
}
export function NetworkForm({initial,design,commit,remove,close,existing}){
 const {v,set,update,field,number}=useFields(initial);const serial=isSerial(v);
 return <Modal title={existing?"Edit network":"Add network"} close={close}><form onSubmit={e=>{e.preventDefault();commit(v)}}><div className="fields">
 {field("Network name","name",null,{input:{required:true}})}{<Field label="Protocol"><select value={v.protocol} onChange={e=>{const p=e.target.value;set(o=>({...o,protocol:p,speed:p==="lor"?57600:p==="pixlink"?8500000:p==="elor"?500000:0,source:p==="sacn"?"Ethernet interface":p==="dmx"?"USB DMX":p==="pixlink"?"Bridge output":"USB485-HS",bridge:p==="sacn"?"":o.bridge}))}}>{options(protocols)}</select></Field>}
 {field("Source / adapter","source",Object.fromEntries(["USB485-HS","USB485","USB485B","Director","Ethernet interface","USB DMX","Bridge output"].map(x=>[x,x])))}
 {serial&&<Field label="Link speed"><select value={v.speed} onChange={e=>update("speed",Number(e.target.value))}>{(v.protocol==="pixlink"?[4250000,8500000,17000000]:[19200,57600,115200,500000,1000000]).map(s=><option key={s} value={s}>{s/1000} kbps</option>)}</select></Field>}
 {v.protocol==="sacn"?<Field label="Channels per universe"><select value={v.slots} onChange={e=>update("slots",Number(e.target.value))}><option>510</option><option>512</option></select></Field>:field("Upstream bridge","bridge",deviceOptions(design.devices.filter(d=>["aurora","bridge"].includes(d.model)),"Direct connection"))}
 {v.bridge&&number("Bridge output","output",6)}{field("Setup notes","notes",null,{wide:true})}</div><footer>{existing&&<button type="button" className="danger" onClick={remove}><I n="trash" size={15}/>Remove</button>}<button type="button" onClick={close}>Cancel</button><button className="primary">Save network</button></footer></form></Modal>
}
export function DeviceForm({initial,design,commit,close,existing,remove}){
 const {v,update,field,number}=useFields(initial);const n=design.networks.find(x=>x.id===v.net),m=hardware[v.model];
 return <Modal title={existing?"Edit box":"Add a box"} close={close}><form onSubmit={e=>{e.preventDefault();commit({...v,unit:v.unit.toUpperCase()})}}><div className="fields">
 {field("Box label","name",null,{input:{required:true}})}{field("Hardware","model",hardware)}
 {field("Network","net",Object.fromEntries(design.networks.map(n=>[n.id,n.name])))}{field(v.model==="rx"?"Paired transmitter":"Connected from","parent",deviceOptions(design.devices.filter(d=>d.id!==v.id&&(d.net===v.net||d.model==="computer")),"Network source"))}
 {m.ports>0&&isSerial(n)&&field("Base Unit ID (hex)","unit",null,{input:{required:true,pattern:"[A-Fa-f0-9]{2}",maxLength:2}})}
 {v.model==="generic"&&<Field label="Physical output count"><input type="number" min="1" max="128" required value={v.portCount??16} onChange={e=>update("portCount",Number(e.target.value))}/></Field>}{m.kind==="pixel"&&number("Configured pixels / port","pixelLimit",2048)}
 {v.model.startsWith("pixie")&&v.pixelLimit>170&&<Field label="Double Unit ID split"><select value={v.splitEvenly?"even":"carry"} onChange={e=>update("splitEvenly",e.target.value==="even")}><option value="carry">First 170, then carry over</option><option value="even">Split evenly</option></select></Field>}{n?.protocol==="sacn"&&field("IP address","ip",null,{input:{placeholder:"Optional"}})}{n?.bridge&&number("First mapped universe","universe",63999)}
 {["tx","rx"].includes(v.model)&&number("RF channel","rf",31,0)}{v.model==="edge"&&number("Core long-range output","branch",2)}
 {field("Setup notes","notes",null,{wide:true})}</div><footer>{existing&&<button type="button" className="danger" onClick={remove}><I n="trash" size={15}/>Remove</button>}<button type="button" onClick={close}>Cancel</button><button className="primary">Save box</button></footer></form></Modal>
}


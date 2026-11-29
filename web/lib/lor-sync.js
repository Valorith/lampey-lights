// Update a design from a newer Light-O-Rama preview without touching where anything sits in 3D.
// Fixtures stay linked to their LOR prop by ID ("LOR prop <id>" in notes, or "Part of <name>"
// for multi-strand pixel props). Points, shapes, colours, effects and visibility are never changed.
import {importPreviewToDesign} from "./lor-format.js";
import {hex,isSerial,profile} from "./show.js";

const propIdOf=f=>f.notes?.match(/LOR prop ([^\s,;]+)/i)?.[1]||null;
const strandOf=f=>{const m=/^(.*) · S(\d+)$/.exec(f.name);const part=f.notes?.match(/Part of (.+)$/)?.[1]?.trim();return m&&part?{prop:part,index:Number(m[2])-1}:null};
const addr=row=>row?`${row.network} ${row.unit} Ch ${row.startCh}`:"";
const unpatchedNote="No channels in the LOR show";

// "network|unit" → {device, port} for every serial controller output in the design.
function unitSlots(design){
 const slots=new Map();
 for(const d of design.devices){
  const n=design.networks.find(x=>x.id===d.net);if(!n||!isSerial(n))continue;
  const m=profile(d),first=parseInt(d.unit,16),count=m?.kind==="pixel"?m.ports:1;
  for(let k=0;k<count;k++)slots.set(n.name.toLowerCase()+"|"+hex(first+k),{device:d,port:k+1});
 }
 return slots;
}

// The patch a fixture needs for one LOR channel row, or null when no controller covers it.
function patchFor(row,slots,pixel){
 const slot=slots.get(row.network.toLowerCase()+"|"+row.unit);
 if(!slot)return null;
 return pixel?{device:slot.device.id,port:slot.port,offset:Math.floor((row.startCh-1)/3)+1}:{device:slot.device.id,port:row.startCh};
}
const samePatch=(f,p)=>f.device===p.device&&f.port===p.port&&(p.offset===undefined||f.offset===p.offset);
const withNote=(f,add)=>{const clean=String(f.notes||"").replace(" · "+unpatchedNote,"").replace(unpatchedNote,"").trim();return {...f,notes:(add?(clean?clean+" · ":"")+unpatchedNote:clean).slice(0,800)}};

/**
 * Plan (and build) the update. Returns {design, changes, counts} where each change is
 * {kind: "repatch"|"unpatch"|"rename"|"add"|"orphan"|"keep", name, detail}.
 * `rename` follows LOR's names; `placeNew` drops new props onto the house like the first import.
 */
export function syncPreviewToDesign(preview,design,{rename=true,placeNew=false,groundAt=null}={}){
 const props=new Map((preview.props||[]).map(p=>[p.id,p]));
 const byName=new Map((preview.props||[]).map(p=>[p.name,p]));
 const slots=unitSlots(design),changes=[],linked=new Set();
 const fixtures=design.fixtures.map(f=>{
  const id=propIdOf(f),strand=!id&&strandOf(f);
  const prop=id?props.get(id):strand?byName.get(strand.prop):null;
  if(!id&&!strand)return f;
  if(!prop){
   changes.push({kind:"orphan",name:f.name,detail:"Not in the new LOR preview · kept in place"});
   return f;
  }
  linked.add(prop.id);
  let next=f;
  const label=strand?`${prop.name} · S${strand.index+1}`:prop.name;
  if(rename&&f.name!==label.slice(0,160)){changes.push({kind:"rename",name:f.name,detail:"→ "+label});next={...next,name:label.slice(0,160)}}
  const row=strand?prop.channels?.[strand.index]:prop.channels?.[0];
  if(!row||row.deviceType!=="LOR"){
   if(next.device){changes.push({kind:"unpatch",name:next.name,detail:`Was ${f.reference||"patched"} · ${unpatchedNote.toLowerCase()}`});next={...next,device:""}}
   return withNote({...next,reference:""},true);
  }
  const patch=patchFor(row,slots,prop.stringType==="RGB");
  if(!patch){changes.push({kind:"unpatch",name:next.name,detail:`${addr(row)} has no controller in this design`});return withNote({...next,device:"",reference:addr(row)},false)}
  if(!samePatch(next,patch))changes.push({kind:"repatch",name:next.name,detail:`${f.reference||"unpatched"} → ${addr(row)}`});
  return withNote({...next,...patch,reference:addr(row)},false);
 });
 // New props go through the regular importer, now that moved fixtures have left their old channels.
 const fresh=[...props.values()].filter(p=>!linked.has(p.id));
 let next={...design,fixtures};
 if(fresh.length){
  const before=new Set(fixtures.map(f=>f.id));
  // The importer fills controller labels and may place an existing unplaced fixture
  // on a matching channel. Only newly added fixtures may acquire geometry here.
  const devices=next.devices.map(d=>({...d,labels:{...d.labels}}));
  const res=importPreviewToDesign({...preview,props:fresh},{...next,devices},{placeIn3D:placeNew,groundAt});
  const added=res.design.fixtures.filter(f=>!before.has(f.id));
  next={...res.design,fixtures:[...fixtures,...added]};
  for(const f of added)changes.push({kind:"add",name:f.name,detail:`${f.reference}${f.points.length?"":" · unplaced"}`});
 }
 const counts=Object.fromEntries(["add","repatch","unpatch","rename","orphan"].map(k=>[k,changes.filter(c=>c.kind===k).length]));
 return {design:next,changes,counts};
}

/** The preview used by the most sequences (ties go to the one with more props). */
export function sharedPreview(sequences){
 const tally=new Map();
 for(const q of sequences||[]){const p=q.preview;if(!p?.props?.length)continue;const key=p.name+"|"+p.revision;const t=tally.get(key)||{preview:p,n:0};t.n++;tally.set(key,t)}
 return [...tally.values()].sort((a,b)=>b.n-a.n||b.preview.props.length-a.preview.props.length)[0]?.preview||null;
}

/** True when a design already holds fixtures imported from LOR, so an update (not a first import) applies. */
export const hasLinkedFixtures=design=>(design?.fixtures||[]).some(f=>propIdOf(f)||strandOf(f));

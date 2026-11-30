// Tools served by the MCP endpoint (/api/mcp). They work on saved designs through an injected
// store, so they run the same in the Worker and in tests. Each declares the permission it needs.
import {effects,showSchema} from "./show.js";
import {designCounts,designIssues,findItem,findItems,summary} from "./design-query.js";
import {buildStrand} from "./strand-builder.js";
import {addStrandSchema,guidesTool} from "./strand-tools.js";
import {applyRows,removeRows} from "./selection.js";
import {isIcicle,toIcicle,defaultDrop,icicleDrops} from "./icicle.js";
import {convertToRectangle} from "./strand-rect.js";
import {allowed} from "./permissions.js";

const designId={type:"string",maxLength:80,description:"Design id from list_designs; defaults to the most recently saved design."};
const ids={type:"array",items:{type:"string",minLength:1,maxLength:120},minItems:1,maxItems:300};
const hex={type:"string",pattern:"^#[0-9a-fA-F]{6}$"};
const obj=(properties,required=[])=>({type:"object",properties:{design_id:designId,...properties},required,additionalProperties:false});

// Load a design, apply `change`, validate and save; retries when someone else saved first.
async function mutate(ctx,key,change){
 for(let attempt=0;attempt<3;attempt++){
  const {id,design,revision}=await ctx.store.get(key);
  const out=change(design);
  if(out.error)return out;
  const parsed=showSchema.safeParse(out.design);
  if(!parsed.success)return {error:"That change would make the design invalid: "+parsed.error.issues[0]?.message};
  const saved=await ctx.store.save(id,revision,parsed.data);
  if(saved.ok)return {...out.result,design_id:id,revision:saved.revision};
 }
 return {error:"The design kept changing while saving. Try again."};
}
const rowsFor=(design,list)=>list.map(key=>findItem(design,key));
const editable=hit=>hit.row.locked?`${hit.row.name} is locked. Unlock it with set_locked first.`:"";

export const mcpTools=[
 {name:"whoami",permission:"design:read",description:"Your access level on this Lampey Lights site and what it allows.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true},
  run(ctx){return {email:ctx.principal.email,role:ctx.principal.role,permissions:allowed(ctx.principal.role)}}},
 {name:"list_designs",permission:"design:read",description:"Saved Christmas light designs (one per property plan), newest first.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true},
  async run(ctx){return {designs:await ctx.store.list()}}},
 {name:"get_overview",permission:"design:read",description:"Summary of a design: counts of lights, bulbs, plants, controller boxes and cables, light zones, and how many patch errors it has. Start here.",
  inputSchema:obj({}),annotations:{readOnlyHint:true},
  async run(ctx,{design_id}){
   const {id,design,revision}=await ctx.store.get(design_id);
   return {design_id:id,revision,name:design.name,counts:designCounts(design),zones:[...new Set(design.fixtures.map(f=>f.zone))],
    errors:designIssues(design).filter(i=>i.level==="error").length};
  }},
 {name:"find_items",permission:"design:read",description:"Search a design's lights, plants, controller boxes and cables by name or zone. Returns ids for the other tools.",
  inputSchema:obj({query:{type:"string",maxLength:120},kind:{type:"string",enum:["light","plant","box","cable"]},visible:{type:"boolean"},
   limit:{type:"integer",minimum:1,maximum:300,default:50},offset:{type:"integer",minimum:0,default:0}}),annotations:{readOnlyHint:true},
  async run(ctx,{design_id,...q}){const {design}=await ctx.store.get(design_id);return findItems(design,q)}},
 {name:"get_item",permission:"design:read",description:"The full saved record of one item, including points in metres and patch settings.",
  inputSchema:obj({id:{type:"string",minLength:1,maxLength:120}},["id"]),annotations:{readOnlyHint:true},
  async run(ctx,{design_id,id}){const {design}=await ctx.store.get(design_id);const hit=findItem(design,id);return {...summary(hit,design),record:hit.row}}},
 {name:"get_issues",permission:"design:read",description:"Patch and layout problems in a design, such as two lights on one channel.",
  inputSchema:obj({}),annotations:{readOnlyHint:true},
  async run(ctx,{design_id}){const {design}=await ctx.store.get(design_id);return {issues:designIssues(design)}}},
 {...guidesTool,permission:"design:read",run:(ctx,input)=>guidesTool.run(null,input)},
 {name:"get_show",permission:"show:read",description:"The Light-O-Rama show shared on the site: its name and the sequences and audio it contains.",
  inputSchema:obj({}),annotations:{readOnlyHint:true},
  async run(ctx,{design_id}){
   const {id}=await ctx.store.get(design_id);
   const s=await ctx.shows.get(id);
   if(!s?.manifest)return {loaded:false};
   return {loaded:true,name:s.name,version:s.version,sequences:s.manifest.sequences.map(x=>x.fileName),audio:s.manifest.audio.map(a=>a.name)};
  }},
 {name:"add_strand",permission:"design:write",description:"Draw a new light strand: along a named mount guide (see list_mount_guides), part of one, or through explicit points. Adds it unpatched.",
  inputSchema:{...addStrandSchema,properties:{design_id:designId,...addStrandSchema.properties}},
  run(ctx,{design_id,...input}){
   return mutate(ctx,design_id,design=>{
    const res=buildStrand(design,input);if(res.error)return res;
    return {design:{...design,fixtures:[...design.fixtures,res.fixture]},result:{added:summary({group:"fixtures",row:res.fixture},design)}};
   });
  }},
 {name:"update_light",permission:"design:write",description:"Change a light's name, zone, colours, effect, brightness or bulb count.",
  inputSchema:obj({id:{type:"string",minLength:1,maxLength:120},name:{type:"string",minLength:1,maxLength:160},zone:{type:"string",minLength:1,maxLength:160},
   color:hex,color2:hex,effect:{type:"string",enum:Object.keys(effects)},brightness:{type:"integer",minimum:1,maximum:100},count:{type:"integer",minimum:1,maximum:2048}},["id"]),
  run(ctx,{design_id,id,...changes}){
   return mutate(ctx,design_id,design=>{
    const hit=findItem(design,id);if(hit.group!=="fixtures")return {error:id+" is not a light"};
    const locked=editable(hit);if(locked)return {error:locked};
    const row={...hit.row,...changes};
    return {design:applyRows(design,[{group:"fixtures",row}]),result:{updated:summary({group:"fixtures",row},design)}};
   });
  }},
 {name:"set_visibility",permission:"design:write",description:"Show or hide items. Hidden items stay in the show and patch.",
  inputSchema:obj({ids,visible:{type:"boolean"}},["ids","visible"]),
  run(ctx,{design_id,ids:list,visible}){
   return mutate(ctx,design_id,design=>{
    const want=new Set(rowsFor(design,list).map(h=>h.row.id)),flip=rows=>rows&&rows.map(v=>want.has(v.id)?{...v,visible}:v);
    return {design:{...design,fixtures:flip(design.fixtures),plants:flip(design.plants),devices:flip(design.devices),cables:flip(design.cables)},result:{updated:want.size,visible}};
   });
  }},
 {name:"set_locked",permission:"design:write",description:"Lock or unlock lights, plants and boxes against accidental moves.",
  inputSchema:obj({ids,locked:{type:"boolean"}},["ids","locked"]),
  run(ctx,{design_id,ids:list,locked}){
   return mutate(ctx,design_id,design=>{
    const rows=rowsFor(design,list).filter(h=>h.group!=="cables").map(({group,row})=>({group,row:{...row,locked}}));
    return {design:applyRows(design,rows),result:{updated:rows.length,locked}};
   });
  }},
 {name:"convert_strand",permission:"design:write",description:"Turn a light strand into hanging icicles, back into a plain strand, or into a four-sided rectangle.",
  inputSchema:obj({id:{type:"string",minLength:1,maxLength:120},to:{type:"string",enum:["icicles","strand","rectangle"]},dropInches:{type:"integer",enum:[6,12,18]}},["id","to"]),
  run(ctx,{design_id,id,to,dropInches}){
   return mutate(ctx,design_id,design=>{
    const hit=findItem(design,id),f=hit.row;
    if(hit.group!=="fixtures"||f.shape!=="run"||f.plant||!f.points.length)return {error:f.name+" is not a placed, free-standing strand"};
    const locked=editable(hit);if(locked)return {error:locked};
    const plain={...f};delete plain.icicle;delete plain.fmFrequency;let row;
    if(to==="strand")row=plain;
    else if(to==="rectangle"){const r=convertToRectangle(f.points,f.normals,f.normal);if(!r)return {error:"Could not square that strand"};row={...plain,openPath:undefined,points:r.points,normals:r.normals,mount:""}}
    else{
     const drop={6:icicleDrops[0],12:icicleDrops[1],18:icicleDrops[2]}[dropInches];
     const flat=isIcicle(f)?{points:f.points,normals:f.normals}:toIcicle(f.points,f.normals);
     row={...plain,points:flat.points,normals:flat.normals,mount:isIcicle(f)?f.mount:"",icicle:drop||f.icicle||defaultDrop};
    }
    return {design:applyRows(design,[{group:"fixtures",row}]),result:{id,now:to}};
   });
  }},
 {name:"remove_items",permission:"design:write",description:"Permanently remove items from a design. Patched lights are unpatched first; cables attached to removed items are detached. Requires confirm: true.",
  inputSchema:obj({ids,confirm:{type:"boolean",description:"Must be true: confirms the person asked for this removal."}},["ids","confirm"]),
  annotations:{destructiveHint:true},
  run(ctx,{design_id,ids:list,confirm}){
   if(confirm!==true)return {error:"Set confirm to true only after the person agrees to remove these items."};
   return mutate(ctx,design_id,design=>{
    const rows=rowsFor(design,list);
    return {design:removeRows(design,rows),result:{removed:rows.map(h=>h.row.name)}};
   });
  }}
];

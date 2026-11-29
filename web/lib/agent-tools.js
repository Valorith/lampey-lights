// Tools an AI agent can call in the open planner (registered through WebMCP).
// Each `run(api, input)` uses the planner's live state and actions; see useAgentTools in Studio.
// Tools act as the person using the page: edits are undoable, and removal still asks them first.
import {effects} from "./show.js";
import {designCounts,findItem,findItems,summary as summarise} from "./design-query.js";
import {addStrandSchema,guidesTool} from "./strand-tools.js";
import {buildStrand} from "./strand-builder.js";

const ids={type:"array",items:{type:"string",minLength:1,maxLength:120},minItems:1,maxItems:300};
const id={type:"string",minLength:1,maxLength:120};
const hex={type:"string",pattern:"^#[0-9a-fA-F]{6}$"};
const find=(api,key)=>findItem(api.design,key);
const summary=(item,api)=>summarise(item,api.design);
const known=(api,list)=>{for(const key of list)find(api,key)};
function showState(lor){
 if(!lor?.show&&!lor?.sequences?.length)return {loaded:false,sharing:lor?.shareState};
 const seq=lor.activeSeq;
 return {loaded:true,name:lor.show?.name||"Show",sharing:lor.shareState,
  sequences:lor.sequences.map(s=>({file:s.fileName,name:s.name,seconds:Math.round(s.totalCentiseconds)/100,audio:!!s.audioName})),
  open:seq?.fileName||null,playing:!!lor.playing,positionSeconds:Math.round(lor.currentCs||0)/100,durationSeconds:seq?seq.totalCentiseconds/100:0};
}

export const agentTools=[
 {name:"get_overview",
  description:"Summarise the open Lampey Lights show: design name, counts of lights, plants, controller boxes and cables, light zones, the current tab, camera, view toggles, selection, error count and the loaded Light-O-Rama show. Call this first.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true},
  run(api){
   const d=api.design;
   return {design:d.name,tab:api.tab,tabs:api.tabs,camera:api.view,cameras:api.views,toggles:api.toggles,
    counts:designCounts(d),
    zones:[...new Set(d.fixtures.map(f=>f.zone))],selection:api.selection,errors:api.issues.filter(i=>i.level==="error").length,
    canUndo:api.canUndo,canRedo:api.canRedo,show:showState(api.show)};
  }},
 {name:"find_items",
  description:"Search the scene for lights, plants, controller boxes and cables by name or zone. Returns ids to pass to the other tools.",
  inputSchema:{type:"object",properties:{
   query:{type:"string",maxLength:120,description:"Text to match in the name or zone; empty matches everything."},
   kind:{type:"string",enum:["light","plant","box","cable"]},
   visible:{type:"boolean",description:"Only shown (true) or hidden (false) items."},
   limit:{type:"integer",minimum:1,maximum:300,default:50},
   offset:{type:"integer",minimum:0,default:0}},additionalProperties:false},
  annotations:{readOnlyHint:true},
  run(api,input){return findItems(api.design,input)}},
 {name:"get_item",
  description:"Full saved record for one scene item, including its points (metres) and patch settings.",
  inputSchema:{type:"object",properties:{id},required:["id"],additionalProperties:false},annotations:{readOnlyHint:true},
  run(api,{id:key}){const hit=find(api,key);return {...summary(hit,api),record:hit.row}}},
 {name:"get_issues",
  description:"Patch and layout problems the planner has found, such as two lights on one channel or an overloaded pixel port.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true},
  run(api){return {issues:api.issues.map(({id:key,name,message,level})=>({id:key,name,message,level}))}}},
 {name:"select_items",
  description:"Select items in the planner so the person can see them, optionally pointing the 3D camera at them. An empty list clears the selection.",
  inputSchema:{type:"object",properties:{ids:{...ids,minItems:0},frame:{type:"boolean",default:true}},required:["ids"],additionalProperties:false},
  run(api,{ids:list,frame}){known(api,list);api.select(list);if(frame&&list.length)api.frame(list.length===1?list[0]:"");return {selected:list}}},
 {name:"set_visibility",write:true,
  description:"Show or hide items in the scene. Hidden items stay in the show and patch.",
  inputSchema:{type:"object",properties:{ids,visible:{type:"boolean"}},required:["ids","visible"],additionalProperties:false},
  run(api,{ids:list,visible}){known(api,list);api.setVisible(list,visible);return {updated:list.length,visible}}},
 {name:"set_locked",write:true,
  description:"Lock or unlock lights, plants and boxes so they cannot be moved by accident.",
  inputSchema:{type:"object",properties:{ids,locked:{type:"boolean"}},required:["ids","locked"],additionalProperties:false},
  run(api,{ids:list,locked}){known(api,list);api.setLocked(list,locked);return {updated:list.length,locked}}},
 {name:"update_light",write:true,
  description:"Change a light's name, zone, colours, effect, brightness or bulb count. Undoable.",
  inputSchema:{type:"object",properties:{id,name:{type:"string",minLength:1,maxLength:160},zone:{type:"string",minLength:1,maxLength:160},
   color:hex,color2:{...hex,description:"Second colour for the alternating effect."},effect:{type:"string",enum:Object.keys(effects)},
   brightness:{type:"integer",minimum:1,maximum:100},count:{type:"integer",minimum:1,maximum:2048}},required:["id"],additionalProperties:false},
  run(api,{id:key,...changes}){
   const hit=find(api,key);if(hit.group!=="fixtures")throw new Error(key+" is not a light");
   if(hit.row.locked)return {error:hit.row.name+" is locked. Unlock it first with set_locked."};
   const row={...hit.row,...changes};api.updateLight(row);return summary({group:"fixtures",row},api);
  }},
 {name:"convert_strand",write:true,
  description:"Turn a light strand into hanging icicles, back into a plain strand, or into a four-sided rectangle (for outlining a window or door).",
  inputSchema:{type:"object",properties:{id,to:{type:"string",enum:["icicles","strand","rectangle"]},
   dropInches:{type:"integer",enum:[6,12,18],description:"Longest icicle drop."}},required:["id","to"],additionalProperties:false},
  run(api,{id:key,to,dropInches}){
   const hit=find(api,key);
   if(hit.group!=="fixtures"||hit.row.shape!=="run"||hit.row.plant)return {error:hit.row.name+" is not a free-standing light strand"};
   if(hit.row.locked)return {error:hit.row.name+" is locked. Unlock it first with set_locked."};
   if(!hit.row.points.length)return {error:hit.row.name+" has not been placed yet"};
   api.convert(key,to,dropInches);return {id:key,now:to};
  }},
 {name:"set_view",
  description:"Change what the person sees: the planner tab, the 3D camera preset, night or daylight, all lights on, labels, and wiring.",
  inputSchema:{type:"object",properties:{tab:{type:"string",enum:["Layout","Network","Patch","Matrix","Show"]},
   camera:{type:"string",enum:["Street","Street trees","Front","Driveway","Back stairs","Pool","Rear elevation","Overhead"]},
   night:{type:"boolean"},allLightsOn:{type:"boolean",description:"Light every fixture at its own colour, ignoring the show."},
   labels:{type:"boolean"},wiring:{type:"boolean"}},additionalProperties:false},
  run(api,{tab,camera,...toggles}){
   if(tab)api.setTab(tab);
   if(camera){if(tab&&tab!=="Layout")return {error:"Cameras apply to the Layout tab"};api.setTab("Layout");api.goView(camera)}
   for(const [k,v] of Object.entries(toggles))api.setToggle(k,v);
   return {ok:true};
  }},
 {name:"control_show",
  description:"Play, pause, stop or seek the loaded Light-O-Rama sequence, or open another sequence from the show. Lights in the 3D view follow playback.",
  inputSchema:{type:"object",properties:{action:{type:"string",enum:["play","pause","stop","seek","open"]},
   seconds:{type:"number",minimum:0,description:"Position for seek."},sequence:{type:"string",maxLength:300,description:"File name for open."}},required:["action"],additionalProperties:false},
  run(api,{action,seconds,sequence}){
   const lor=api.show;
   if(!lor?.sequences?.length)return {error:"No Light-O-Rama show is loaded. Load one on the Show tab."};
   if(action==="open"){
    const s=lor.sequences.find(x=>x.fileName.toLowerCase()===String(sequence||"").toLowerCase()||x.name?.toLowerCase()===String(sequence||"").toLowerCase());
    if(!s)return {error:"No sequence named "+sequence,sequences:lor.sequences.map(x=>x.fileName)};
    lor.setActiveFile(s.fileName);return {open:s.fileName};
   }
   if(action==="seek"){if(seconds===undefined)return {error:"seek needs seconds"};lor.scrub(seconds*100);return {positionSeconds:seconds}}
   if(action==="stop")lor.stop();else lor.setPlaying(action==="play");
   return {playing:action==="play"};
  }},
 {name:"undo_redo",write:true,
  description:"Undo or redo the last change to the design.",
  inputSchema:{type:"object",properties:{action:{type:"string",enum:["undo","redo"]}},required:["action"],additionalProperties:false},
  run(api,{action}){
   if(action==="undo"?!api.canUndo:!api.canRedo)return {error:"Nothing to "+action};
   api[action]();return {ok:true};
  }},
 guidesTool,
 {name:"add_strand",write:true,
  description:"Draw a new light strand on the house: along a named mount guide (from list_mount_guides), part of one, or through explicit points. It appears selected, unpatched, and can be undone.",
  inputSchema:addStrandSchema,
  run(api,input){
   const res=buildStrand(api.design,input);if(res.error)return res;
   api.addFixture(res.fixture);
   return {added:summary({group:"fixtures",row:res.fixture},api),points:res.fixture.points.length};
  }},
 {name:"remove_items",write:true,
  description:"Ask to remove items from the design. The planner shows the person a confirmation dialog; nothing is removed unless they confirm.",
  inputSchema:{type:"object",properties:{ids},required:["ids"],additionalProperties:false},
  annotations:{consequentialHint:true},
  run(api,{ids:list}){known(api,list);api.remove(list);return {status:"Waiting for the person to confirm in the planner"}}}
];

import test from "node:test";
import assert from "node:assert/strict";
import {defaultDevice,defaultFixture,defaultNet,showSchema} from "../lib/show.js";
import {review} from "../lib/patch.js";
import {hasLinkedFixtures,syncPreviewToDesign} from "../lib/lor-sync.js";

const row=(network,unit,ch)=>({deviceType:"LOR",network,unit,startCh:ch,endCh:ch});
const prop=(id,name,channels,extra={})=>({id,name,stringType:"Traditional",maxChannels:1,pixelCount:0,defaultColor:"#ffffff",channels,points:[],...extra});

function design(){
 const net={...defaultNet(),id:"aux",name:"Aux A",protocol:"lor",source:"USB485",speed:115200};
 const box1={...defaultDevice("aux"),id:"b1",name:"LOR Box 01",model:"ac16",unit:"01"},box2={...defaultDevice("aux"),id:"b2",name:"LOR Box 02",model:"ac16",unit:"02"};
 const light=(id,name,device,port,propId,points)=>({...defaultFixture(),id,name,type:"ac",device,port,mount:"",points,notes:"LOR prop "+propId,reference:`Aux A ${device==="b1"?"01":"02"} Ch ${port}`});
 return showSchema.parse({version:1,name:"House",networks:[net],devices:[box1,box2],fixtures:[
  light("f-bush","small_bush Left","b1",15,"p-bush",[[1,0,1],[2,0,1]]),
  light("f-strip","Strip_Lights","b2",6,"p-strip",[[0,1,0],[3,1,0]]),
  light("f-willow","Left willow","b1",14,"p-willow",[[5,0,2],[6,0,2]]),
  light("f-gone","Old prop","b1",3,"p-gone",[[7,0,0],[8,0,0]]),
  {...defaultFixture(),id:"f-own",name:"My own strand",device:"",points:[[0,0,0],[1,0,0]],notes:""}
 ]});
}
const preview={name:"Christmas 2026",props:[
 prop("p-bush","small_bush Left",[row("Aux A","02",7)]),
 prop("p-strip","Strip_Lights",[]),
 prop("p-willow","Left Evergreen",[row("Aux A","01",14)]),
 prop("p-pole","Porch Pole 1 White",[row("Aux A","02",6)])
]};

test("updating from a newer LOR show keeps every placement and follows the new channels",()=>{
 const before=design();
 const original=structuredClone(before);
 assert.ok(hasLinkedFixtures(before));
 const {design:after,counts,changes}=syncPreviewToDesign(preview,before);
 const get=id=>after.fixtures.find(f=>f.id===id);
 assert.deepEqual(before,original,"previewing an update must not edit the open design");
 for(const f of before.fixtures)assert.deepEqual(get(f.id).points,f.points,f.name+" moved");
 assert.deepEqual([get("f-bush").device,get("f-bush").port],["b2",7],"repatched to its new channel");
 assert.equal(get("f-strip").device,"","a prop without channels is unpatched");
 assert.match(get("f-strip").notes,/No channels in the LOR show/);
 assert.match(get("f-strip").notes,/LOR prop p-strip/,"stays linked for playback");
 assert.equal(get("f-willow").name,"Left Evergreen");
 assert.ok(get("f-gone"),"a prop missing from the show is kept");
 assert.deepEqual(get("f-own"),before.fixtures.find(f=>f.id==="f-own"),"unlinked fixtures are untouched");
 const pole=after.fixtures.find(f=>f.name==="Porch Pole 1 White");
 assert.ok(pole,"new prop added");
 assert.deepEqual([pole.device,pole.port,pole.points.length],["b2",6,0],"on the channel Strip_Lights gave up, unplaced");
 assert.deepEqual(counts,{add:1,repatch:1,unpatch:1,rename:1,orphan:1});
 assert.ok(changes.every(c=>c.name&&c.detail));
 assert.equal(review(after).filter(i=>i.level==="error").length,0,"no channel clashes");
 showSchema.parse(after);
});

test("names can stay as they are, and running the update twice changes nothing more",()=>{
 const once=syncPreviewToDesign(preview,design(),{rename:false});
 assert.equal(once.design.fixtures.find(f=>f.id==="f-willow").name,"Left willow");
 const twice=syncPreviewToDesign(preview,once.design,{rename:false});
 assert.deepEqual(twice.counts,{add:0,repatch:0,unpatch:0,rename:0,orphan:1});
 assert.deepEqual(twice.design,once.design);
});

test("the update follows the preview most sequences share, not an older one in a single sequence",async()=>{
 const {sharedPreview}=await import("../lib/lor-sync.js");
 const old={name:"Christmas 2024",revision:"162",props:[prop("a","A",[])]};
 const current={name:"Christmas 2026",revision:"18",props:[prop("a","A",[]),prop("b","B",[])]};
 assert.equal(sharedPreview([{preview:old},{preview:current},{preview:current},{preview:null}]),current);
 assert.equal(sharedPreview([]),null);
});

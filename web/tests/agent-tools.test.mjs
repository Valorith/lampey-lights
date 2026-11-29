import test from "node:test";
import assert from "node:assert/strict";
import {sample} from "../lib/show.js";
import {agentTools} from "../lib/agent-tools.js";
import {registerTools,runTool,validate} from "../lib/webmcp.js";

const tool=name=>agentTools.find(t=>t.name===name);
function fakeApi(){
 const calls=[],design=sample();
 const api={design,tab:"Layout",tabs:["Layout","Show"],view:"Street",views:["Street"],selection:[],issues:[{id:"x",name:"X",message:"Clash",level:"error"}],
  patchText:f=>"Ch "+f.port,show:null,canUndo:true,canRedo:false,toggles:{night:true,allLightsOn:false,labels:false,wiring:false}};
 for(const k of ["select","frame","setVisible","setLocked","updateLight","convert","remove","setTab","goView","setToggle","undo","redo"])api[k]=(...a)=>calls.push([k,...a]);
 return {api,calls,design};
}

test("every tool has a snake_case name, a description and an object input schema",()=>{
 const names=new Set();
 for(const t of agentTools){
  assert.match(t.name,/^[a-z]+(_[a-z]+)*$/);assert.ok(!names.has(t.name));names.add(t.name);
  assert.ok(t.description.length>20);assert.equal(t.inputSchema.type,"object");
 }
 assert.ok(tool("remove_items").annotations.consequentialHint);
 assert.ok(tool("get_overview").annotations.readOnlyHint);
});

test("input is validated before a tool runs, and failures come back as errors",async()=>{
 const {api,calls,design}=fakeApi();
 assert.match((await runTool(tool("set_visibility"),api,{ids:[]})).error,/visible is required/);
 assert.match((await runTool(tool("update_light"),api,{id:design.fixtures[0].id,color:"red"})).error,/wrong format/);
 assert.match((await runTool(tool("set_view"),api,{camera:"Moon"})).error,/must be one of/);
 assert.match((await runTool(tool("get_item"),api,{id:"nope"})).error,/No item with id nope/);
 assert.match((await runTool(tool("find_items"),api,{extra:1})).error,/not a known field/);
 assert.equal(calls.length,0);
 assert.deepEqual(validate(tool("find_items").inputSchema,{}).value,{limit:50,offset:0});
});

test("agents can read the scene and act through the planner",async()=>{
 const {api,calls,design}=fakeApi();
 const overview=await runTool(tool("get_overview"),api,{});
 assert.equal(overview.counts.lights,design.fixtures.length);
 assert.equal(overview.errors,1);
 const found=await runTool(tool("find_items"),api,{kind:"light",limit:2});
 assert.equal(found.items.length,2);
 assert.equal(found.total,design.fixtures.length);
 const first=found.items[0];
 assert.equal(first.kind,"light");
 await runTool(tool("select_items"),api,{ids:[first.id]});
 await runTool(tool("set_visibility"),api,{ids:[first.id],visible:false});
 const updated=await runTool(tool("update_light"),api,{id:first.id,color:"#ff0000",effect:"twinkle"});
 assert.equal(updated.color,"#ff0000");
 await runTool(tool("set_view"),api,{camera:"Street",allLightsOn:true});
 assert.deepEqual(calls.map(c=>c[0]),["select","frame","setVisible","updateLight","setTab","goView","setToggle"]);
 assert.deepEqual(calls.at(-1),["setToggle","allLightsOn",true]);
 assert.match((await runTool(tool("control_show"),api,{action:"play"})).error,/No Light-O-Rama show/);
 assert.match((await runTool(tool("undo_redo"),api,{action:"redo"})).error,/Nothing to redo/);
});

test("tools register with the browser's model context and unregister on cleanup",async()=>{
 const registered=[];
 globalThis.document={modelContext:{registerTool(t,{signal}){registered.push({t,signal});return Promise.resolve()}}};
 try{
  const {api}=fakeApi();
  const stop=registerTools(agentTools,()=>api);
  assert.equal(registered.length,agentTools.length);
  const overview=await registered.find(r=>r.t.name==="get_overview").t.execute({},{});
  assert.equal(overview.design,api.design.name);
  stop();
  assert.ok(registered.every(r=>r.signal.aborted));
 }finally{delete globalThis.document}
});

test("in the page, agents draw strands from guides and view-only visitors get a clear refusal",async()=>{
 const {api,calls}=fakeApi();
 api.addFixture=row=>calls.push(["addFixture",row]);
 const guides=await runTool(tool("list_mount_guides"),api,{kind:"window"});
 assert.ok(guides.guides.length>0&&guides.guides.every(g=>g.kind==="window"));
 const res=await runTool(tool("add_strand"),api,{mount:guides.guides[0].id,preset:"Mini LED string"});
 assert.equal(res.added.kind,"light");
 assert.equal(calls.at(-1)[0],"addFixture");
 api.canEdit=false;
 assert.match((await runTool(tool("add_strand"),api,{mount:"porch.fascia"})).error,/edit access/);
 assert.ok((await runTool(tool("find_items"),api,{})).total>0,"reading still works");
});

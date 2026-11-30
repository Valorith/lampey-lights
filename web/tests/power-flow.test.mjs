import test from "node:test";
import assert from "node:assert/strict";
import {powerDirection,visibleFlowSpans} from "../lib/power-flow.js";
import {bundlePowerRuns} from "../lib/power-bundles.js";

test("power travels from the source to the load in either storage order",()=>{
 const box={id:"b",model:"ac16"},supply={id:"s",model:"supply"};
 const design={devices:[box,supply],fixtures:[{id:"f",device:"b",port:3}]};
 for(const kind of ["dc","power"]){
  const cable=(from,to)=>({kind,from,to});
  assert.equal(powerDirection(cable("d/b","f/f"),design),1);
  assert.equal(powerDirection(cable("f/f","d/b"),design),-1);
  assert.equal(powerDirection(cable("d/b","d/s"),design),-1);
  assert.equal(powerDirection(cable("d/s","d/b"),design),1);
  box.offPorts=[3];
  assert.equal(powerDirection(cable("f/f","d/b"),design),0);
   assert.equal(powerDirection(cable("f/f","d/b"),design,true),-1);
  assert.equal(powerDirection(cable("d/b","d/s"),design),-1);
  delete box.offPorts;
 }
 assert.equal(powerDirection({kind:"ethernet",from:"d/b",to:"f/f"},design),0);
});

test("a close parallel power run shares only its sustained overlap then keeps its branch",()=>{
 const trunk={id:"trunk",points:[[0,0,0],[4,0,0]]};
 const branch={id:"branch",points:[[0,.08,0],[2,.08,0],[2,.08,2]]};
 const copy={id:"copy",points:[[0,0,0],[1.5,0,0],[4,0,0]]};
 const original=structuredClone([trunk,branch,copy]);
 const parts=bundlePowerRuns([trunk,branch,copy]);
 assert.ok(!parts.has("trunk"));
 assert.deepEqual(parts.get("copy"),[]);
 const tail=parts.get("branch").at(-1);
 assert.deepEqual(tail.points.at(-1),[2,.08,2]);
 assert.ok(Math.abs(tail.offset-1.92)<.09);
 assert.ok(tail.points[0][1]<.001);
 assert.deepEqual([trunk,branch,copy],original);
 assert.equal(bundlePowerRuns([branch,trunk]).has("branch"),false);
});

test("reversed, crossing, distant and briefly adjacent runs keep their own cable and pulse",()=>{
 const trunk={id:"trunk",points:[[0,0,0],[4,0,0]]};
 const others=[
  [[4,.08,0],[0,.08,0]], [[2,0,-2],[2,0,2]], [[0,0,.24],[4,0,.24]],
  [[0,0,.08],[.16,0,.08],[.16,0,1]]
 ];
 for(const points of others)assert.equal(bundlePowerRuns([trunk,{id:"other",points}]).size,0);
});

test("occluded sections interrupt the drawing and preserve pulse phase through bends",()=>{
 const points=[[0,0,0],[0,2,0],[0,2,0],[3,2,0]];
 const {length,spans}=visibleFlowSpans(points,([x,y])=>x>.5&&x<1.5?null:{x,y});
 assert.equal(length,5);
 assert.equal(spans.length,2);
 assert.deepEqual(spans[0].screen[0],{x:0,y:0});
 assert.ok(spans[1].start>=3.5);
 assert.equal(spans[1].end,5);
 assert.deepEqual(spans[1].screen.at(-1),{x:3,y:2});
});

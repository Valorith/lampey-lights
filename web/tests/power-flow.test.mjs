import test from "node:test";
import assert from "node:assert/strict";
import {powerDirection,visibleFlowSpans} from "../lib/power-flow.js";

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
  assert.equal(powerDirection(cable("d/b","d/s"),design),-1);
  delete box.offPorts;
 }
 assert.equal(powerDirection({kind:"ethernet",from:"d/b",to:"f/f"},design),0);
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

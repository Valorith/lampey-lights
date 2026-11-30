import test from "node:test";
import assert from "node:assert/strict";
import {pickLineSnap,parallelBundlePoint} from "../lib/line-handles.js";
import {finishCableRoute} from "../lib/route-edit.js";
import {cablePoints,endpoints,outputPoint} from "../lib/stage.js";

test("snap acquisition and release are measured in screen pixels at every zoom",()=>{
 for(const zoom of [1,8,32]){
  const project=([x,y,z])=>({x:x*zoom,y:y*zoom,z});
  const near={key:"near",point:[8/zoom,0,0]},far={key:"far",point:[10/zoom,0,0]};
  const hidden={key:"hidden",point:[0,0,2]},cursor={x:0,y:0};
  assert.equal(pickLineSnap([far,hidden,near],cursor,project),near);
  assert.equal(pickLineSnap([far,near],cursor,project,"far"),far);
  assert.equal(pickLineSnap([far],{x:-3,y:0},project,"far"),far);
  assert.equal(pickLineSnap([far],{x:-5,y:0},project,"far"),null);
 }
});

test("bundled bend keeps its side through small pointer jitter",()=>{
 const wire=[[0,0,0],[2,0,0]];
 const place=(z,previous)=>parallelBundlePoint([1,0,z],[0,1,0],wire,.02,.02,.18,previous);
 const initial=place(.03);
 assert.deepEqual(place(-.006,initial.sideSign).point,initial.point);
 assert.ok(place(-.05,initial.sideSign).point[2]<0);
});

test("finishing beside a socket preserves its coordinates and waypoint normals",()=>{
 const cable={from:"d/a",to:"d/b",inferred:true},end=[3,2,1];
 const bends=[[0,0,0],[1,1,1],[1.01,1,1],[3.02,2,1],end];
 const route=finishCableRoute(cable,bends,[null,[0,1,0],[1,0,0],[1,0,0],null]);
 assert.deepEqual(route.points,[bends[0],bends[1],end]);
 assert.deepEqual(route.normals,[null,[0,1,0],null]);
 assert.equal(route.inferred,undefined);
 assert.equal(finishCableRoute(cable,[end,end],[null,null]),null);
 assert.equal(finishCableRoute(cable,Array.from({length:161},(_,i)=>[i,0,0]),[]),null);
});

test("moving either controller follows its socket and preserves all interior bends",()=>{
 const device=(id,x)=>({id,name:id,model:"pixie16",point:[x,1,0],normal:[0,0,1]});
 const bend=[1,0,2],cable={from:"d/a",to:"d/b",output:3,points:[[0,0,0],bend,[0,0,0]]};
 for(const [a,b] of [[0,3],[2,3],[2,7]]){
  const design={devices:[device("a",a),device("b",b)],fixtures:[]};
  assert.deepEqual(cablePoints(cable,design),[outputPoint(design.devices[0],3),bend,endpoints(design)[1].point]);
 }
});

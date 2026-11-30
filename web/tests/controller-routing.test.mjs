import test from "node:test";
import assert from "node:assert/strict";
import {Ray,Vector3} from "three";
import {pickLineSnap,parallelBundlePoint} from "../lib/line-handles.js";
import {resolveCableDrag} from "../lib/surface-fit.js";
import {finishCableRoute} from "../lib/route-edit.js";
import {cablePoints,cableVisible,endpoints,outputPoint} from "../lib/stage.js";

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

test("a bend dragged across the house silhouette keeps its depth through sky and background hits",()=>{
 const normal=[0,0,1],anchor=[5.2,4,.045],view=new Vector3(0,0,-1);
 for(const zoom of [20,60,180]){
  const target=new Vector3(5.2+8/zoom,4-6/zoom,.045),eye=new Vector3(0,3,21);
  const ray=new Ray(eye,target.clone().sub(eye).normalize());
  for(const point of [null,ray.at(50,new Vector3()).toArray()]){
   const drag=resolveCableDrag(ray,{point,normal:[0,1,0]},anchor,normal,view,1/zoom);
   assert.ok(target.distanceTo(new Vector3(...drag.point))<1e-6);
   assert.deepEqual(drag.normal,normal);
  }
  const nearby=target.clone().addScaledVector(ray.direction,.06);
  const drag=resolveCableDrag(ray,{point:nearby.toArray(),normal:[0,0,1]},anchor,normal,view,1/zoom);
  assert.ok(nearby.distanceTo(new Vector3(...drag.point))<1e-6);
 }
});

test("bundle side changes after deliberate screen movement at wide and close zoom",()=>{
 const wire=[[0,0,0],[2,0,0]];
 for(const scale of [26,60,180]){
  const project=([x,y,z])=>({x:x*scale,y:z*scale,z:0});
  const position=(pixels,last)=>parallelBundlePoint([1,0,pixels/scale],[0,1,0],wire,.02,.02,.18,last,project);
  const side=position(1).sideSign;
  assert.equal(position(-1,side).sideSign,side);
  assert.equal(position(-3,side).sideSign,-side);
 }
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

test("deselecting a moved controller lead restores its original visibility",()=>{
 const design={devices:[{id:"box"}],fixtures:[{id:"strand",device:"box"}]};
 const state={design,sel:"",mode:"select",wiring:true,wiringFilter:"all"};
 const lead={id:"cord-strand",from:"f/strand",to:"d/box",kind:"power",visible:true};
 for(const cable of [lead,{...lead,inferred:true}]){
  assert.equal(cableVisible(cable,state),false);
  assert.equal(cableVisible(cable,{...state,sel:"box"}),true);
  assert.equal(cableVisible(cable,{...state,wiring:false,sel:cable.id}),true);
 }
 const explicit={...lead,id:"extension"};
 assert.equal(cableVisible(explicit,state),true);
 assert.equal(cableVisible(explicit,{...state,wiring:false}),false);
 assert.equal(cableVisible(explicit,{...state,wiringFilter:"data"}),false);
});

test("selecting a box shows fixture leads only while the light is visible",()=>{
 const light={id:"light",device:"box",visible:false};
 const design={devices:[{id:"box"}],fixtures:[light]};
 const state={design,sel:"box",mode:"select",wiring:false,wiringFilter:"all"};
 const cable={id:"extension",kind:"power",visible:true,from:"d/box",to:"f/light"};
 for(const kind of ["power","dc","pixel"]){
  for(const lead of [{...cable,kind},{...cable,kind,from:cable.to,to:cable.from},{...cable,kind,inferred:true,id:"cord-light"}]){
   assert.equal(cableVisible(lead,state),false);
   assert.equal(cableVisible(lead,{...state,wiring:true,mode:"cable"}),false);
   light.visible=true;
   assert.equal(cableVisible(lead,state),true);
   light.visible=false;
  }
 }
 assert.equal(cableVisible({...cable,to:"d/supply"},state),true);
 assert.equal(cableVisible({...cable,kind:"ethernet"},state),true);
 assert.equal(cableVisible(cable,{...state,sel:cable.id}),true);
});

import test from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry,Mesh} from "three";
import {defaultFixture,sample,showSchema} from "../lib/show.js";
import {mountedFixture} from "../lib/garden.js";
import {defaultCable,cableGroup,dataCableKind} from "../lib/stage.js";
import {copyRows,moveRows,nextName,pasteRows,removeRows,selectionCentre,setIcicleDrop,transformRows} from "../lib/selection.js";
import {lineHandles,locateOnRoute,parallelBundlePoint,tidyWaypoints} from "../lib/line-handles.js";
import {propertySurface} from "../lib/surface-fit.js";
import {bindPropGestures} from "../components/prop-gestures.js";

let n=0;const makeId=()=>"new-"+(++n);
const prop=(design,over={})=>({...defaultFixture(),id:"prop-"+(++n),name:"Star",shape:"star",mount:"",points:[[1,0,4]],normal:[0,1,0],device:design.devices[0].id,...over});

test("copy and paste at the cursor makes unpatched, unlocked copies with fresh names",()=>{
 const design=showSchema.parse(sample()),star=prop(design,{locked:true});design.fixtures.push(star);
 const clip=copyRows(design,[star.id]);
 const {design:next,ids}=pasteRows(design,clip,{to:[3,2,1],normal:[0,0,1],makeId});
 assert.equal(ids.length,1);
 const copy=next.fixtures.find(f=>f.id===ids[0]);
 assert.deepEqual(copy.points,[[3,2,1]]);assert.deepEqual(copy.normal,[0,0,1]);
 assert.equal(copy.device,"");assert.equal(copy.locked,false);assert.equal(copy.name,"Star 2");
 const box=design.devices[0],again=pasteRows(design,copyRows(design,[box.id]),{offset:[1,0,0],makeId}).design.devices.at(-1);
 assert.notEqual(again.unit,box.unit);assert.equal(again.ip,"");assert.equal(again.net,box.net);
 assert.equal(nextName("Porch bush 2",["Porch bush 1","Porch bush 2","Porch bush 3"]),"Porch bush 4");
 assert.ok(showSchema.parse(next));
 // The clipboard is a snapshot; editing the original afterwards does not change it.
 star.points[0][0]=99;assert.equal(clip.items[0].row.points[0][0],1);
});

test("a group pastes with its layout, and a copied plant brings its mounted lights",()=>{
 const design=showSchema.parse(sample()),[a]=design.plants;
 const lights=mountedFixture({...defaultFixture(),id:"wrap",plant:a.id,endPlant:a.id,dressing:"wrap",count:40},design.plants);
 design.fixtures.push(lights);
 const star=prop(design);design.fixtures.push(star);
 const clip=copyRows(design,[a.id,star.id]);
 assert.equal(clip.items.length,3);
 const offset=[2,0,0],{design:next,ids}=pasteRows(design,clip,{offset,makeId});
 assert.equal(ids.length,3);
 const plant=next.plants.find(p=>ids.includes(p.id)),copy=next.fixtures.find(f=>ids.includes(f.id)&&f.shape==="star"),wrap=next.fixtures.find(f=>ids.includes(f.id)&&f.plant);
 assert.deepEqual(plant.point,a.point.map((v,i)=>v+offset[i]));
 assert.deepEqual(copy.points[0],star.points[0].map((v,i)=>v+offset[i]));
 assert.equal(wrap.plant,plant.id);
 assert.ok(Math.abs(wrap.points[0][0]-lights.points[0][0]-2)<1e-6);
 assert.ok(showSchema.parse(next));
});

test("paste respects show limits and moving a group leaves locked items in place",()=>{
 const design=showSchema.parse(sample());
 const full={...design,plants:Array.from({length:150},(_,i)=>({...design.plants[0],id:"p"+i}))};
 assert.match(pasteRows(full,copyRows(full,["p0"]),{offset:[1,0,0]}).error,/150/);
 const a=prop(design),b=prop(design,{locked:true});design.fixtures.push(a,b);
 const moved=moveRows(design,[a.id,b.id],[0,1,0]);
 assert.deepEqual(moved.fixtures.find(f=>f.id===a.id).points[0],[1,1,4]);
 assert.equal(moved.fixtures.find(f=>f.id===b.id),b);
 assert.deepEqual(selectionCentre(design,[a.id,b.id]),[1,0,4]);
});

test("removing several items detaches cables and unpatches lights like a single remove",()=>{
 const design=showSchema.parse(sample()),box=design.devices[0],f=design.fixtures[0];
 design.cables=[{...defaultCable("pixel"),from:"d/"+box.id,to:"f/"+f.id,points:[[0,0,0],[1,0,0]]}];
 const next=removeRows(design,[{group:"devices",row:box},{group:"plants",row:design.plants[0]}]);
 assert.ok(!next.devices.some(d=>d.id===box.id));
 assert.ok(next.fixtures.filter(x=>x.device===box.id).length===0);
 assert.equal(next.cables[0].from,"");
 assert.equal(next.plants.length,design.plants.length-1);
});

test("grab dots sit on each bend, with insert dots spread along the fitted route",()=>{
 const points=[[0,0,0],[4,0,0],[4,0,.1]];
 const path=[[0,0,0],[2,1,0],[4,0,0],[4,0,.1]];
 const handles=lineHandles(points,path,{fixed:[0]});
 assert.deepEqual(handles.filter(h=>h.kind==="point").map(h=>[h.index,h.fixed]),[[0,true],[1,false],[2,false]]);
 const inserts=handles.filter(h=>h.kind==="insert");
 assert.ok(inserts.length>=3&&inserts.every(h=>h.index===1));
 // In-between dots follow the drawn route, not the straight chord.
 assert.ok(inserts.some(h=>h.point[1]>.5));
 assert.equal(lineHandles(points,path,{insertable:false}).length,3);
});

test("a dot near a wall tucks into the base of the wall",()=>{
 const ground=new Mesh(new BoxGeometry(10,.2,10));ground.position.set(0,-.1,0);ground.updateMatrixWorld();
 const wall=new Mesh(new BoxGeometry(10,3,.3));wall.position.set(0,1.5,-1);wall.updateMatrixWorld();
 const surface=propertySurface([ground,wall]);
 const onGround=surface.crease([0,.045,-.6],[0,1,0]);
 assert.ok(onGround,"finds the wall");
 assert.ok(Math.abs(onGround.point[2]-(-.85))<.06,"against the wall face");
 assert.ok(onGround.point[1]>0&&onGround.point[1]<.1,"on the ground");
 const onWall=surface.crease([2,.3,-.805],[0,0,1]);
 assert.ok(onWall&&onWall.point[1]<.1&&Math.abs(onWall.point[2]-onGround.point[2])<.01);
 assert.equal(surface.crease([0,.045,3],[0,1,0]),null);
});

test("a plain drag orbits; Ctrl + drag moves the prop",()=>{
 const surface=new EventTarget(),viewport=new EventTarget();viewport.dataset={};
 surface.setPointerCapture=()=>{};surface.hasPointerCapture=()=>false;surface.releasePointerCapture=()=>{};
 globalThis.window=new EventTarget();globalThis.cancelAnimationFrame=()=>{};
 const row={id:"a",locked:false},grabs=[];
 const dispose=bindPropGestures(surface,viewport,{selected:()=>null,grab:()=>{grabs.push(1);return {prop:{row},offset:{x:0,y:0}}},select:()=>{},place:()=>null,preview:()=>{},commit:()=>{}});
 const press=(over)=>{const e=new Event("pointerdown",{cancelable:true});Object.assign(e,{isPrimary:true,button:0,pointerId:1,clientX:0,clientY:0,pointerType:"mouse",shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,...over});surface.dispatchEvent(e);const up=new Event("pointerup");Object.assign(up,{pointerId:1});surface.dispatchEvent(up);return e.defaultPrevented};
 try{
  assert.equal(press({}),false);assert.equal(grabs.length,0);
  assert.equal(press({ctrlKey:true}),true);
  assert.equal(press({metaKey:true}),true);
  assert.equal(press({ctrlKey:true,shiftKey:true}),false);
  assert.equal(press({pointerType:"touch"}),false,"touch only drags the selected prop");
 }finally{dispose();delete globalThis.window;delete globalThis.cancelAnimationFrame}
});

test("sliding bead projection, parallel cable bundling, route tidying, and cable categories",()=>{
 const waypoints=[[0,0,0],[4,0,0],[4,0,4]];
 const path=[[0,0,0],[2,0,0],[4,0,0],[4,0,2],[4,0,4]];
 const toScreen=([x,,z])=>({x:x*20,y:z*20,z:0});
 const hit1=locateOnRoute(waypoints,path,40,3,toScreen,15);
 assert.ok(hit1&&hit1.index===1&&Math.abs(hit1.point[0]-2)<.01);
 const hit2=locateOnRoute(waypoints,path,83,50,toScreen,15);
 assert.ok(hit2&&hit2.index===2&&Math.abs(hit2.point[2]-2.5)<.01);
 assert.equal(locateOnRoute(waypoints,path,200,200,toScreen,15),null);

 // Parallel bundling offsets side-by-side on whichever side the cursor approaches from.
 const left=parallelBundlePoint([2,0,-.12],[0,1,0],[[0,0,0],[4,0,0]],.02,.02,.22);
 const right=parallelBundlePoint([2,0,.12],[0,1,0],[[0,0,0],[4,0,0]],.02,.02,.22);
 assert.ok(left&&right);
 assert.ok(left.point[2]<0&&right.point[2]>0,"offsets on the cursor's side");
 assert.ok(Math.abs(Math.abs(left.point[2])-.056)<.005,"leaves clean visible spacing between bundled cables");

 // Tidying removes collinear redundant points while keeping corners and endpoints.
 const tidied=tidyWaypoints([[0,0,0],[1,0,0],[2,0,0],[4,0,0],[4,0,3]],[null,null,null,null,null]);
 assert.deepEqual(tidied.points,[[0,0,0],[4,0,0],[4,0,3]]);

 // Cable categorization and data link inference.
 assert.equal(cableGroup("power"),"power");
 assert.equal(cableGroup("dc"),"power");
 assert.equal(cableGroup("ethernet"),"data");
 assert.equal(cableGroup("lor"),"data");
 assert.equal(cableGroup("pixel"),"pixel");
 assert.equal(dataCableKind({model:"pixcon"},{protocol:"sacn"}),"ethernet");
 assert.equal(dataCableKind({model:"edge"},{protocol:"sacn"}),"differential");
 assert.equal(dataCableKind({model:"pixie16"},{protocol:"elor"}),"lor");
});

test("devices support visible flag and duplicating strands or ground-seated trees preserves geometry",()=>{
 const design=showSchema.parse(sample());
 assert.equal(design.devices[0].visible,true);
 const hidden={...design,devices:[{...design.devices[0],visible:false}]};
 assert.equal(showSchema.parse(hidden).devices[0].visible,false);

 // Duplicating a multi-point strand keeps its exact shape offset cleanly.
 const strand=design.fixtures.find(f=>f.shape==="run"&&f.points.length>1);
 const sClip=copyRows(design,[strand.id]);
 const sPasted=pasteRows(design,sClip,{offset:[1.2,0,0],makeId});
 const sCopy=sPasted.design.fixtures.find(f=>f.id===sPasted.ids[0]);
 assert.equal(sCopy.points.length,strand.points.length);
 assert.ok(Math.abs(sCopy.points[0][0]-(strand.points[0][0]+1.2))<1e-6);

 // Pasting a tree re-seats onto the terrain callback even if the target point is elevated.
 const [tree]=design.plants;
 const tClip=copyRows(design,[tree.id]);
 const tPasted=pasteRows(design,tClip,{to:[tree.point[0]+2,5.5,tree.point[2]],ground:p=>[p[0],-1.2,p[2]],makeId});
 const tCopy=tPasted.design.plants.find(p=>p.id===tPasted.ids[0]);
 assert.deepEqual(tCopy.point,[tree.point[0]+2,-1.2,tree.point[2]]);
 assert.ok(showSchema.parse(tPasted.design));
});

test("scaling or turning a multi-selection changes every unlocked prop by the same amount",()=>{
 const design=showSchema.parse(sample());
 const a=prop(design,{size:1}),b=prop(design,{size:2,rotation:350}),locked=prop(design,{size:1,locked:true});
 design.fixtures.push(a,b,locked);
 const plant=design.plants[0],box=design.devices.find(d=>d.point),strand=design.fixtures.find(f=>f.shape==="run"&&f.points.length);
 const ids=[a.id,b.id,locked.id,plant.id,box.id,strand.id];
 const scaled=transformRows(design,ids,"scale",1.5),row=id=>scaled.fixtures.find(f=>f.id===id);
 assert.equal(row(a.id).size,1.5);assert.equal(row(b.id).size,3);
 assert.equal(row(locked.id),locked);assert.equal(row(strand.id),strand);
 assert.ok(Math.abs(scaled.plants.find(p=>p.id===plant.id).height-plant.height*1.5)<1e-9);
 assert.equal(scaled.devices.find(d=>d.id===box.id).scale,(box.scale??1)*1.5);
 const turned=transformRows(design,ids,"rotate",15);
 assert.equal(turned.fixtures.find(f=>f.id===a.id).rotation,15);
 assert.equal(turned.fixtures.find(f=>f.id===b.id).rotation,5);
 assert.equal(transformRows(design,[strand.id],"scale",2),design);
});

test("icicle length applies to every unlocked icicle strand in the selection",()=>{
 const design=showSchema.parse(sample());
 const ice=over=>({...defaultFixture(),id:"ice-"+(++n),shape:"run",points:[[0,2.5,1],[3,2.5,1]],icicle:.15,...over});
 const a=ice(),b=ice({icicle:.3}),locked=ice({locked:true});design.fixtures.push(a,b,locked);
 const next=setIcicleDrop(design,[a.id,b.id,locked.id],.45),drop=id=>next.fixtures.find(f=>f.id===id).icicle;
 assert.equal(drop(a.id),.45);assert.equal(drop(b.id),.45);assert.equal(drop(locked.id),.15);
});

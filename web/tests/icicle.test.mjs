import test from "node:test";
import assert from "node:assert/strict";
import {defaultFixture,showSchema,sample} from "../lib/show.js";
import {icicleBulbs,icicleEnds,isIcicle,toIcicle} from "../lib/icicle.js";
import {mergeFixturesVisually,syncVisualGroupGeometry} from "../lib/visual-merge.js";

const close=(a,b,t=1e-3)=>Math.abs(a-b)<t;

test("converting a sloped strand hangs icicles level from its highest end",()=>{
 const flat=toIcicle([[0,2,1],[1,2.2,1.05],[3,2.5,1]],[[0,0,1],[0,0,1],[0,0,1]]);
 assert.equal(flat.points.length,2);
 assert.ok(flat.points.every(p=>close(p[1],2.5)));
 assert.ok(close(flat.points[0][0],0)&&close(flat.points[1][0],3));
 // A strand around a corner keeps its plan, levelled.
 const corner=toIcicle([[0,2,0],[2,2.1,0],[2,2,-2]]);
 assert.equal(corner.points.length,3);
 assert.ok(corner.points.every(p=>close(p[1],2.1)));
});

test("icicle bulbs hang below the strand on varied drops, keeping the bulb count",()=>{
 const bulbs=icicleBulbs([[0,2,0],[3,2,0]],70,.3);
 assert.equal(bulbs.length,70);
 assert.ok(bulbs.every(p=>p[1]<2&&p[1]>=2-.3-.031&&p[0]>=0&&p[0]<=3));
 const xs=new Set(bulbs.map(p=>p[0].toFixed(3)));
 assert.ok(xs.size>15,"bulbs spread across many drops");
 // Merged strands interleave on the same drops.
 const a=icicleBulbs([[0,2,0],[3,2,0]],20,.3,0,2),b=icicleBulbs([[0,2,0],[3,2,0]],20,.3,1,2);
 assert.notDeepEqual(a,b);
});

test("dragging an icicle end stretches it left or right at the same height and snaps to nearby ends",()=>{
 const f={...defaultFixture(),shape:"run",points:[[0,2.5,1],[3,2.5,1]],icicle:.3};
 assert.ok(isIcicle(f));
 const info=icicleEnds(f);
 assert.equal(info.sides.length,2);
 const right=info.resize(1,[4.2,1.7,1.4],{});
 assert.deepEqual(right.points[0],[0,2.5,1]);
 assert.ok(close(right.points[1][0],4.2)&&close(right.points[1][1],2.5)&&close(right.points[1][2],1));
 assert.ok(close(right.width,4.2));
 const left=info.resize(0,[-.95,3,1],{snapEdges:[{a:[-1.05,1,1.02],b:[-1.05,2.6,1.02],label:"Window 2"}]});
 assert.ok(close(left.points[0][0],-1.05));
 assert.equal(left.snappedTo,"Window 2");
 // It never shrinks past the other end.
 const tiny=info.resize(0,[5,2.5,1],{});
 assert.ok(tiny.points[0][0]<3);
});

test("the icicle style survives a save and follows visually merged siblings",()=>{
 const design=sample();
 const runs=design.fixtures.filter(f=>f.shape==="run"&&!f.plant&&f.points.length>1).slice(0,2);
 const flat=toIcicle(runs[0].points,runs[0].normals);
 design.fixtures=design.fixtures.map(f=>f.id===runs[0].id?{...f,points:flat.points,normals:flat.normals,icicle:.45}:f);
 const saved=showSchema.parse(JSON.parse(JSON.stringify(design)));
 assert.equal(saved.fixtures.find(f=>f.id===runs[0].id).icicle,.45);
 const merged=mergeFixturesVisually(saved,[runs[0].id,runs[1].id],runs[0].id).design;
 const lead=merged.fixtures.find(f=>f.id===runs[0].id);
 const synced=syncVisualGroupGeometry(merged,{...lead,icicle:.15});
 assert.equal(synced.fixtures.find(f=>f.id===runs[1].id).icicle,.15);
});

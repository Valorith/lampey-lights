import test from "node:test";
import assert from "node:assert/strict";
import {defaultFixture,sample,showSchema} from "../lib/show.js";
import {windowFrames,windowOutlines} from "../lib/window-mounts.js";
import {collectSnapEdges,convertToRectangle,detectRectangle,nearestWindowMount,resizeRectangleSide} from "../lib/strand-rect.js";
import {findOverlappingFixture,mergeFixturesVisually,syncVisualGroupGeometry,unmergeFixturesVisually,visualGroupMembers} from "../lib/visual-merge.js";
import {applyRows,copyRows,pasteRows,translateRow} from "../lib/selection.js";

test("detectRectangle and resizeRectangleSide support 4-side dragging with magnetic snapping",()=>{
 const pts=[[0,1,2],[0,3,2],[2,3,2],[2,1,2],[0,1,2]];
 const norms=pts.map(()=>[0,0,1]);
 const rect=detectRectangle(pts,norms);
 assert.ok(rect,"detects closed 5-point wall rectangle");
 assert.equal(rect.sides.length,4);
 assert.ok(Math.abs(rect.width-2)<1e-4&&Math.abs(rect.height-2)<1e-4);

 // Drag bottom edge (side index 2: [2,1,2] -> [0,1,2]) downward to y=0.25 with a snap edge at y=0.20.
 const bottomSide=rect.sides.find(s=>s.vertical&&s.mid[1]<1.5);
 assert.ok(bottomSide,"identifies bottom side");
 const snapEdges=[{a:[-0.1,0.2,2.03],b:[2.1,0.2,2.03],mid:[1,0.2,2.03],along:[1,0,0],label:"Window 1 Blue"}];
 const resized=resizeRectangleSide(rect,bottomSide.index,[1,0.26,2],{snapEdges,snapTol:0.14});
 assert.equal(resized.snappedTo,"Window 1 Blue");
 assert.ok(Math.abs(resized.points[0][1]-0.2)<1e-4,"bottom-left snapped to y=0.2");
 assert.ok(Math.abs(resized.points[3][1]-0.2)<1e-4,"bottom-right snapped to y=0.2");
 assert.ok(Math.abs(resized.points[1][1]-3)<1e-4,"top edge stayed stationary");
 assert.ok(Math.abs(resized.height-2.8)<1e-4);

 // Rejects open 2-point lines.
 assert.equal(detectRectangle([[0,1,2],[2,1,2]]),null);
});

test("convertToRectangle squares rough multi-point strands and clears recessed depth",()=>{
 const rough=[[0,1,1.95],[0.08,2.4,2.01],[1.1,2.9,2.04],[1.85,2.7,2.02],[1.9,1.05,1.98],[0.05,1.02,1.97]];
 const conv=convertToRectangle(rough,null,[0,0,1]);
 assert.ok(conv&&conv.points.length===5);
 assert.ok(conv.points.every(p=>Math.abs(p[2]-2.04)<1e-4),"uses outermost front plane depth");
 const rect=detectRectangle(conv.points,conv.normals);
 assert.ok(rect,"converted shape is detected as an adjustable rectangle");
 assert.ok(Math.abs(rect.width-1.9)<0.02&&Math.abs(rect.height-1.9)<0.02);

 // nearestWindowMount snaps cleanly to a nearby measured house window.
 const wf=windowFrames[0];
 const wPts=windowOutlines[wf.id].map(p=>[p[0]+0.05,p[1]-0.08,p[2]]);
 const hit=nearestWindowMount(wPts);
 assert.ok(hit&&hit.id===wf.id&&hit.points.length===5);
});

test("overlapping light sets prompt visual merge while preserving independent channels and synced geometry",()=>{
 const design=showSchema.parse(sample());
 const blue={...defaultFixture(),id:"win-blue",name:"Window 1 Blue",color:"#5599ff",device:design.devices[0].id,port:9,points:[[0,1,2.03],[0,3,2.03],[1.5,3,2.03],[1.5,1,2.03],[0,1,2.03]],normals:Array(5).fill([0,0,1])};
 const red={...defaultFixture(),id:"win-red",name:"Window 1 Red",color:"#ff4444",device:design.devices[0].id,port:10,points:[[0.15,1.2,2.02],[0.15,2.7,2.02],[1.35,2.7,2.02],[1.35,1.2,2.02],[0.15,1.2,2.02]],normals:Array(5).fill([0,0,1])};
 design.fixtures.push(blue,red);

 // Detect overlap automatically.
 const overlap=findOverlappingFixture(design,red.id);
 assert.equal(overlap?.id,blue.id);

 // Merge visually onto blue's exact geometry.
 const merged=mergeFixturesVisually(design,[red.id,blue.id],blue.id,()=>"vg-win1");
 assert.ok(merged&&merged.count===2&&merged.groupId==="vg-win1");
 const mBlue=merged.design.fixtures.find(f=>f.id===blue.id);
 const mRed=merged.design.fixtures.find(f=>f.id===red.id);
 assert.deepEqual(mRed.points,mBlue.points,"both share the exact combined visual path");
 assert.equal(mRed.port,10,"red keeps its own independent channel");
 assert.equal(mBlue.port,9,"blue keeps its own independent channel");
 assert.equal(mRed.color,"#ff4444");
 assert.equal(mBlue.color,"#5599ff");
 assert.equal(visualGroupMembers(merged.design,mRed).length,2);
 assert.equal(findOverlappingFixture(merged.design,mRed.id),null,"already-merged siblings do not re-prompt");
 assert.ok(showSchema.parse(merged.design));

 // Moving red via applyRows automatically moves blue in lockstep.
 const movedRed=translateRow("fixtures",mRed,[0,0.5,0]);
 const afterMove=applyRows(merged.design,[{group:"fixtures",row:movedRed}]);
 assert.deepEqual(afterMove.fixtures.find(f=>f.id===blue.id).points,movedRed.points);

 // Direct syncVisualGroupGeometry also syncs rectangle resizes.
 const resizedRed={...movedRed,points:movedRed.points.map(p=>[p[0]+0.2,p[1],p[2]])};
 const afterSync=syncVisualGroupGeometry(afterMove,resizedRed);
 assert.deepEqual(afterSync.fixtures.find(f=>f.id===blue.id).points,resizedRed.points);

 // Pasting a copy of a merged strand creates an independent unmerged strand.
 const pasted=pasteRows(afterSync,copyRows(afterSync,[red.id]),{offset:[2,0,0],makeId:()=>"copy-1"});
 assert.equal(pasted.design.fixtures.find(f=>f.id==="copy-1").visualGroup,undefined);

 // collectSnapEdges excludes specified IDs cleanly.
 const edges=collectSnapEdges(merged.design,[red.id,blue.id]);
 assert.ok(edges.every(e=>e.label!=="Window 1 Red"&&e.label!=="Window 1 Blue"));

 // Unmerging dissolves the 2-member visual group cleanly.
 const separated=unmergeFixturesVisually(afterSync,[red.id]);
 assert.equal(separated.fixtures.find(f=>f.id===red.id).visualGroup,undefined);
 assert.equal(separated.fixtures.find(f=>f.id===blue.id).visualGroup,undefined);
 assert.ok(showSchema.parse(separated));
});

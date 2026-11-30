import test from "node:test";
import assert from "node:assert/strict";
import {bushChoices,bushNetLayout,bushPlant,canopyEnvelope,fitBushNet,strandToBush} from "../lib/bush-net.js";
import {plantMesh} from "../components/plant-mesh.js";
import {sample,showSchema,wirePoints} from "../lib/show.js";
import {moveProp,rotateProp,scaleProp,updateProp} from "../lib/prop-transform.js";

test("turning a strand into a bush keeps its circuit, show settings and placement status",()=>{
 const design=sample(),strand={...design.fixtures[0],points:[[0,2,4],[3,3,6]],notes:"LOR prop 15"};
 const bush=strandToBush(strand,([x,,z])=>[x,-1,z]);
 assert.deepEqual(bush.points,[[1.5,-1,5]]);
 for(const key of ["id","name","device","port","count","color","effect","brightness","notes"])assert.equal(bush[key],strand[key]);
 assert.deepEqual(strandToBush({...strand,points:[]}).points,[]);
 assert.equal(strandToBush({...strand,locked:true}),null);
 assert.equal(bushPlant(bush).id,strand.id);
 const saved=showSchema.parse({...design,fixtures:[bush]}).fixtures[0];
 assert.deepEqual(wirePoints(saved),bushNetLayout(bush).bulbs);
});

test("the draped net has one distinct knot per lamp and follows a moved, rotated or resized bush",()=>{
 const base=strandToBush(sample().fixtures[0]),point=[0,0,0];
 for(const count of [1,2,15,57,100,2048]){
  const f={...base,points:[point],count,size:1};
  const {bulbs,wire}=bushNetLayout(f);
  assert.equal(bulbs.length,count);
  const knots=new Set(wire.map(p=>p.join(",")));
  assert.equal(new Set(bulbs.map(p=>p.join(","))).size,count);
  assert.ok(bulbs.every(p=>p.every(Number.isFinite)&&knots.has(p.join(","))));
  assert.equal(wire.length%2,0);
  assert.ok(Math.min(...wire.map(p=>p[1]))<.35&&Math.max(...wire.map(p=>p[1]))>1);
 }
 const f={...base,points:[point],count:64,size:1},first=wirePoints(f)[0];
 const transformed=rotateProp({row:scaleProp({row:moveProp({row:f,group:"fixtures"},[2,1,-3]),group:"fixtures"},2)},90);
 const actual=wirePoints(transformed)[0],expected=[2+2*first[2],1+2*first[1],-3-2*first[0]];
 assert.ok(actual.every((v,i)=>Math.abs(v-expected[i])<1e-8));
});

test("fit to bush follows the chosen boxwood and samples its actual crown",()=>{
 const design=showSchema.parse(sample()),plant=design.plants.find(p=>p.kind==="shrub");
 const bush={...strandToBush(design.fixtures[0]),points:[plant.point]};
 assert.equal(bushChoices(bush,design.plants)[0].id,plant.id);
 assert.equal(fitBushNet(bush,{...plant,kind:"birch"}),null);
 const fitted=fitBushNet(bush,plant);
 const updated={...plant,width:2.9,height:.87,rotation:-38,point:[1,-1,3]};
 const moved=updateProp({...design,fixtures:[fitted]},"plants",updated);
 const saved=showSchema.parse(JSON.parse(JSON.stringify(moved))).fixtures[0];
 assert.equal(saved.plant,plant.id);
 assert.equal(saved.port,bush.port);
 assert.deepEqual(saved.points,[updated.point]);
 assert.equal(saved.rotation,322);
 assert.ok(Math.abs(bushPlant(saved).width-updated.width)<1e-9);
 const mesh=plantMesh(updated),leaf=mesh.children[0],envelope=canopyEnvelope(leaf.geometry.attributes.position.array);
 const net=bushNetLayout(saved,true,envelope,updated);
 assert.notDeepEqual(net.bulbs,wirePoints(saved));
 assert.ok(net.bulbs.every(p=>p.every(Number.isFinite)));
 assert.equal(net.bulbs.length,saved.count);
 const refit=fitBushNet(saved,design.plants.find(p=>p.kind==="shrub"&&p.id!==plant.id));
 assert.notEqual(refit.plant,plant.id);
 assert.equal(refit.id,saved.id);
 leaf.geometry.dispose();leaf.material.dispose();
});

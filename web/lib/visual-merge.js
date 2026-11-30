// Visual merge: combine overlapping light fixtures into one shared visual string/shape
// while preserving each fixture's distinct channel, patching, color, and sequence reactivity.
import {fixtureRectangle} from "./strand-rect.js";

const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

function boundsOf(f){
 if(!f?.points?.length)return null;
 let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
 for(const p of f.points){
  if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];
  if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];
  if(p[2]<z0)z0=p[2];if(p[2]>z1)z1=p[2];
 }
 return {min:[x0,y0,z0],max:[x1,y1,z1],center:[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2],size:[x1-x0,y1-y0,z1-z0]};
}

function pointToSegDist(p,a,b){
 const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
 const len2=ab[0]*ab[0]+ab[1]*ab[1]+ab[2]*ab[2];
 if(len2<1e-8)return dist(p,a);
 const t=Math.max(0,Math.min(1,((p[0]-a[0])*ab[0]+(p[1]-a[1])*ab[1]+(p[2]-a[2])*ab[2])/len2));
 return dist(p,[a[0]+ab[0]*t,a[1]+ab[1]*t,a[2]+ab[2]*t]);
}

function avgPathDist(ptsA,ptsB){
 if(!ptsA.length||ptsB.length<2)return Infinity;
 let sum=0;
 for(const p of ptsA){
  let best=Infinity;
  for(let i=1;i<ptsB.length;i++){
   const d=pointToSegDist(p,ptsB[i-1],ptsB[i]);
   if(d<best)best=d;
  }
  sum+=best;
 }
 return sum/ptsA.length;
}

function bboxOverlapScore(a,b,pad=0.22){
 // Check if bounding boxes overlap (with small tolerance for wall depth differences).
 const ox=Math.min(a.max[0],b.max[0])+pad-Math.max(a.min[0],b.min[0]);
 const oy=Math.min(a.max[1],b.max[1])+pad-Math.max(a.min[1],b.min[1]);
 const oz=Math.min(a.max[2],b.max[2])+pad-Math.max(a.min[2],b.min[2]);
 if(ox<=0||oy<=0||oz<=0)return 0;
 // 2D overlap fraction on the two largest axes of `a`.
 const axes=[0,1,2].sort((i,j)=>Math.max(a.size[j],b.size[j])-Math.max(a.size[i],b.size[i]));
 const [i0,i1]=axes;
 const areaA=Math.max(0.04,(a.size[i0]+0.05)*(a.size[i1]+0.05));
 const areaB=Math.max(0.04,(b.size[i0]+0.05)*(b.size[i1]+0.05));
 const interX=Math.max(0,Math.min(a.max[i0],b.max[i0])-Math.max(a.min[i0],b.min[i0]));
 const interY=Math.max(0,Math.min(a.max[i1],b.max[i1])-Math.max(a.min[i1],b.min[i1]));
 const inter=interX*interY;
 return inter/Math.min(areaA,areaB);
}

// Find another visible fixture that strongly overlaps `fixtureId` (for prompting visual merge).
export function findOverlappingFixture(design,fixtureId){
 const f=design?.fixtures?.find(x=>x.id===fixtureId);
 if(!f||!f.visible||!f.points.length||f.plant)return null;
 const bA=boundsOf(f);
 let best=null;
 for(const other of design.fixtures){
  if(other.id===f.id||!other.visible||!other.points.length||other.plant)continue;
  if(f.visualGroup&&f.visualGroup===other.visualGroup)continue;
  if(other.shape!==f.shape)continue;
  if(f.shape==="run"){
   const bB=boundsOf(other);
   const centerDist=dist(bA.center,bB.center);
   if(centerDist>Math.max(bA.size[0],bA.size[1],bA.size[2],bB.size[0],bB.size[1],bB.size[2])+0.5)continue;
   const overlap=bboxOverlapScore(bA,bB,0.28);
   const pathD=Math.min(avgPathDist(f.points,other.points),avgPathDist(other.points,f.points));
   if(pathD<0.32||overlap>=0.48){
    const score=pathD<0.32?pathD:Math.max(0.05,0.45-overlap*0.3);
    if(!best||score<best.score)best={other,score};
   }
  }else{
   const d=dist(f.points[0],other.points[0]);
   if(d<0.42&&(!best||d<best.score))best={other,score:d};
  }
 }
 return best?best.other:null;
}

// Return all fixtures sharing `f`'s visualGroup (including `f`), sorted deterministically.
export function visualGroupMembers(design,f){
 if(!f?.visualGroup||!design?.fixtures)return f?[f]:[];
 return design.fixtures.filter(x=>x.visualGroup===f.visualGroup);
}

function copyShapeFrom(target,row){
 if(target.shape==="run"){
  return {
   ...row,
   shape:"run",
   points:target.points.map(p=>[...p]),
   normals:target.normals?target.normals.map(n=>n?[...n]:null):undefined,
   mount:target.mount||"",
   icicle:target.icicle,
   openPath:target.openPath,
   fmFrequency:row.fmFrequency&&!target.icicle&&fixtureRectangle(target)?row.fmFrequency:undefined,
   plant:undefined,endPlant:undefined,dressing:undefined
  };
 }
 return {
  ...row,
  shape:target.shape,
  points:target.points.map(p=>[...p]),
  normal:target.normal?[...target.normal]:target.normal,
  yaw:target.yaw,
  size:target.size,
  rotation:target.rotation,
  mount:""
 };
}

// Visually merge `ids` onto `targetId`'s geometry under a shared `visualGroup` ID.
// All fixtures retain their independent IDs, patching, colors, and LOR channel bindings.
export function mergeFixturesVisually(design,ids,targetId,makeGroupId=()=>crypto.randomUUID()){
 const unique=[...new Set(ids)];
 const target=design.fixtures.find(x=>x.id===targetId)||design.fixtures.find(x=>unique.includes(x.id)&&x.points.length);
 if(!target||!target.points.length)return null;
 // Include any existing visualGroup members of any involved fixture so merging chains cleanly.
 const existingGroups=new Set(design.fixtures.filter(x=>unique.includes(x.id)&&x.visualGroup).map(x=>x.visualGroup));
 const memberIds=new Set(unique);
 for(const x of design.fixtures)if(x.visualGroup&&existingGroups.has(x.visualGroup))memberIds.add(x.id);
 const eligible=design.fixtures.filter(x=>memberIds.has(x.id)&&x.shape===target.shape&&!x.plant);
 if(eligible.length<2)return null;
 const groupId=target.visualGroup||makeGroupId();
 const eligibleSet=new Set(eligible.map(x=>x.id));
 const fixtures=design.fixtures.map(x=>{
  if(!eligibleSet.has(x.id))return x;
  return {...copyShapeFrom(target,x),visualGroup:groupId};
 });
 return {design:{...design,fixtures},groupId,count:eligible.length,targetName:target.name};
}

// Remove `ids` from their visual group(s), dissolving any group left with only 1 member.
export function unmergeFixturesVisually(design,ids){
 const drop=new Set(ids);
 const affectedGroups=new Set(design.fixtures.filter(x=>drop.has(x.id)&&x.visualGroup).map(x=>x.visualGroup));
 if(!affectedGroups.size)return design;
 let fixtures=design.fixtures.map(x=>drop.has(x.id)?{...x,visualGroup:undefined}:x);
 for(const g of affectedGroups){
  const left=fixtures.filter(x=>x.visualGroup===g);
  if(left.length<=1)fixtures=fixtures.map(x=>x.visualGroup===g?{...x,visualGroup:undefined}:x);
 }
 return {...design,fixtures};
}

// Whenever a merged fixture's geometry is edited/moved/resized, keep all siblings in its visualGroup in lockstep.
export function syncVisualGroupGeometry(design,updatedRow){
 if(!updatedRow?.visualGroup||!design?.fixtures)return design;
 const g=updatedRow.visualGroup;
 const siblings=design.fixtures.filter(x=>x.visualGroup===g&&x.id!==updatedRow.id&&!x.locked);
 if(!siblings.length)return design;
 return {
  ...design,
  fixtures:design.fixtures.map(x=>{
   if(x.id===updatedRow.id)return updatedRow;
   if(x.visualGroup===g&&!x.locked&&x.shape===updatedRow.shape)return {...copyShapeFrom(updatedRow,x),visualGroup:g};
   return x;
  })
 };
}

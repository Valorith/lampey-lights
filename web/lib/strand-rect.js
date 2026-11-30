import {guideNormal,windowFrames,windowOutlines} from "./window-mounts.js";
import {planeBasis} from "./draw-tools.js";

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const len=a=>Math.hypot(a[0],a[1],a[2]);
const unit=a=>{const l=len(a);return l>1e-8?scale(a,1/l):[0,0,1]};
const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const dist=(a,b)=>len(sub(a,b));
const r4=v=>Math.round(v*10000)/10000;
const cleanPt=p=>[r4(p[0]),r4(p[1]),r4(p[2])];

export function isClosedLoop(points){
 return points?.length>=4&&dist(points[0],points[points.length-1])<0.01;
}

// Detect whether a run fixture's points form a planar 4-corner rectangle (closed 5-pt loop or 4-pt loop).
export function detectRectangle(points,normals){
 if(!points||points.length<4||points.length>5)return null;
 const closed=points.length===5&&dist(points[0],points[4])<0.02;
 if(points.length===5&&!closed)return null;
 const c=points.slice(0,4);
 const e0=sub(c[1],c[0]), e1=sub(c[2],c[1]), e2=sub(c[3],c[2]), e3=sub(c[0],c[3]);
 const l0=len(e0), l1=len(e1), l2=len(e2), l3=len(e3);
 if(Math.min(l0,l1,l2,l3)<0.05)return null;
 const d0=unit(e0), d1=unit(e1), d2=unit(e2), d3=unit(e3);
 // Adjacent edges roughly perpendicular, opposite edges roughly parallel & equal.
 if(Math.abs(dot(d0,d1))>0.18||Math.abs(dot(d1,d2))>0.18||Math.abs(dot(d2,d3))>0.18||Math.abs(dot(d3,d0))>0.18)return null;
 if(Math.abs(l0-l2)>Math.max(0.12,Math.max(l0,l2)*0.18)||Math.abs(l1-l3)>Math.max(0.12,Math.max(l1,l3)*0.18))return null;
 let n=cross(d0,d1);
 if(len(n)<0.5)return null;
 n=unit(n);
 const hintN=normals?.find(Boolean);
 if(hintN&&dot(n,hintN)<0)n=scale(n,-1);
 // Ensure all 4 corners lie close to the same plane.
 const center=[0,1,2].map(k=>(c[0][k]+c[1][k]+c[2][k]+c[3][k])/4);
 for(const p of c)if(Math.abs(dot(sub(p,center),n))>0.08)return null;

 const sides=[0,1,2,3].map(i=>{
  const i0=i, i1=(i+1)%4, a=c[i0], b=c[i1], m=mid(a,b);
  const along=unit(sub(b,a));
  // Outward perpendicular direction in the rectangle's plane.
  let out=unit(cross(along,n));
  if(dot(out,sub(m,center))<0)out=scale(out,-1);
  return {index:i,i0,i1,a,b,mid:m,along,out,length:dist(a,b),vertical:Math.abs(out[1])>0.5};
 });
 // Width/height along horizontal vs vertical edges when on a wall.
 const horiz=sides.find(s=>!s.vertical), vert=sides.find(s=>s.vertical);
 const width=vert?vert.length:l0, height=horiz?horiz.length:l1;
 return {corners:c,closed,normal:n,center,width,height,sides};
}

export function fixtureRectangle(f,points=f.points){
 // Older projects also represent complete rectangles with four distinct corners.
 if(f.openPath&&points.length===4)return null;
 return detectRectangle(points,f.normals);
}

export function removeRectangleSide(f,side){
 if(f.locked||f.shape!=="run"||f.plant||f.icicle||f.fmFrequency||!Number.isInteger(side)||side<0||side>3)return null;
 const rect=fixtureRectangle(f);
 if(!rect)return null;
 const order=rect.corners.map((_,i)=>(side+1+i)%4);
 return {...f,openPath:true,mount:"",points:order.map(i=>rect.corners[i]),normals:f.normals&&order.map(i=>f.normals[i]??null)};
}

// Map top, right, bottom and left in the current view to the stored edge indices.
export function rectangleSideOrder(rect,screenCorners){
 function axes(corners){
  const mids=corners.map((p,i)=>p.map((v,k)=>(v+corners[(i+1)%4][k])/2));
  return mids.map((p,i)=>{
   const dx=p[0]-mids[(i+2)%4][0],dy=p[1]-mids[(i+2)%4][1],length=Math.hypot(dx,dy);
   return [dx/length,dy/length];
  });
 }
 let dirs=screenCorners&&axes(screenCorners);
 if(!dirs||!(Math.abs(dirs[0][0]*dirs[1][1]-dirs[0][1]*dirs[1][0])>.1)){
  // An edge-on view has no readable face. Use the mounting plane face-on.
  const {u,v}=planeBasis(rect.normal);
  dirs=axes(rect.corners.map(p=>[dot(p,u),-dot(p,v)]));
 }
 let best,score=-Infinity;
 for(const top of [0,1,2,3])for(const step of [1,-1]){
  const order=[0,1,2,3].map(i=>(top+4+i*step)%4);
  const alignment=-dirs[top][1]+dirs[order[1]][0];
  if(alignment>score){score=alignment;best=order}
 }
 return best;
}

// Slide one side of a detected rectangle along its outward axis, with optional snapping to parallel edges.
export function resizeRectangleSide(rect,sideIndex,targetPoint,{minSize=0.08,snapEdges=[],snapTol=0.14}={}){
 const side=rect.sides[sideIndex];
 const opp=rect.sides[(sideIndex+2)%4];
 if(!side||!opp)return null;
 // Project target onto the side's outward axis relative to its current position.
 let shift=dot(sub(targetPoint,side.mid),side.out);
 let snappedTo=null;
 if(snapEdges.length){
  const curSpan=dot(sub(side.mid,opp.mid),side.out);
  const minA=Math.min(dot(side.a,side.along),dot(side.b,side.along));
  const maxA=Math.max(dot(side.a,side.along),dot(side.b,side.along));
  let bestD=snapTol;
  for(const edge of snapEdges){
   // Must be roughly parallel to the dragged side and close in plane depth.
   if(Math.abs(dot(edge.along,side.along))<0.92)continue;
   const depthDiff=Math.abs(dot(sub(edge.mid,side.mid),rect.normal));
   if(depthDiff>0.45)continue;
   // Check overlap or proximity along the side's length.
   const eMin=Math.min(dot(edge.a,side.along),dot(edge.b,side.along));
   const eMax=Math.max(dot(edge.a,side.along),dot(edge.b,side.along));
   if(eMax<minA-1.5||eMin>maxA+1.5)continue;
   const edgeShift=dot(sub(edge.mid,side.mid),side.out);
   const diff=Math.abs(edgeShift-shift);
   if(diff<bestD&&curSpan+edgeShift>=minSize){
    bestD=diff;
    shift=edgeShift;
    snappedTo=edge.label||"edge";
   }
  }
 }
 // Clamp so this side never crosses past the opposite side.
 const currentSpan=dot(sub(side.mid,opp.mid),side.out);
 if(currentSpan+shift<minSize)shift=minSize-currentSpan;
 const delta=scale(side.out,shift);
 const nextCorners=rect.corners.map((p,i)=>i===side.i0||i===side.i1?cleanPt(add(p,delta)):cleanPt(p));
 const points=[...nextCorners,nextCorners[0]];
 const normals=points.map(()=>cleanPt(rect.normal));
 const nextRect=detectRectangle(points,normals);
 return {points,normals,snappedTo,width:nextRect?.width??rect.width,height:nextRect?.height??rect.height};
}

// Convert any multi-point strand into a crisp, axis-aligned 4-sided closed rectangle on its wall/ground plane.
export function convertToRectangle(points,normals,fallbackNormal){
 if(!points||points.length<2)return null;
 // Determine plane normal from existing normals, largest triangle cross product, or dominant wall axis.
 let n=normals?.find(Boolean)||fallbackNormal||null;
 if(!n){
  const p0=points[0];
  let bestArea=0, bestN=null;
  for(let i=1;i<points.length-1;i++){
   const c=cross(sub(points[i],p0),sub(points[i+1],p0));
   const area=len(c);
   if(area>bestArea){bestArea=area;bestN=c}
  }
  if(bestN&&bestArea>1e-4)n=unit(bestN);
 }
 if(!n){
  // Pick wall normal perpendicular to the strand's horizontal span.
  const span=sub(points[points.length-1],points[0]);
  const horiz=[span[0],0,span[2]];
  n=len(horiz)>0.05?unit(cross([0,1,0],horiz)):[0,0,1];
 }else{
  n=unit(n);
 }
 // Snap near-cardinal wall/ground normals so rectangles align cleanly with house walls.
 const cardinals=[[0,0,1],[0,0,-1],[1,0,0],[-1,0,0],[0,1,0]];
 for(const card of cardinals)if(dot(n,card)>0.92){n=card;break}

 // Orthonormal (u, v) basis on the plane.
 const worldUp=Math.abs(n[1])<0.75?[0,1,0]:[0,0,-1];
 const u=unit(cross(worldUp,n));
 const v=unit(cross(n,u));
 // Ensure v points upward when on a wall.
 const vDir=Math.abs(n[1])<0.75&&v[1]<0?scale(v,-1):v;
 const uDir=unit(cross(vDir,n));

 const us=points.map(p=>dot(p,uDir));
 const vs=points.map(p=>dot(p,vDir));
 const ds=points.map(p=>dot(p,n));
 let minU=Math.min(...us), maxU=Math.max(...us);
 let minV=Math.min(...vs), maxV=Math.max(...vs);
 // Use the outermost front depth along normal so the rectangle sits cleanly clear of recessed glass/trim.
 const depth=Math.max(...ds);
 if(maxU-minU<0.25){const c=(minU+maxU)/2;minU=c-0.3;maxU=c+0.3}
 if(maxV-minV<0.25){const c=(minV+maxV)/2;minV=c-0.3;maxV=c+0.3}

 const mk=(uu,vv)=>cleanPt(add(add(scale(uDir,uu),scale(vDir,vv)),scale(n,depth)));
 const bl=mk(minU,minV), tl=mk(minU,maxV), tr=mk(maxU,maxV), br=mk(maxU,minV);
 const outPts=[bl,tl,tr,br,bl];
 const outNorms=outPts.map(()=>cleanPt(n));
 return {points:outPts,normals:outNorms,normal:cleanPt(n)};
}

// Find the closest measured house window frame to a strand's center (for 1-click "Fit window").
export function nearestWindowMount(points,maxDist=1.8){
 if(!points?.length)return null;
 const center=[0,1,2].map(k=>points.reduce((s,p)=>s+p[k],0)/points.length);
 let best=null;
 for(const f of windowFrames){
  const fc=[0,1,2].map(k=>(f.min[k]+f.max[k])/2);
  const d=dist(center,fc);
  if(d<maxDist&&(!best||d<best.distance)){
   const pts=windowOutlines[f.id], norm=guideNormal(f.id);
   best={id:f.id,name:f.name,distance:d,points:pts,normals:pts.map(()=>norm)};
  }
 }
 return best;
}

// Extract snap-able edges from other visible light strands and measured window outlines.
export function collectSnapEdges(design,excludeIds){
 const skip=new Set(excludeIds||[]);
 const edges=[];
 for(const f of design?.fixtures||[]){
  if(!f.visible||skip.has(f.id)||f.shape!=="run"||f.points.length<2)continue;
  for(let i=1;i<f.points.length;i++){
   const a=f.points[i-1], b=f.points[i];
   if(dist(a,b)<0.08)continue;
   edges.push({a,b,mid:mid(a,b),along:unit(sub(b,a)),label:f.name});
  }
 }
 for(const wf of windowFrames){
  const pts=windowOutlines[wf.id];
  for(let i=1;i<pts.length;i++){
   const a=pts[i-1], b=pts[i];
   if(dist(a,b)<0.08)continue;
   edges.push({a,b,mid:mid(a,b),along:unit(sub(b,a)),label:wf.name});
  }
 }
 return edges;
}

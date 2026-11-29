// Icicle strands: a light strand whose bulbs hang on vertical drops below its path.
// `icicle` on a run fixture is the longest drop length in metres; its presence turns the style on.

export const icicleDrops=[.15,.3,.45];
export const defaultDrop=.3;
// Drop spacing along the strand, and the repeating pattern of drop lengths (fraction of the longest).
const gap=.1,pattern=[1,.6,.82,.45,.92,.7];

export const isIcicle=f=>f?.shape==="run"&&f.icicle>0;

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const hyp=v=>Math.hypot(v[0],v[2]);
const r4=v=>Math.round(v*10000)/10000;
const clean=p=>p.map(r4);

/**
 * Lay a strand flat for icicles: hang it level from its highest point. A roughly straight
 * strand becomes one horizontal span between its two farthest ends; a strand that turns a
 * corner keeps its plan and is levelled. Returns {points, normals}.
 */
export function toIcicle(points,normals){
 if(!points?.length)return null;
 const y=Math.max(...points.map(p=>p[1]));
 let a=0,b=points.length-1,best=-1;
 for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){const d=hyp(sub(points[j],points[i]));if(d>best){best=d;a=i;b=j}}
 if(a>b)[a,b]=[b,a];
 const start=points[a],end=points[b],span=sub(end,start),length=hyp(span)||1;
 const off=p=>Math.abs((p[0]-start[0])*span[2]-(p[2]-start[2])*span[0])/length;
 const n=normals?.find(Boolean)||null;
 let out;
 if(points.length<=2||points.every(p=>off(p)<.2)){
  // Order left-to-right along the span so the end handles read consistently.
  out=best<.3?[[start[0]-.3,y,start[2]],[start[0]+.3,y,start[2]]]:[[start[0],y,start[2]],[end[0],y,end[2]]];
 }else{
  out=[];for(const p of points){const q=[p[0],y,p[2]];if(!out.length||hyp(sub(q,out.at(-1)))>.05)out.push(q)}
  if(out.length<2)out=[[start[0],y,start[2]],[end[0],y,end[2]]];
 }
 return {points:out.map(clean),normals:out.map(()=>n)};
}

/**
 * Bulb positions for an icicle strand hanging from `path` (array of THREE-like or [x,y,z]).
 * `slot`/`slots` interleave visually merged strands on the same drops.
 */
export function icicleBulbs(path,count,drop=defaultDrop,slot=0,slots=1){
 const pts=path.map(p=>Array.isArray(p)?p:[p.x,p.y,p.z]);
 if(!pts.length||count<1)return [];
 const dist=[0];for(let i=1;i<pts.length;i++)dist.push(dist[i-1]+Math.hypot(...sub(pts[i],pts[i-1])));
 const total=dist.at(-1);
 const n=Math.max(1,Math.round(total/gap)+1);
 // Drops: a top point and a length, evenly spaced along the strand.
 const drops=[];let s=1;
 for(let k=0;k<n;k++){
  const t=n>1?total*k/(n-1):0;
  while(s<pts.length-1&&dist[s]<t)s++;
  const a=pts[Math.max(0,s-1)],b=pts[Math.min(s,pts.length-1)],u=(t-dist[Math.max(0,s-1)])/((dist[s]-dist[Math.max(0,s-1)])||1);
  drops.push({top:a.map((v,i)=>v+(b[i]-v)*Math.min(1,Math.max(0,u))),len:drop*pattern[k%pattern.length]});
 }
 const sum=drops.reduce((m,d)=>m+d.len,0);
 const out=[];let j=0,before=0;
 for(let i=0;i<count;i++){
  // Spread bulbs over the combined drop length, starting a little below each top.
  const at=sum*Math.min(1,(i+.5+slot/slots-.5/slots)/count);
  while(j<drops.length-1&&before+drops[j].len<at){before+=drops[j].len;j++}
  const d=drops[j],down=Math.min(d.len,Math.max(0,at-before));
  out.push([d.top[0],d.top[1]-.03-down,d.top[2]]);
 }
 return out;
}

/**
 * End handles for an icicle strand, shaped like the rectangle side bars in strand-rect.js:
 * each side has a short vertical bar at one end, slides along that end's segment, and keeps
 * its height. `points` are the visible (trim-cleared) points.
 */
export function icicleEnds(f,points=f.points){
 if(!isIcicle(f)||points.length<2)return null;
 const last=points.length-1,drop=f.icicle;
 const end=(index,i,j)=>{
  const p=points[i],q=points[j],d=sub(p,q),l=hyp(d);if(l<1e-6)return null;
  const out=[d[0]/l,0,d[2]/l],normal=[-out[2],0,out[0]];
  return {index,i0:i,i1:i,a:p,b:[p[0],p[1]-drop,p[2]],mid:[p[0],p[1]-drop/2,p[2]],along:[0,-1,0],out,normal,vertical:false,length:drop};
 };
 const sides=[end(0,0,1),end(1,last,last-1)];
 if(sides.some(s=>!s))return null;
 const width=points.slice(1).reduce((m,p,i)=>m+hyp(sub(p,points[i])),0);
 const center=[0,1,2].map(k=>points.reduce((m,p)=>m+p[k],0)/points.length);
 return {kind:"icicle",points,normal:sides[0].normal,center,width,height:null,sides,
  resize:(index,target,opts)=>resizeIcicleEnd(f,points,sides[index],target,opts)};
}

// Slide one end of an icicle strand along its last segment, snapping to nearby edge ends.
export function resizeIcicleEnd(f,points,side,target,{snapEdges=[],snapTol=.14,minSize=.1}={}){
 const i=side.i0,other=i===0?points[1]:points[points.length-2],p=points[i];
 let shift=(target[0]-p[0])*side.out[0]+(target[2]-p[2])*side.out[2],snappedTo=null;
 if(snapTol>0){
  let best=snapTol;
  for(const e of snapEdges)for(const q of [e.a,e.b]){
   // Only ends roughly on this strand's line and near its height.
   const rel=sub(q,p),lateral=Math.abs(rel[0]*side.normal[0]+rel[2]*side.normal[2]);
   if(lateral>.45||Math.abs(rel[1])>1.5)continue;
   const s=rel[0]*side.out[0]+rel[2]*side.out[2];
   if(Math.abs(s-shift)<best){best=Math.abs(s-shift);shift=s;snappedTo=e.label||"edge"}
  }
 }
 const span=hyp(sub(p,other));
 if(span+shift<minSize)shift=minSize-span;
 const next=points.map((q,k)=>k===i?clean([q[0]+side.out[0]*shift,q[1],q[2]+side.out[2]*shift]):q);
 const width=next.slice(1).reduce((m,q,k)=>m+hyp(sub(q,next[k])),0);
 return {points:next,normals:f.normals?.length===next.length?f.normals:next.map(()=>f.normals?.find(Boolean)||null),width,height:null,snappedTo};
}

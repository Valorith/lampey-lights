// Grab dots for reshaping a wire or strand in the scene.
// "point" dots sit on stored waypoints and move them; "insert" dots sit on the
// fitted route between two waypoints and add a bend there when dragged.
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

// Distances are CSS pixels at the current zoom. Give the active target a
// small release margin so neighboring edges don't trade places on every move.
export function pickLineSnap(candidates,cursor,project,previousKey,reach=10){
 let best=null,score=Infinity;
 for(const c of candidates){
  const s=project(c.point);
  if(s.z< -1||s.z>1)continue;
  const px=Math.hypot(s.x-cursor.x,s.y-cursor.y),held=previousKey===c.key;
  if(px>reach+(held?4:0))continue;
  const rank=px+(c.bias??0)-(held?3:0);
  if(rank<score){best=c;score=rank}
 }
 return best;
}

function project(point,path,cum,from){
 let best={s:cum[from]??0,d:Infinity,seg:from};
 for(let i=Math.max(1,from);i<path.length;i++){
  const a=path[i-1],b=path[i],ab=b.map((v,k)=>v-a[k]),l=ab[0]**2+ab[1]**2+ab[2]**2;
  const t=l?Math.max(0,Math.min(1,((point[0]-a[0])*ab[0]+(point[1]-a[1])*ab[1]+(point[2]-a[2])*ab[2])/l)):0;
  const q=a.map((v,k)=>v+ab[k]*t),d=dist(point,q);
  if(d<best.d-1e-9)best={s:cum[i-1]+(cum[i]-cum[i-1])*t,d,seg:i};
 }
 return best;
}

export function pointAt(path,cum,s){
 if(path.length<2)return path[0];
 let i=1;while(i<path.length-1&&cum[i]<s)i++;
 const span=cum[i]-cum[i-1]||1,t=Math.max(0,Math.min(1,(s-cum[i-1])/span));
 return path[i-1].map((v,k)=>v+(path[i][k]-v)*t);
}

/**
 * @param waypoints stored route points, in order
 * @param path fitted route the scene draws (falls back to the waypoints)
 * @param fixed indices that cannot move, such as ends plugged into equipment
 * @param insertable whether new bends may be added
 */
export function lineHandles(waypoints,path,{fixed=[],insertable=true,spacing=1.1,maxPerSpan=10,limit=160}={}){
 const handles=waypoints.map((point,index)=>({kind:"point",index,point,fixed:fixed.includes(index)}));
 if(!insertable||waypoints.length<2||waypoints.length>=limit)return handles;
 const route=path?.length>1&&!path.obstructed?path:waypoints;
 const cum=[0];for(let i=1;i<route.length;i++)cum.push(cum[i-1]+dist(route[i],route[i-1]));
 // Walk forward so a route that doubles back still maps each waypoint to its own stretch.
 let seg=1;const along=waypoints.map(p=>{const hit=project(p,route,cum,seg);seg=hit.seg;return hit.s});
 for(let i=1;i<waypoints.length;i++){
  const a=along[i-1],b=along[i],length=b-a;
  if(length<.12){if(dist(waypoints[i-1],waypoints[i])>.12)handles.push({kind:"insert",index:i,point:waypoints[i-1].map((v,k)=>(v+waypoints[i][k])/2)});continue}
  const n=Math.max(1,Math.min(maxPerSpan,Math.floor(length/spacing)));
  for(let k=1;k<=n;k++)handles.push({kind:"insert",index:i,point:pointAt(route,cum,a+length*k/(n+1))});
 }
 return handles;
}

// Find the closest point along a cable's drawn route in screen space, plus the
// waypoint insertion index that owns that stretch. Powers hover-to-insert beads
// and easy screen-space cable picking.
export function locateOnRoute(waypoints,path,x,y,toScreen,maxPx=16){
 const route=path?.length>1?path:waypoints;
 if(!route||route.length<2||waypoints.length<2)return null;
 const cum=[0];for(let i=1;i<route.length;i++)cum.push(cum[i-1]+dist(route[i],route[i-1]));
 let seg=1;const along=waypoints.map(p=>{const hit=project(p,route,cum,seg);seg=hit.seg;return hit.s});
 let best=null;
 const projected=route.map(toScreen);
 for(let i=1;i<route.length;i++){
  const sa=projected[i-1],sb=projected[i];
  if(sa.z<-1||sa.z>1||sb.z<-1||sb.z>1)continue;
  const dx=sb.x-sa.x,dy=sb.y-sa.y,l2=dx*dx+dy*dy;
  const t=l2>1e-6?Math.max(0,Math.min(1,((x-sa.x)*dx+(y-sa.y)*dy)/l2)):0;
  const px=sa.x+dx*t,py=sa.y+dy*t,d=Math.hypot(x-px,y-py);
  if(d>maxPx)continue;
  const z=sa.z+(sb.z-sa.z)*t;
  if(!best||d<best.d-1||(Math.abs(d-best.d)<=1&&z<best.z)){
   const s=cum[i-1]+(cum[i]-cum[i-1])*t;
   let index=waypoints.length-1;
   for(let w=1;w<waypoints.length;w++){if(s<=along[w]+1e-4){index=w;break}}
   const point=route[i-1].map((v,k)=>v+(route[i][k]-v)*t);
   best={d,z,x:px,y:py,s,index,point};
  }
 }
 return best;
}

// Snap a dragged point cleanly beside another cable's run with a side-by-side
// parallel offset so bundled wires sit next to each other instead of overlapping.
export function parallelBundlePoint(cursor,normal,otherPath,radiusA=.02,radiusB=.02,maxDist=.22,previousSide=null,project=null){
 if(!cursor||!otherPath||otherPath.length<2)return null;
 let best=null;
 for(let i=1;i<otherPath.length;i++){
  const a=otherPath[i-1],b=otherPath[i],ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  const l2=ab[0]**2+ab[1]**2+ab[2]**2;if(l2<1e-8)continue;
  const t=Math.max(0,Math.min(1,((cursor[0]-a[0])*ab[0]+(cursor[1]-a[1])*ab[1]+(cursor[2]-a[2])*ab[2])/l2));
  const q=[a[0]+ab[0]*t,a[1]+ab[1]*t,a[2]+ab[2]*t];
  const d=dist(cursor,q);
  if(d<maxDist&&(!best||d<best.d)){const len=Math.sqrt(l2);best={d,q,dir:[ab[0]/len,ab[1]/len,ab[2]/len]}}
 }
 if(!best)return null;
 const n=normal&&Math.hypot(...normal)>.1?normal:[0,1,0];
 const nl=Math.hypot(...n)||1,un=[n[0]/nl,n[1]/nl,n[2]/nl];
 let side=[un[1]*best.dir[2]-un[2]*best.dir[1],un[2]*best.dir[0]-un[0]*best.dir[2],un[0]*best.dir[1]-un[1]*best.dir[0]];
 let sl=Math.hypot(...side);
 if(sl<.15){side=[best.dir[2],0,-best.dir[0]];sl=Math.hypot(...side);if(sl<.15)side=[1,0,0];else side=side.map(v=>v/sl)}
 else side=side.map(v=>v/sl);
 const delta=[cursor[0]-best.q[0],cursor[1]-best.q[1],cursor[2]-best.q[2]];
 const offset=delta[0]*side[0]+delta[1]*side[1]+delta[2]*side[2];
 const gap=radiusA+radiusB+.016;
 let deadband=.025;
 if(project&&previousSide){
  const a=project(best.q),b=project(best.q.map((v,i)=>v+side[i]*gap));
  const pixels=Math.hypot(b.x-a.x,b.y-a.y);
  deadband=Math.min(maxDist,2.5*gap/Math.max(.01,pixels));
 }
 const sign=previousSide&&Math.abs(offset)<deadband?previousSide:offset<0?-1:1;
 return {
  distance:best.d,sideSign:sign,
  anchor:best.q,
  point:[best.q[0]+side[0]*gap*sign,best.q[1]+side[1]*gap*sign,best.q[2]+side[2]*gap*sign],
  normal:un
 };
}

// Drop redundant near-collinear interior bends so hand-edited or estimated routes stay tidy.
export function tidyWaypoints(points,normals=[],tolerance=.035){
 if(!points||points.length<=2)return {points:points?points.slice():[],normals:normals?normals.slice():[]};
 const outPts=[points[0]],outNorms=[normals?.[0]??null];
 for(let i=1;i<points.length-1;i++){
  const a=outPts.at(-1),b=points[i],c=points[i+1];
  const ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],len=Math.hypot(...ac);
  const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  if(Math.hypot(...ab)<.03)continue;
  if(len>1e-5){
   const t=(ab[0]*ac[0]+ab[1]*ac[1]+ab[2]*ac[2])/(len*len);
   const proj=[a[0]+ac[0]*t,a[1]+ac[1]*t,a[2]+ac[2]*t];
   if(t>=0&&t<=1&&dist(b,proj)<tolerance)continue;
  }
  outPts.push(b);outNorms.push(normals?.[i]??null);
 }
 outPts.push(points.at(-1));outNorms.push(normals?.[points.length-1]??null);
 return {points:outPts,normals:outNorms};
}

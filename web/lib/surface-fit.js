import {Box3,Plane,Ray,Triangle,Vector3} from "three";
import {clearWindowTrim} from "./window-mounts.js";
const vec=a=>new Vector3(...a),up=new Vector3(0,1,0);
const gap=.028;
const build=tris=>{
 const box=new Box3();for(const t of tris)box.union(t.box);
 if(tris.length<14)return {box,tris};
 const size=box.getSize(new Vector3()),axis=size.x>=size.y&&size.x>=size.z?"x":size.y>=size.z?"y":"z";
 tris.sort((a,b)=>a.center[axis]-b.center[axis]);const mid=tris.length>>1;
 return {box,left:build(tris.slice(0,mid)),right:build(tris.slice(mid))};
};
// Continue an existing bend on its last support plane through gaps in the
// model. A background hit through the silhouette can be several metres away.
export function resolveCableDrag(ray,hit,anchor,normal,viewDirection,worldPerPixel){
 const at=new Vector3(...anchor),plane=new Plane(),intersection=new Vector3();
 const support=normal?new Vector3(...normal).normalize():viewDirection;
 const planeNormal=Math.abs(support.dot(ray.direction))<.2?viewDirection:support;
 plane.setFromNormalAndCoplanarPoint(planeNormal,at);
 if(!ray.intersectPlane(plane,intersection))return {point:anchor,normal};
 const tolerance=Math.max(.15,Math.min(.45,worldPerPixel*8));
 if(hit.point&&intersection.distanceTo(new Vector3(...hit.point))<=tolerance){
  // resolveHit offsets a point out of the surface. Intersect that offset
  // plane with the actual drag ray so an oblique wall cannot shift the grip.
  if(hit.normal){
   const n=new Vector3(...hit.normal);
   plane.setFromNormalAndCoplanarPoint(n,new Vector3(...hit.point));
   if(Math.abs(n.dot(ray.direction))>=.2&&ray.intersectPlane(plane,intersection)){
    return {point:intersection.toArray(),normal:hit.normal};
   }
  }
  return {point:hit.point,normal:hit.normal};
 }
 return {point:intersection.toArray(),normal};
}

export function propertySurface(meshes){
 const triangles=[],q=new Vector3(),hit=new Vector3();
 for(const mesh of meshes){
  if(!mesh.visible||mesh.userData.placement_surface===false)continue;
  const g=mesh.geometry,pos=g.attributes.position,index=g.index;
  const verts=Array.from({length:pos.count},(_,i)=>new Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld));
  for(let i=0;i<(index?.count||pos.count);i+=3){const [a,b,c]=[i,i+1,i+2].map(j=>verts[index?index.getX(j):j]);
   const tri=new Triangle(a,b,c),n=tri.getNormal(new Vector3());if(n.lengthSq()<.9)continue;
   triangles.push({tri,n,owner:mesh,box:new Box3().setFromPoints([a,b,c]),center:tri.getMidpoint(new Vector3())})
  }
 }
 const root=build(triangles);
 const edgeList=[];
 {
  const map=new Map(),qkey=v=>Math.round(v.x*500)+","+Math.round(v.y*500)+","+Math.round(v.z*500);
  for(const t of triangles){
   const vs=[t.tri.a,t.tri.b,t.tri.c];
   for(let i=0;i<3;i++){
    const a=vs[i],b=vs[(i+1)%3],c=vs[(i+2)%3];
    const lenSq=a.distanceToSquared(b);
    if(lenSq<.16)continue; // ignore short trim/slat edges (< 0.4m)
    const dir=b.clone().sub(a).divideScalar(Math.sqrt(lenSq));
    // Require substantial face depth perpendicular to the edge so clapboard seams,
    // lattice slats, and narrow molding bevels never hijack corner/eave snapping.
    const depth=c.clone().sub(a).cross(dir).length();
    if(depth<.14)continue;
    const ka=qkey(a),kb=qkey(b);if(ka===kb)continue;
    const key=ka<kb?ka+"|"+kb:kb+"|"+ka;
    let entry=map.get(key);
    if(!entry){entry={a,b,tris:[]};map.set(key,entry)}
    entry.tris.push(t);
   }
  }
  for(const {a,b,tris} of map.values()){
   if(tris.length<2)continue;
   let bestDot=1,t1=null,t2=null;
   for(let i=0;i<tris.length;i++)for(let j=i+1;j<tris.length;j++){
    const d=tris[i].n.dot(tris[j].n);if(d<bestDot){bestDot=d;t1=tris[i];t2=tris[j]}
   }
   if(!t1||bestDot>=.85)continue;
   const dir=b.clone().sub(a),length=dir.length();if(length<.08)continue;
   dir.divideScalar(length);
   const out=t1.n.clone().add(t2.n);if(out.lengthSq()<1e-4)continue;
   out.normalize();
   const center=a.clone().lerp(b,.5);
   const convex=t2.center.clone().sub(center).dot(t1.n)<-1e-4;
   let kind="edge";
   if(Math.abs(dir.y)>.82)kind=convex?"corner":"inside";
   else if(Math.abs(dir.y)<.28){
    const maxY=Math.max(t1.n.y,t2.n.y),minY=Math.min(t1.n.y,t2.n.y);
    const hasWall=Math.abs(t1.n.y)<.35||Math.abs(t2.n.y)<.35;
    if(hasWall&&maxY>.72)kind=convex?"edge":"base";
    else if(hasWall&&minY<-.55)kind="eave";
   }else if(!convex)kind="inside";
   edgeList.push({a,b,dir,length,n1:t1.n,n2:t2.n,out,convex,kind,box:new Box3().setFromPoints([a,b]),center});
  }
 }
 const edgesRoot=edgeList.length?build(edgeList):null;
 function nearby(p,r,fn,node=root){if(!node||node.box.distanceToPoint(p)>r)return;
  if(node.tris){for(const t of node.tris)if(t.box.distanceToPoint(p)<=r)fn(t)}else{nearby(p,r,fn,node.left);nearby(p,r,fn,node.right)}}
 function nearest(p,r=.21){
  let best=null,score=r;nearby(p,r,t=>{const surface=t.tri.closestPointToPoint(p,new Vector3()),delta=p.clone().sub(surface);
   const distance=delta.length(),cost=distance+(delta.dot(t.n)<-.003?.07:0);
   if(cost<score){score=cost;best={normal:t.n,point:surface,distance}}
  });return best;
 }
 function cast(p,dir,far,front=true){
  const ray=new Ray(p,dir),result={distance:far,point:null,normal:null};
  function visit(node){if(!node.box.containsPoint(p)&&(!ray.intersectBox(node.box,q)||q.distanceToSquared(p)>result.distance**2))return;
   if(node.tris){for(const t of node.tris){if(front&&t.n.dot(dir)>-.025)continue;
    if(ray.intersectTriangle(t.tri.a,t.tri.b,t.tri.c,false,hit)){const d=hit.distanceTo(p);if(d<result.distance){result.distance=d;result.point=hit.clone();result.normal=t.n;result.owner=t.owner}}}
   }else{visit(node.left);visit(node.right)}
  }visit(root);return result.point?result:null;
 }
 function seat(p,normal,radius,reach=.32,capture=.15){
  const n=normal.clone().normalize(),start=p.clone().addScaledVector(n,reach);
  const h=cast(start,n.clone().negate(),reach+capture);if(!h)return p.clone();
  // Keep the entire circular cord outside even at an oblique crossing.
  const clearance=(gap+radius)/Math.max(.25,h.normal.dot(n));
  const rise=reach-h.distance+clearance;
  return p.clone().addScaledVector(n,Math.max(0,rise));
 }
 function footprint(point,normal,width,depth,verticalOffset=0,rotation=0){
  const p=vec(point),n=vec(normal).normalize(),wall=Math.abs(n.y)<.55;
  const u=wall?up.clone().cross(n).normalize():n.clone().cross(new Vector3(0,0,1)).normalize();
  if(rotation)u.applyAxisAngle(n,rotation*Math.PI/180);
  const v=n.clone().cross(u).normalize();
  const center=p.clone().addScaledVector(v,verticalOffset);let top=0;
  function clip(poly,axis,limit){const result=[];for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length],da=a.clone().sub(center).dot(axis)-limit,db=b.clone().sub(center).dot(axis)-limit;
   if(da<=0)result.push(a);if((da<0&&db>0)||(da>0&&db<0))result.push(a.clone().lerp(b,da/(da-db)))
  }return result}
  nearby(center,Math.hypot(width,depth,.37),t=>{
   if(t.n.dot(n)<.12)return;let poly=[t.tri.a,t.tri.b,t.tri.c];
   for(const [axis,r] of [[u,width],[u.clone().negate(),width],[v,depth],[v.clone().negate(),depth],[n,.37]])poly=clip(poly,axis,r);
   for(const q of poly)top=Math.max(top,q.clone().sub(p).dot(n)+gap)
  });return p.addScaledVector(n,top).toArray();
 }
 function support(point){const p=vec(point),found=nearest(p);return found?.normal.toArray()||null}
 // Tuck a point into the inside corner where a wall meets the ground or a step,
 // so a cord dropped near a foundation runs neatly along its base.
 function crease(point,normal,reach=.42){
  const p=vec(point),n=vec(normal||[0,1,0]).normalize(),down=new Vector3(0,-1,0);
  let floor=null,wall=null;
  if(n.y>.75){
   const origin=p.clone().addScaledVector(up,.07);
   for(let i=0;i<16;i++){const a=i*Math.PI/8,dir=new Vector3(Math.cos(a),0,Math.sin(a)),h=cast(origin,dir,reach);
    if(h&&Math.abs(h.normal.y)<.3&&(!wall||h.distance<wall.distance))wall=h}
   if(!wall)return null;
   floor={point:p.clone().addScaledVector(up,-.045),normal:n};
  }else if(Math.abs(n.y)<.3){
   const h=cast(p,down,reach);if(!h||h.normal.y<.75)return null;
   floor=h;wall={point:p.clone().addScaledVector(n,-.045),normal:n};
  }else return null;
  const out=wall.normal.clone().setY(0).normalize(),clear=gap+.02;
  // Slide onto the wall face, then settle on the floor just in front of it.
  const at=wall.point.clone().addScaledVector(out,clear);at.y=p.y+.3;
  const ground=cast(at,down,reach+.6);
  const y=(ground&&ground.normal.y>.75?ground.point.y:floor.point.y)+clear;
  return {point:[at.x,y,at.z],normal:(ground?.normal||floor.normal).toArray(),wall:out.toArray()};
 }
 // Snap a cursor point to real architectural corners, inside creases, under-eave
 // soffit lines, wall-to-ground bases, or retaining-wall/step edges on the model.
 function snapEdge(point,normal,{reach=.28,radius=.02}={}){
  const p=vec(point),n=vec(normal||[0,1,0]).normalize(),clear=gap+radius+.008;
  let best=null;
  const offer=(pt,norm,kind,dist,bonus=0)=>{
   const score=dist-bonus;
   if(!best||score<best.score)best={point:pt.toArray(),normal:norm.toArray(),kind,distance:dist,score};
  };
  if(edgesRoot){
   nearby(p,reach,e=>{
    const t=Math.max(0,Math.min(1,p.clone().sub(e.a).dot(e.dir)/e.length));
    const onEdge=e.a.clone().addScaledVector(e.dir,t*e.length);
    const dist=p.distanceTo(onEdge);
    if(dist>reach||e.out.dot(n)<-.25)return;
    const cosHalf=Math.max(.5,Math.abs(e.out.dot(e.n1)));
    const snapped=onEdge.clone().addScaledVector(e.out,clear/cosHalf);
    // Reject buried corners where overlapping meshes meet inside the building.
    const toSnap=snapped.clone().sub(p),snapLen=toSnap.length();
    if(snapLen>.005&&cast(p,toSnap.divideScalar(snapLen),snapLen,false))return;
    const endBonus=(t<.04||t>.96)?.018:0;
    const kindBonus=e.kind==="edge"?0:.032;
    offer(snapped,e.out,e.kind,dist,kindBonus+endBonus);
   },edgesRoot);
  }
  const baseCrease=crease(point,normal,reach);
  if(baseCrease){
   const q=vec(baseCrease.point),dist=p.distanceTo(q);
   if(dist<=reach+.08)offer(q,vec(baseCrease.normal),"base",dist,.034);
  }
  if(Math.abs(n.y)<.35){
   // Under-eave / soffit-meets-wall tuck.
   const ceil=cast(p,up,reach);
   if(ceil&&ceil.normal.y<-.55){
    const at=p.clone();at.y=ceil.point.y-clear;
    const seated=seat(at,n,radius,.22,.14);
    offer(seated,n,"eave",ceil.distance,.032);
   }
   // Inside vertical wall-meets-wall corner on separate meshes.
   const side=new Vector3().crossVectors(up,n).normalize();
   for(const dir of [side,side.clone().negate()]){
    const hit=cast(p,dir,reach);
    if(!hit||Math.abs(hit.normal.y)>=.35||Math.abs(hit.normal.dot(n))>=.45)continue;
    const out=n.clone().add(hit.normal).normalize();
    const at=hit.point.clone().addScaledVector(hit.normal,clear);
    const seated=seat(at,n,radius,.22,.14);
    offer(seated,out,"inside",hit.distance,.032);
   }
  }
  return best?{point:best.point,normal:best.normal,kind:best.kind,distance:best.distance}:null;
 }
 function corner(a,b,na,nb){
  const cos=na.dot(nb);if(Math.abs(cos)>.96)return null;
  const mid=a.clone().lerp(b,.5),da=a.clone().sub(mid).dot(na),db=b.clone().sub(mid).dot(nb);
  return mid.addScaledVector(na,(da-db*cos)/(1-cos*cos)).addScaledVector(nb,(db-da*cos)/(1-cos*cos));
 }
 // A shortcut must clear the entire cable jacket, including thin trim
 // between samples. Find the nearest point on each candidate triangle to
 // the finite cable segment, using the same spatial index as surface fits.
 function clearCableSpan(start,end,radius){
  const a=vec(start),b=vec(end),delta=b.clone().sub(a),len=delta.length();
  if(len<.0001)return true;
  const ray=new Ray(a,delta.divideScalar(len)),r2=radius*radius;
  const bounds=new Box3().setFromPoints([a,b]).expandByScalar(radius);
  const hit=new Vector3(),onRay=new Vector3(),onEdge=new Vector3();
  function intersects(node){
   if(!bounds.intersectsBox(node.box))return false;
   if(!node.tris)return intersects(node.left)||intersects(node.right);
   for(const {box,tri} of node.tris){
    if(!bounds.intersectsBox(box))continue;
    if(ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit)&&hit.distanceToSquared(a)<=len*len)return true;
    if(tri.closestPointToPoint(a,hit).distanceToSquared(a)<r2||tri.closestPointToPoint(b,hit).distanceToSquared(b)<r2)return true;
    const vertices=[tri.a,tri.b,tri.c];
    for(let i=0;i<3;i++){
     const d=ray.distanceSqToSegment(vertices[i],vertices[(i+1)%3],onRay,onEdge);
     if(d<r2&&onRay.distanceToSquared(a)<=len*len)return true;
    }
   }
   return false;
  }
  return !intersects(root);
 }
 // Intersect a plane through the span with the actual triangles. Each interval
 // follows the outer envelope, including trim narrower than a regularly sampled path.
 function section(a,b,n,radius){
  const delta=b.clone().sub(a),tangent=delta.clone().addScaledVector(n,-delta.dot(n)),length=tangent.length();
  if(length<.03)return null;tangent.divideScalar(length);
  const sideways=new Vector3().crossVectors(tangent,n).normalize(),margin=gap+radius;
  const chordLen=delta.length(),chordDir=delta.clone().divideScalar(chordLen);
  // Collect every mesh the straight chord passes through (steps, retaining walls,
  // sloped lawn) without grabbing unrelated high overhangs like porch roofs.
  const crossedOwners=new Set();
  for(let step=0,at=0;step<12&&at<chordLen-.01;step++){
   const h=cast(a.clone().addScaledVector(chordDir,at),chordDir,chordLen-at,false);
   if(!h)break;
   if(h.owner)crossedOwners.add(h.owner);
   at+=Math.max(h.distance+.03,.03);
  }
  const headroom=crossedOwners.size?Math.max(.42,Math.min(12,chordLen+.35)):.40;
  const box=new Box3().setFromPoints([a,b,a.clone().addScaledVector(n,headroom),b.clone().addScaledVector(n,headroom),a.clone().addScaledVector(n,-.18),b.clone().addScaledVector(n,-.18)]).expandByScalar(margin);
  const spans=[],stops=new Set([0,1]);
  function visit(node){
   if(!node.box.intersectsBox(box))return;if(!node.tris){visit(node.left);visit(node.right);return}
   for(const v of node.tris){const facing=v.n.dot(n);if(facing<-.12||!box.intersectsBox(v.box))continue;
    const tri=v.tri,verts=[tri.a,tri.b,tri.c],ds=verts.map(p=>p.clone().sub(a).dot(sideways)),hits=[];
    for(let i=0;i<3;i++){const j=(i+1)%3;if(Math.abs(ds[i])<1e-7)hits.push(verts[i]);
     if(ds[i]*ds[j]<-1e-14)hits.push(verts[i].clone().lerp(verts[j],ds[i]/(ds[i]-ds[j])))}
    if(hits.length<2)continue;
    const samples=hits.map(p=>{const q=p.clone().sub(a),t=q.dot(tangent)/length;return {t,h:q.dot(n)-delta.dot(n)*t}}).sort((p,q)=>p.t-q.t);
    const first=samples[0],last=samples.at(-1),dt=last.t-first.t;
    if(facing<.12){if(Math.max(first.h,last.h)>.35)continue}
    else if(dt<1e-8)continue;
    if(Math.min(first.h,last.h)>.40&&!crossedOwners.has(v.owner))continue;
    if(Math.min(first.h,last.h)>headroom||Math.max(first.h,last.h)<-.18)continue;
    const lo=Math.max(0,first.t-margin/length),hi=Math.min(1,last.t+margin/length);if(hi<=lo)continue;
    const top=facing>=.12
     ?t=>first.h+(last.h-first.h)*Math.max(0,Math.min(1,(t-first.t)/dt))+margin/facing
     :()=>Math.max(first.h,last.h)+margin;
    spans.push({lo,hi,top});stops.add(lo);stops.add(hi);
    if(first.t>0&&first.t<1)stops.add(first.t);if(last.t>0&&last.t<1)stops.add(last.t);
   }
  }visit(root);
  const ts=[...stops].sort((u,v)=>u-v),out=[];
  for(let i=1;i<ts.length;i++){const l=ts[i-1],r=ts[i],mid=(l+r)/2;if(r-l<1e-9)continue;
   const covers=spans.filter(s=>s.lo<=mid&&s.hi>=mid);
   for(const t of [l,r]){let h=0;for(const s of covers)h=Math.max(h,s.top(t));out.push(a.clone().lerp(b,t).addScaledVector(n,h))}
  }return out;
 }
 function route(raw,{radius=0,normals=[],snap=true,window=false}={}){
  const points=raw.map(p=>vec(window?clearWindowTrim(p):p));if(points.length<2)return points.map(p=>p.toArray());
  const anchors=points.map((p,i)=>normals?.[i]?vec(normals[i]).normalize():nearest(p)?.normal||null);
  const out=[];
  function add(p){if(!out.length||out.at(-1).distanceToSquared(p)>1e-10)out.push(p)}
  function span(a,b,n,m){
   const dist=a.distanceTo(b);if(dist<.0001){add(a);return}
   if(n&&m&&n.dot(m)>.97){const contour=section(a,b,n,radius);if(contour){let best=contour;const length=pts=>pts.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(pts[i]),0);let cost=length(best);if(cost>dist+.75){const side=b.clone().sub(a).cross(n).normalize();for(const dir of [side,side.clone().negate()]){const alt=section(a,b,dir,radius);if(!alt||!alt.length)continue;const len=length(alt);if(len>=cost)continue;const safe=alt.every((p,i)=>{if(!i)return true;const delta=p.clone().sub(alt[i-1]),span=delta.length();return span<.0001||!cast(alt[i-1],delta.divideScalar(span),span)});if(safe){best=alt;cost=len}}}best.forEach(add);return}}
   const steps=Math.min(900,Math.max(1,Math.ceil(dist/.055)));
   for(let j=0;j<=steps;j++){const t=j/steps,p=a.clone().lerp(b,t);
    const near=nearest(p,.17+radius),dir=n&&m?n.clone().lerp(m,t).normalize():near?.normal||null;
    add(dir?seat(p,dir,radius):p)
   }
  }
  function join(a,b,n,m){
   if(!snap){add(a);add(b);return}
   if(n&&m&&n.dot(m)<.92){
    const mid=corner(a,b,n,m);
    if(mid&&mid.distanceTo(a)+mid.distanceTo(b)<a.distanceTo(b)*2.3+.2){
     const outward=n.clone().add(m).normalize();
     const edge=seat(mid,outward,radius,.4,.22);
     span(a,edge,n,n);span(edge,b,m,m);return;
    }
    if(n.dot(m)<-.92&&a.distanceTo(b)>1){
     const side=Math.abs(n.y)<.8?new Vector3().crossVectors(up,n).normalize():new Vector3(1,0,0);
     const center=a.clone().lerp(b,.5),choices=[side,side.clone().negate(),up].filter(v=>Math.abs(v.dot(n))<.8);
     let best=null;for(const direction of choices){
      const hit=cast(center.clone().addScaledVector(direction,65),direction.clone().negate(),65);
      if(!hit)continue;const face=hit.point.clone().addScaledVector(direction,radius+gap);
      const x=corner(a,face,n,direction),y=corner(b,face,m,direction);if(!x||!y)continue;
      const cost=a.distanceTo(x)+x.distanceTo(y)+y.distanceTo(b);
      if(!best||cost<best.cost)best={x,y,direction,cost}
     }if(best){span(a,best.x,n,n);span(best.x,best.y,best.direction,best.direction);span(best.y,b,m,m);return}
    }
   }
   span(a,b,n,m);
  }
  for(let i=1;i<points.length;i++)join(points[i-1],points[i],anchors[i-1],anchors[i]);
  // Remove collinear samples before making geometry. Corners and changes of grade stay.
  const clean=[];for(const p of out){
   if(clean.length>1){const a=clean.at(-2),b=clean.at(-1),ab=b.clone().sub(a),bp=p.clone().sub(b);
    if(ab.dot(bp)>=0&&ab.clone().cross(bp).length()<1e-6*(ab.length()+bp.length()))clean.pop()}
   clean.push(p)
  }
  function crosses(a,b){const delta=b.clone().sub(a),length=delta.length();if(length<.004)return null;
   delta.divideScalar(length);return cast(a.clone().addScaledVector(delta,.0015),delta,length-.003,false)}
  const blockedSegments=[];const verified=clean.length?[clean[0]]:[];
  for(let i=1;i<clean.length;i++){
   const a=clean[i-1],b=clean[i],hit=crosses(a,b);let detour=null,cost=Infinity;
   if(hit&&snap){const along=b.clone().sub(a).normalize(),side=along.clone().cross(up);
    const directions=[hit.normal,up,new Vector3(0,-1,0),side,side.clone().negate(),new Vector3(1,0,0),new Vector3(-1,0,0),new Vector3(0,0,1),new Vector3(0,0,-1)];
     for(const dir of directions){if(dir.lengthSq()<.01||Math.abs(along.dot(dir.clone().normalize()))>.97)continue;
      const candidate=section(a,b,dir.clone().normalize(),radius);if(!candidate?.length)continue;
      const pts=[a,...candidate,b];let length=0,good=true;
      for(let j=1;j<pts.length;j++){length+=pts[j].distanceTo(pts[j-1]);if(length>=cost||crosses(pts[j-1],pts[j])){good=false;break}}
      if(good){cost=length;detour=candidate}
     }
     // If a single-plane detour could not clear a building corner or wing, try
     // wrapping cleanly around the two hit faces' outside corner or side wall.
     if(!detour){
      const hitBack=crosses(b,a);
      const tryChain=(via)=>{
       const pts=[a,...via,b];let length=0;
       for(let j=1;j<pts.length;j++){length+=pts[j].distanceTo(pts[j-1]);if(length>=cost||crosses(pts[j-1],pts[j]))return}
       cost=length;detour=via;
      };
      if(hitBack){
       const margin=gap+radius+.018;
       const nA=hit.normal.clone();if(nA.dot(along)>0)nA.negate();
       const nB=hitBack.normal.clone();if(nB.dot(along)<0)nB.negate();
       const pA=hit.point.clone().addScaledVector(nA,margin);
       const pB=hitBack.point.clone().addScaledVector(nB,margin);
       const dotAB=nA.dot(nB);
       if(dotAB<.85&&dotAB>-.85){
        const mid=corner(pA,pB,nA,nB);
        if(mid&&mid.distanceTo(a)+mid.distanceTo(b)<a.distanceTo(b)*3.4+2){
         const out=nA.clone().add(nB).normalize();
         const edge=seat(mid,out,radius,.35,.18);
         tryChain([edge]);
         if(!detour){
          const leg1=section(a,edge,nA,radius)||[a,edge],leg2=section(edge,b,nB,radius)||[edge,b];
          tryChain([...leg1,edge,...leg2]);
         }
        }
       }else if(dotAB<=-.85){
        const sideDir=Math.abs(nA.y)<.8?new Vector3().crossVectors(up,nA).normalize():new Vector3(1,0,0);
        const center=hit.point.clone().lerp(hitBack.point,.5);
        for(const dir of [sideDir,sideDir.clone().negate(),up]){
         if(Math.abs(dir.dot(nA))>=.8)continue;
         const outer=cast(center.clone().addScaledVector(dir,40),dir.clone().negate(),40);
         if(!outer)continue;
         const face=outer.point.clone().addScaledVector(dir,margin);
         const x=corner(pA,face,nA,dir),y=corner(pB,face,nB,dir);
         if(x&&y)tryChain([x,y]);
        }
       }
       // Short-span step/cap overhang nudge (e.g. concrete step cheek or retaining wall cap).
       if(!detour&&a.distanceTo(b)<1.2){
        const mid=a.clone().lerp(b,.5);
        for(const push of [nA,up,nB,side,side.clone().negate()]){
         if(push.lengthSq()<.01)continue;
         const d=push.clone().normalize();
         for(const dist of [.06,.12,.22])tryChain([mid.clone().addScaledVector(d,dist)]);
        }
       }
      }
     }
    }
    if(hit&&snap&&!detour)blockedSegments.push([a.toArray(),b.toArray()]);
    if(detour)for(const p of detour)if(p.distanceToSquared(verified.at(-1))>1e-10)verified.push(p);
    if(b.distanceToSquared(verified.at(-1))>1e-10)verified.push(b);
   }
   const result=verified.map(p=>p.toArray());if(blockedSegments.length){result.obstructed=true;result.blockedSegments=blockedSegments}return result;
  }
  return {support,nearest,route,cast,seat,footprint,crease,snapEdge,clearCableSpan};
}


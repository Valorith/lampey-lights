import {Line3,Vector3} from "three";
import {routeLength} from "./stage.js";

// Shortcuts along a wall or the ground must stay close to their support.
function supportedShortcut(surface,a,b,radius){
 if(!surface.clearCableSpan(a,b,radius+.003))return false;
 const start=new Vector3(...a),end=new Vector3(...b);
 if(!surface.nearest(start,.16)||!surface.nearest(end,.16))return true;
 const steps=Math.ceil(start.distanceTo(end)/.16),probe=new Vector3();
 for(let k=1;k<steps;k++)if(!surface.nearest(probe.lerpVectors(start,end,k/steps),.18))return false;
 return true;
}

// Pull slack out of the fitter's intermediate points one waypoint span at a
// time. User bends are boundaries, including a deliberately retraced run.
function fitSpans(surface,waypoints,options){
 const path=[],blocked=[];
 for(let i=1;i<waypoints.length;i++){
  const anchors=waypoints.slice(i-1,i+1),normals=options.normals?.slice(i-1,i+1);
  const fit=surface.route(anchors,{...options,normals});
  if(!fit.length)continue;
  // Neighbouring surfaces can seat the same anchor on opposite sides of
  // trim. Let the full fitter verify their junction instead of bridging it.
  const last=path.at(-1),first=fit[0];
  if(last&&first.some((v,k)=>Math.abs(v-last[k])>.002)&&!surface.clearCableSpan(last,first,options.radius)){
   return surface.route(waypoints,options);
  }
  if(!last||first.some((v,k)=>Math.abs(v-last[k])>1e-6))path.push(first);
  if(fit.obstructed){blocked.push(...fit.blockedSegments);path.push(...fit.slice(1));continue}
  for(let at=0;at<fit.length-1;){
   let next=fit.length-1;
   while(next>at+1&&!supportedShortcut(surface,fit[at],fit[next],options.radius)){
    // Bound the number of clearance queries even on a densely sampled span.
    next-=next-at>32?Math.ceil((next-at)/2):1;
   }
   path.push(fit[next]);at=next;
  }
 }
 if(blocked.length){path.obstructed=true;path.blockedSegments=blocked}
 return path;
}
// Stored routes always use their own waypoints. Estimated controller leads may
// try an approach from the yard when a direct path meets the porch or roof.
export function fitCord(surface,raw,c,targetNormal,guides=[],groundFeed=false){
 const options={radius:c.width/2,normals:c.normals};
 const original=fitSpans(surface,raw,options);
 if(!c.inferred||raw.length<2)return original;
 const a=raw[0],b=raw.at(-1),support=targetNormal||surface.support(b);
 const target=new Vector3(...b),chord=target.distanceTo(new Vector3(...a));
 // A floating imported endpoint has no known mounting surface. Use a clear
 // span to it instead of inventing a post and routing down and back up it.
 // Planted lights have a base, so bring their feed across the terrain.
 if(!support||(groundFeed&&!surface.nearest(target,.18))){
  if(!groundFeed&&surface.clearCableSpan(a,b,options.radius+.003)){
   const waypoints=[a,b],path=fitSpans(surface,waypoints,options);
   if(path.length>=2&&!path.obstructed){path.waypoints=waypoints;return path}
  }
  const ground=surface.cast(target,new Vector3(0,-1,0),Math.max(1,chord+1));
  if(ground?.normal.y>.7&&target.y-ground.point.y>.4){
   const foot=ground.point.clone().addScaledVector(ground.normal,options.radius+.012).toArray();
   const waypoints=[a,foot,b],path=fitSpans(surface,waypoints,options);
   if(path.length>=2&&!path.obstructed&&routeLength(path)<=Math.max(routeLength(original)*1.15,chord*1.55)){
    path.waypoints=waypoints;return path;
   }
  }
 }
 const n=new Vector3(...(support||[0,0,1]));n.y=0;
 let best=original,bestLength=original.obstructed?Infinity:routeLength(original);
 function consider(candidate,limit=bestLength){
  if(routeLength(candidate)>=limit)return null;
  const path=fitSpans(surface,candidate,{radius:options.radius});
  if(path.length<2||path.obstructed||routeLength(path)>=limit)return null;
  path.waypoints=candidate;
  return path;
 }
 function tryRoute(candidate){
  const path=consider(candidate);
  if(path){best=path;bestLength=routeLength(path)}
 }
 if(n.lengthSq()<.01)n.set(0,0,1);n.normalize();
 if(bestLength>chord*1.45+.40){
  tryRoute([a,b]);
  // Try turning inside the box-to-light footprint before sending a lead out into the yard.
  for(const [first,second] of [[0,1],[0,2],[1,0],[1,2],[2,0],[2,1]]){
   const turn=[...a];turn[first]=b[first];
   const rise=[...turn];rise[second]=b[second];
   tryRoute([a,turn,rise,b]);
  }
  if(bestLength>chord*1.45+.40){
   const perpendicular=new Vector3(-n.z,0,n.x);
   for(const offset of [.4,1.4,2.8,4.2])for(const lateral of [0,.55,-.55]){
    const outer=target.clone().addScaledVector(n,offset).addScaledVector(perpendicular,lateral).toArray();
    const near=[outer[0],Math.max(a[1],-.9),outer[2]];
    tryRoute([a,near,outer,b]);
    tryRoute([a,new Vector3(...a).addScaledVector(n,offset).toArray(),near,outer,b]);
   }
  }
 }
 // If a traced cable already passes the destination, borrow its bends up to
 // that span. Skip deliberate turnbacks and cap the extra cable in a shared run.
 let shared=null,limit=bestLength+Math.min(3,bestLength*.45);
 const line=new Line3(),closest=new Vector3(),incoming=new Vector3(),outgoing=new Vector3();
 for(const guide of guides){
  for(let i=2;i<guide.length;i++){
   line.start.fromArray(guide[i-1]);line.end.fromArray(guide[i]);
   if(line.distanceSq()<1e-8)continue;
   incoming.copy(line.start).sub(closest.fromArray(i===2?a:guide[i-2])).normalize();
   line.delta(outgoing).normalize();
   if(incoming.dot(outgoing)<-.85)break;
   if(line.closestPointToPoint(target,true,closest).distanceTo(target)>.35)continue;
   const path=consider([a,...guide.slice(1,i),b],limit);
   if(path){shared=path;limit=routeLength(path)}
  }
 }
 return shared||best;
}


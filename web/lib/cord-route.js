import {Vector3} from "three";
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
export function fitCord(surface,raw,c,targetNormal){
 const options={radius:c.width/2,normals:c.normals};
 const original=fitSpans(surface,raw,options);
 if(!c.inferred||raw.length<2)return original;
 const chord=new Vector3(...raw[0]).distanceTo(new Vector3(...raw.at(-1)));
 if(!original.obstructed&&routeLength(original)<=chord*1.45+.40)return original;
 const a=raw[0],b=raw.at(-1),out=targetNormal||surface.support(b)||[0,0,1],n=new Vector3(...out);n.y=0;
 if(n.lengthSq()<.01)n.set(0,0,1);n.normalize();
 const perpendicular=new Vector3(-n.z,0,n.x),candidates=[];
 for(const offset of [.4,1.4,2.8,4.2])for(const lateral of [0,.55,-.55]){
  const outside=new Vector3(...b).addScaledVector(n,offset).addScaledVector(perpendicular,lateral);
  const approach=new Vector3(...a).addScaledVector(n,offset);
  const outer=outside.toArray(),near=[outer[0],Math.max(a[1],-.9),outer[2]];
  candidates.push([a,approach.toArray(),near,outer,b]);
 }
 candidates.unshift([a,b]);
 let best=original,bestLength=original.obstructed?Infinity:routeLength(original);
 for(const candidate of candidates){if(routeLength(candidate)>=bestLength)continue;const path=fitSpans(surface,candidate,{radius:options.radius});if(path.obstructed)continue;
  const length=routeLength(path);if(length<bestLength){best=path;best.waypoints=candidate;bestLength=length}
 }return best;
}


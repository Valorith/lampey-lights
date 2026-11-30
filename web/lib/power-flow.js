import {cableGroup} from "./stage.js";

// A positive direction follows the stored route. Old drawings can have
// their device at either end. An outlet or supply feeds a controller.
export function powerDirection(cable,design,includeOff=false){
 const {from,to,output}=cable;
 if(cableGroup(cable.kind)!=="power"&&cable.kind!=="pixel")return 0;
 const device=end=>design.devices.find(d=>"d/"+d.id===end);
 const start=device(from),end=device(to);
 const supply=d=>d?.model==="outlet"||d?.model==="supply";
 const reverse=supply(end)||(!supply(start)&&(from?.startsWith("f/")||(!start&&!!end)));
 const source=reverse?end:start,load=reverse?from:to;
 const fixture=design.fixtures.find(f=>"f/"+f.id===load);
 const port=output??(source&&fixture?.device===source.id?fixture.port:null);
 if(!includeOff&&port&&source?.offPorts?.includes(port))return 0;
 return reverse?-1:1;
}

// Keep distance from the source through hidden sections, so a pulse emerges
// on the far side of a corner at the right time.
export function visibleFlowSpans(points,project){
 const spans=[];let current=null,travel=0;
 function sample(p,d){
  const s=project(p);
  if(!s){current=null;return}
  if(!current){current={start:d,end:d,screen:[]};spans.push(current)}
  current.end=d;current.screen.push(s);
 }
 if(points.length)sample(points[0],0);
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
  if(length<.0001)continue;
  const count=Math.ceil(length/.18);
  for(let j=1;j<=count;j++){
   const t=j/count;
   sample(a.map((v,k)=>v+(b[k]-v)*t),travel+length*t);
  }
  travel+=length;
 }
 return {length:travel,spans:spans.filter(s=>s.end>s.start)};
}

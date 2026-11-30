// All coordinates are in metres, oriented from the supply to the light.
const reach=.14, cornerReach=.30, step=.08, cell=.40, minRun=.36;
const mix=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const key=(x,y,z)=>x+","+y+","+z;

function edgesFor(points){
 const edges=[];let travel=0;
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],length=distance(a,b);
  if(length<1e-5)continue;
  const tangent=b.map((v,k)=>(v-a[k])/length),count=Math.ceil(length/step);
  let start=a;
  for(let j=1;j<=count;j++){
   const corner=j===count,end=corner?b:mix(a,b,j/count),mid=mix(start,end,.5);
   edges.push({start,end,mid,tangent,length:length/count,at:travel+(j-1)*length/count,corner});
   start=end;
  }
  travel+=length;
 }
 return edges;
}

function positionAlong(point,edge){
 return Math.max(0,Math.min(edge.length,
  (point[0]-edge.start[0])*edge.tangent[0]+(point[1]-edge.start[1])*edge.tangent[1]+(point[2]-edge.start[2])*edge.tangent[2]));
}
function project(point,edge){
 return mix(edge.start,edge.end,positionAlong(point,edge)/edge.length);
}

// Match a continuous stretch of one *visible* trunk. A close, parallel
// stretch establishes the match; rounded elbows can turn at different times.
function sharedSpans(edges,grid){
 const tracks=new Map();
 for(const [index,edge] of edges.entries()){
  const [x,y,z]=edge.mid.map(n=>Math.floor(n/cell));
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
   const bucket=grid.get(key(i,j,k));if(!bucket)continue;
   for(const ref of bucket){
    const align=dot(edge.tangent,ref.tangent);if(align<-.15)continue;
    const along=positionAlong(edge.mid,ref);
    const dx=edge.mid[0]-ref.start[0]-along*ref.tangent[0],dy=edge.mid[1]-ref.start[1]-along*ref.tangent[1],dz=edge.mid[2]-ref.start[2]-along*ref.tangent[2];
    const gap=dx*dx+dy*dy+dz*dz;if(gap>cornerReach*cornerReach)continue;
    const parallel=align>.94&&Math.abs(dx*ref.tangent[0]+dy*ref.tangent[1]+dz*ref.tangent[2])<.02;
    const score=gap+.022*(1-align)+(parallel?0:.003);
    let track=tracks.get(ref.trace);
    if(!track){track=[];tracks.set(ref.trace,track)}
    if(!track[index]||score<track[index].score)track[index]={ref,at:ref.at+along,parallel,seed:parallel&&align>.98&&gap<reach*reach,score};
   }
  }
 }
 const candidates=[];
 for(const track of tracks.values()){
  for(let i=0;i<track.length;){
   if(!track[i]?.parallel){i++;continue}
   let end=i,forward=track[i].at,last=i;
   while(end<track.length&&track[end]&&track[end].at>=forward-.09){
    forward=Math.max(forward,track[end].at);
    if(track[end].parallel)last=end;
    end++;
   }
   candidates.push({start:i,end:last+1,track,length:edges[last].at+edges[last].length-edges[i].at});
   i=end;
  }
 }
 // Prefer a continuous trunk over switching to a slightly nearer cable at
 // every sample. A crossing or a short parallel touch cannot start a bundle.
 candidates.sort((a,b)=>b.length-a.length);
 const taken=new Uint8Array(edges.length),spans=[];
 for(const candidate of candidates){
  const {track,end}=candidate;
  for(let i=candidate.start;i<end;){
   if(taken[i]||!track[i].parallel){i++;continue}
   let j=i,seedLength=0,last=i;
   while(j<end&&!taken[j]){
    if(track[j].seed)seedLength+=edges[j].length;
    if(track[j].parallel)last=j;
    j++;
   }
   if(seedLength>=minRun){
    taken.fill(1,i,last+1);
    spans.push({start:i,end:last+1,enter:track[i].ref,exit:track[last].ref});
   }
   i=j;
  }
 }
 return spans.sort((a,b)=>a.start-b.start);
}

export function bundlePowerRuns(routes){
 const grid=new Map(),parts=new Map();
 if(routes.length<2)return parts;
 function indexTrace(edges){
  const trace={};
  for(const edge of edges){
   edge.trace=trace;
   const bucketKey=key(...edge.mid.map(n=>Math.floor(n/cell)));
   if(!grid.has(bucketKey))grid.set(bucketKey,[]);
   grid.get(bucketKey).push(edge);
  }
 }
 for(const route of routes){
  const edges=edgesFor(route.points);
  if(!edges.length)continue;
  const spans=grid.size?sharedSpans(edges,grid):[];
  if(!spans.length){indexTrace(edges);continue}
  const pieces=[];
  let cursor=0,seam=edges[0].start,offset=0;
  function branch(end,tip){
   const points=[seam];
   const append=p=>{if(distance(points.at(-1),p)>.001)points.push(p)};
   // Taper onto the branch over the width of the corridor. Retaining the
   // offset lead's elbow immediately after the split can cross the trunk twice.
   const first=edges[cursor],last=edges[end-1];
   if(cursor<end){
    const startAt=first.at,stopAt=last.at+last.length;
    const trim=Math.min(cornerReach,(stopAt-startAt)/2);
    const lo=startAt+(cursor?trim:0),hi=stopAt-(end<edges.length?trim:0);
    for(let i=cursor;i<end;i++){
     const edge=edges[i],stop=edge.at+edge.length;
     if(cursor&&edge.at<=lo&&lo<stop)append(mix(edge.start,edge.end,(lo-edge.at)/edge.length));
     if(edge.corner&&stop>lo&&stop<hi)append(edge.end);
     if(end<edges.length&&edge.at<hi&&hi<=stop)append(mix(edge.start,edge.end,(hi-edge.at)/edge.length));
    }
   }
   append(tip);
   if(points.length>1){pieces.push({points,offset});indexTrace(edgesFor(points))}
  }
  for(const span of spans){
   const first=edges[span.start],last=edges[span.end-1];
   branch(span.start,project(first.start,span.enter));
   cursor=span.end;seam=project(last.end,span.exit);
   offset=last.at+last.length-distance(seam,last.end);
  }
  branch(edges.length,edges.at(-1).end);
  parts.set(route.id,pieces);
 }
 return parts;
}

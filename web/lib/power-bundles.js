// Compare routes in world space, oriented from supply to load. The first
// visible cable owns a shared span. Later cables only draw their branches.
const reach=.14, step=.08, cell=.22, minRun=.36;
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

function project(p,edge){
 const delta=p.map((v,k)=>v-edge.start[k]),along=dot(delta,edge.tangent);
 return mix(edge.start,edge.end,Math.max(0,Math.min(1,along/edge.length)));
}

export function bundlePowerRuns(routes){
 const grid=new Map(),parts=new Map();
 if(routes.length<2)return parts;
 function match(edge){
  const [x,y,z]=edge.mid.map(n=>Math.floor(n/cell));
  let best=null,closest=reach;
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
   const bucket=grid.get(key(i,j,k));if(!bucket)continue;
   for(const other of bucket){
    if(dot(edge.tangent,other.tangent)<.985)continue;
    const along=dot(edge.mid.map((v,k)=>v-other.mid[k]),other.tangent);
    // Limit extension past endpoints. Two cables that merely meet end to end must stay continuous.
    if(Math.abs(along)>other.length/2+.012)continue;
    const gap=distance(edge.mid,project(edge.mid,other));
    if(gap<closest){closest=gap;best=other}
   }
  }
  return best;
 }
 for(const route of routes){
  const edges=edgesFor(route.points);
  if(!edges.length)continue;
  const matches=edges.map(match),pieces=[];
  let points=[edges[0].start],offset=0,changed=false;
  function append(p){if(distance(points.at(-1),p)>.001)points.push(p)}
  function finish(){if(points.length>1)pieces.push({points,offset})}
  for(let i=0;i<edges.length;){
   const owner=matches[i]?.owner;
   let end=i+1;
   if(owner!==undefined)while(end<edges.length&&matches[end]?.owner===owner)end++;
   const first=edges[i],last=edges[end-1],stop=last.at+last.length;
   if(owner!==undefined&&stop-first.at>=minRun){
    changed=true;
    append(first.start);append(project(first.start,matches[i]));finish();
    const seam=project(last.end,matches[end-1]);
    points=[seam];offset=stop-distance(seam,last.end);append(last.end);
   }else{
    for(let j=i;j<end;j++){
     const edge=edges[j];if(edge.corner)append(edge.end);
     edge.owner=route.id;
     const bucketKey=key(...edge.mid.map(n=>Math.floor(n/cell)));
     if(!grid.has(bucketKey))grid.set(bucketKey,[]);
     grid.get(bucketKey).push(edge);
    }
   }
   i=end;
  }
  if(changed){finish();parts.set(route.id,pieces)}
 }
 return parts;
}

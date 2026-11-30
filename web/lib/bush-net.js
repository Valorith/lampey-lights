// The foliage mesh uses the same local frame: a unit-height boxwood, wider than tall.
const widthRatio=1.6;
export function bushPlant(f){
 return {id:f.id,kind:"shrub",point:f.points[0],width:f.size*(f.bushAspect??widthRatio),height:f.size,rotation:f.rotation||0,visible:f.visible};
}

export function fitBushNet(f,plant){
 if(f.shape!=="bushNet"||plant?.kind!=="shrub")return null;
 return {...f,plant:plant.id,points:[[...plant.point]],size:Math.min(20,plant.height),
  bushAspect:plant.width/plant.height,rotation:((plant.rotation||0)%360+360)%360,mount:"",normal:undefined,normals:undefined};
}

export function bushChoices(f,plants){
 const anchor=f.points[0];
 const distance=p=>anchor?Math.hypot(...p.point.map((v,i)=>v-anchor[i])):0;
 return plants.filter(p=>p.kind==="shrub"&&(p.visible||p.id===f.plant)).sort((a,b)=>distance(a)-distance(b)||a.name.localeCompare(b.name));
}

// Sample the outer leaves of the actual boxwood mesh in its local frame. The
// angular bins keep fitting independent of the number of lamps and camera view.
export function canopyEnvelope(positions){
 const sectors=32,bands=18,tau=2*Math.PI,grid=new Float32Array((bands+1)*sectors);
 const slot=(band,sector)=>Math.max(0,Math.min(bands,band))*sectors+(sector+sectors)%sectors;
 for(let i=0;i<positions.length;i+=3){
  const x=positions[i],y=positions[i+1]-.5,z=positions[i+2],r=Math.hypot(x,y,z);
  if(r<.25)continue;
  const band=Math.round(Math.acos(y/r)*bands/Math.PI),sector=Math.round(Math.atan2(z,x)*sectors/tau);
  const k=slot(band,sector);grid[k]=Math.max(grid[k],r);
 }
 // Bridge gaps between leaf clusters as the mesh would when pulled over them.
 const skin=grid.slice();
 for(let j=0;j<=bands;j++)for(let i=0;i<sectors;i++){
  let support=0;
  for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++)support=Math.max(support,grid[slot(j+dj,i+di)]);
  skin[slot(j,i)]=Math.max(grid[slot(j,i)],support*.985);
 }
 return (x,y,z)=>{
  const r=Math.hypot(x,y,z),b=Math.acos(y/r)*bands/Math.PI,s=Math.atan2(z,x)*sectors/tau;
  const j=Math.floor(b),i=Math.floor(s),v=b-j,u=s-i;
  const lerp=(a,b,t)=>a+(b-a)*t;
  const radius=lerp(lerp(skin[slot(j,i)],skin[slot(j,i+1)],u),lerp(skin[slot(j+1,i)],skin[slot(j+1,i+1)],u),v);
  return radius>.25?(radius+.009)/r:1;
 };
}

export function strandToBush(f,groundAt){
 if(f.shape!=="run"||f.locked||f.plant||f.fmFrequency)return null;
 let points=[],size=1;
 if(f.points.length){
  const xs=f.points.map(p=>p[0]),ys=f.points.map(p=>p[1]),zs=f.points.map(p=>p[2]);
  const low=[Math.min(...xs),Math.min(...ys),Math.min(...zs)],high=[Math.max(...xs),Math.max(...ys),Math.max(...zs)];
  const base=[(low[0]+high[0])/2,low[1],(low[2]+high[2])/2];
  points=[groundAt?.(base)??base];
  size=Math.max(.55,Math.min(2.2,Math.max(high[0]-low[0],high[2]-low[2],.9)/widthRatio));
 }
 return {...f,shape:"bushNet",points,size,mount:"",normal:undefined,normals:undefined,rotation:0,
  icicle:undefined,openPath:undefined,visualGroup:undefined};
}

// Map a square sheet to the crown. The four corners hang lower than the middle
// of each hem. Small correlated folds keep adjacent wires resting on the same leaves.
export function bushNetLayout(f,withWire=true,envelope=null,bush=bushPlant(f)){
 const bulbs=[],wire=[];
 if(!f.points.length)return {bulbs,wire};
 const [cx,cy,cz]=bush.point,height=bush.height,radius=bush.width*.53;
 const angle=(bush.rotation||0)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const count=f.count,cols=Math.max(5,Math.ceil(Math.sqrt(count))),rows=Math.max(5,Math.ceil(count/cols));
 function surface(u,v){
  const x=u*Math.sqrt(1-v*v/2),z=v*Math.sqrt(1-u*u/2),r=Math.hypot(x,z);
  const phi=Math.atan2(z,x),theta=r*(1.77+.25*Math.sin(2*phi)**2);
  const fold=1+.024*Math.sin(5*phi+.7)*r+.016*Math.cos(3*phi+2*theta)*r;
  const span=radius*Math.sin(theta)*fold,dx=span*Math.cos(phi-.34),dz=span*Math.sin(phi-.34),rise=.56*Math.cos(theta);
  const fit=envelope?.(dx/bush.width,rise,dz/bush.width)??1;
  return [cx+fit*(dx*cos+dz*sin),cy+height*(.50+fit*rise),cz+fit*(-dx*sin+dz*cos)];
 }
 const nodes=[];
 for(let row=0;row<rows;row++){
  for(let col=0;col<cols;col++){
   const u=2*col/(cols-1)-1,v=2*row/(rows-1)-1,p=surface(u,v);
   nodes.push(p);
   if(!withWire)continue;
   // Follow the curved crown between knots, with a little slack in each span.
   for(const [next,mu,mv] of [[col>0?nodes.at(-2):null,u-1/(cols-1),v],[row>0?nodes.at(-1-cols):null,u,v-1/(rows-1)]]){
    if(!next)continue;
    const mid=surface(mu,mv);
    mid[1]-=Math.min(height*.012,Math.hypot(...p.map((n,k)=>n-next[k]))*.045);
    wire.push(next,mid,mid,p);
   }
  }
 }
 // A continuous serpentine pixel order supports chases across the cloth.
 for(let i=0;i<count;i++){
  const index=count===1?Math.floor(rows/2)*cols+Math.floor(cols/2):Math.round(i*(nodes.length-1)/(count-1));
  const row=Math.floor(index/cols),col=index%cols;
  bulbs.push(nodes[row*cols+(row%2?cols-1-col:col)]);
 }
 return {bulbs,wire};
}

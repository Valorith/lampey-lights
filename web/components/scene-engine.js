import {bushNetLayout} from "../lib/bush-net.js";
import {fmSignLayout} from "../lib/fm-sign.js";
import {bindPropGestures} from "./prop-gestures.js";
import {sceneProp,moveProp} from "../lib/prop-transform.js";
import {createRouteGeometry} from "../lib/route-geometry.js";
import {editRoutePoint} from "../lib/route-edit.js";
import {cabinets,cabinetBottom} from "../lib/controller-layout.js";
import {propertySurface,resolveCableDrag} from "../lib/surface-fit.js";
import {clearWindowTrim,guideNormal} from "../lib/window-mounts.js";
import {depthAtPoints} from "../lib/software-depth.js";
import {lineHandles,locateOnRoute,parallelBundlePoint,pickLineSnap} from "../lib/line-handles.js";
import {findRow,rowAnchor,translateRow} from "../lib/selection.js";
import * as T from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {TransformControls} from "three/addons/controls/TransformControls.js";
import {wirePoints,mounts,mountNames} from "../lib/show";
import {powerFlowOverlay} from "./power-flow.js";
import {stageRenderer} from "./stage-renderer";
import {LIGHT_LAYER} from "./flood-projector.js";
import {plantMesh} from "./plant-mesh.js";
import {routeLength,beamDirection,floodScale,lampOrigin,cablePoints,routedPoints,connected,measuredLength,cableVisible,devicePoint,wallMount} from "../lib/stage";
import {shapePath,measure,along,nearestOnPath,simplify,describe,lightCount,wallYaw,dragTools,toolDefaults} from "../lib/draw-tools.js";
import {fixtureRectangle,resizeRectangleSide,collectSnapEdges} from "../lib/strand-rect.js";
import {isIcicle,icicleBulbs,icicleEnds} from "../lib/icicle.js";

const vec=p=>new T.Vector3(...p);
const views={"Street trees":[[-6.7,3.4,23],[-6.6,2.4,8.5]],Street:[[12.4,6.8,22.1],[0,2,-2.4]],Front:[[0,3.6,24],[0,2.5,-1]],Driveway:[[23,5.1,5.5],[2,1,-4]],"Back stairs":[[7.25,1.48,-8.68],[.94,.98,-9.42]],Pool:[[13.5,10,-29.5],[0,1,-10]],"Rear elevation":[[.7,2.3,-33],[.4,2.05,-9.8]],Overhead:[[0,35,-3],[0,0,-3]]};
export const viewNames=Object.keys(views);
const onBuilding=f=>f?.shape==="run"&&!f.plant;
const mountPoint=(f,p)=>onBuilding(f)?clearWindowTrim(p):p;
function samples(f,path,slotIndex=0,slotCount=1){
 const pts=path.map(vec);if(pts.length<=1||f.shape==="bushNet")return pts;
 if(f.shape==="flood")return [vec(lampOrigin(f)).addScaledVector(vec(beamDirection(f)),.09*floodScale(f))];
 if(isIcicle(f))return icicleBulbs(path,Math.min(f.count,1024),f.icicle,slotIndex,slotCount).map(p=>vec(onBuilding(f)?clearWindowTrim(p):p));
 const dist=[0];for(let i=1;i<pts.length;i++)dist.push(dist[i-1]+pts[i].distanceTo(pts[i-1]));
 const total=dist.at(-1);
 const count=f.shape==="flood"?1:Math.min(f.count,1024);let s=1;
 return Array.from({length:count},(_,i)=>{
  const frac=slotCount>1?Math.min(1,(i+slotIndex/slotCount)/Math.max(1,count)):i/Math.max(1,count-1);
  const t=total*frac;
  while(s<pts.length-1&&dist[s]<t)s++;
  const p=pts[s-1].clone().lerp(pts[s],(t-dist[s-1])/(dist[s]-dist[s-1]||1));
  return onBuilding(f)?vec(clearWindowTrim(p.toArray())):p;
 });
}
function frameColor(f,i,time,playing){
 const alternate=f.shape==="flood"?(playing&&Math.floor(time)%2):i%2;
 const c=new T.Color(f.effect==="alternate"&&alternate?f.color2:f.color);
 if(f.effect==="cycle"&&playing)c.setHSL((time*.12+(f.shape==="flood"?0:i*.009))%1,.92,.55);
 let a=f.brightness/100;if(playing){if(f.effect==="chase")a*=.14+.86*Math.pow((1+Math.cos(i*.38-time*4))/2,4);
 if(f.effect==="twinkle")a*=.27+.73*Math.pow((1+Math.sin(i*107+time*(2+i%5)))/2,2);if(f.effect==="fade")a*=.2+.8*(1+Math.cos(time*2))/2}
 return c.multiplyScalar(a);
}
export function createScene(host,events){
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(42,1,.08,200);
 const base=new T.Group();scene.add(base);
 const canvas=document.createElement("canvas");canvas.className="sceneCanvas";canvas.tabIndex=0;canvas.setAttribute("aria-label","Interactive 3D property");host.append(canvas);
 let gl;try{gl=new T.WebGLRenderer({canvas,antialias:true,alpha:true,stencil:true,powerPreference:"low-power"});gl.setPixelRatio(Math.min(devicePixelRatio,1.65));gl.setClearColor(0,0)}catch{}
 const cpuCanvas=gl?null:document.createElement("canvas");if(cpuCanvas){cpuCanvas.className="sceneCanvas";host.append(cpuCanvas);canvas.hidden=true}
 const surface=cpuCanvas||canvas,ctx=cpuCanvas?.getContext("2d");
 const flow=powerFlowOverlay(host),reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
 const overlay=document.createElement("canvas");overlay.className="overlayCanvas";host.append(overlay);const ink=overlay.getContext("2d");
 const controls=new OrbitControls(cam,surface);controls.minDistance=2;controls.maxDistance=87;controls.maxPolarAngle=Math.PI*.49;controls.enableDamping=false;
 const ambient=new T.HemisphereLight(0xb7ceff,0x707969,2);scene.add(ambient);
 const key=new T.DirectionalLight(0xffebca,2);key.position.set(-5,11,9);scene.add(key);
 const grid=new T.GridHelper(100,80,0x30464c,0x30464c);grid.position.y=-3.17;grid.material.transparent=true;grid.material.opacity=.22;scene.add(grid);
 let depthCache=null,depthKey="",wires=[],state={},runs=[],triangles=[],labels=[],pickMeshes=[],model,disposed=false,raf=0,last=0,w=1,h=1,down=null,bulbs,mat,coords,colors,projection=[];
 const ray=new T.Raycaster();
 const blockedRoutes=new Set();
 let fitted=null, routes=createRouteGeometry(null), previewPath=[];
 // Light strands stay visible even when a span crosses trim or sills so adjustments never vanish or fail.
 const fixturePath=f=>{const path=routes.fixture(f);return !path.obstructed?path:(path.length>=2?path:wirePoints(f))};
 // Obstructed cables stay visible with red highlight spans so you can pull them clear.
 const cordPath=(c,design)=>{const path=routes.cable(c,design);if(path.obstructed&&!c.inferred)blockedRoutes.add(c.name);return path};
 const stage=stageRenderer(scene,cordPath);
 function screen(p){const v=p.clone().project(cam);return {x:(v.x+1)*w/2,y:(1-v.y)*h/2,z:v.z}}
 let ghost=null,ghostPlant=null,ghostRoot=null;
 function clearPlantPreview(){
  if(ghost){scene.remove(ghost);for(const m of ghost.children){m.geometry.dispose();m.material.dispose()}}
  ghost=null;ghostPlant=null;ghostRoot=null;invalidate();
 }
 function propertyHit(ev,offset={x:0,y:0}){
  const rect=surface.getBoundingClientRect();
  if(!rect.width||!rect.height||!host.contains(document.elementFromPoint(ev.clientX,ev.clientY)))return null;
  const x=(ev.clientX-rect.left+offset.x)/rect.width,y=(ev.clientY-rect.top+offset.y)/rect.height;
  if(x<0||x>1||y<0||y>1)return null;
  cam.updateMatrixWorld();
  ray.setFromCamera({x:2*x-1,y:1-2*y},cam);
  return ray.intersectObjects(pickMeshes,false).find(h=>h.object.userData.placement_surface!==false);
 }
 function isLawn(hit){return hit&&(hit.object.material?.name==="Lawn"||/^graded[ _]lawn$/i.test(hit.object.name))}
 function lawnAt(ev){const hit=propertyHit(ev);return isLawn(hit)?hit.point.toArray():null}
 function previewPlant(plant,ev){
  if(ghostPlant?.id!==plant.id){clearPlantPreview();ghostPlant=plant}
  if(!gl&&!plantImages.has(plant.kind)){
   const image=new Image();image.onload=invalidate;image.src="/plants/"+plant.kind+".webp";plantImages.set(plant.kind,image);
  }
  ghostRoot=lawnAt(ev);
  if(gl&&ghostRoot&&!ghost){
   ghost=plantMesh(plant);
   for(const m of ghost.children){m.material.transparent=true;m.material.opacity=.76;m.material.depthWrite=false}
   scene.add(ghost);
  }
  if(ghost){ghost.visible=!!ghostRoot;if(ghostRoot)ghost.position.fromArray(ghostRoot)}
  invalidate();return ghostRoot;
 }
 function resolveHit(ev,{ignorePlants=false}={}){
  const rect=surface.getBoundingClientRect(),x=ev.clientX-rect.left,y=ev.clientY-rect.top;
  ray.setFromCamera({x:2*x/w-1,y:1-2*y/h},cam);
  const skipPlants=ignorePlants||state.mode==="plant"||state.mode==="cable";
  const hit=ray.intersectObjects(skipPlants?pickMeshes:[...pickMeshes,...stage.surfaces()],false).find(v=>v.object.userData.placement_surface!==false);
  let normal=null,point=hit?.point.clone();if(point&&hit.face){const norm=hit.face.normal.clone().transformDirection(hit.object.matrixWorld);if(norm.dot(ray.ray.direction)>0)norm.negate();normal=norm.toArray();point.addScaledVector(norm,.045)}
  return {x,y,normal,point:point&&["draw","edit"].includes(state.mode)?clearWindowTrim(point.toArray()):point?.toArray(),distance:hit?.distance??Infinity,surfaceName:hit?.object.name}
 }
 // Project onto a plane through the last valid surface point when dragging past a mesh edge.
 function fallbackPlaneHit(anchorPoint,anchorNormal){
  if(!anchorPoint)return null;
  const n=anchorNormal&&Math.hypot(...anchorNormal)>.1?vec(anchorNormal).normalize():new T.Vector3(0,1,0);
  const plane=new T.Plane().setFromNormalAndCoplanarPoint(n,vec(anchorPoint));
  const out=new T.Vector3();
  if(!ray.ray.intersectPlane(plane,out))return null;
  const delta=out.clone().sub(vec(anchorPoint));
  if(delta.length()>22)out.copy(vec(anchorPoint)).addScaledVector(delta.normalize(),22);
  return {point:out.toArray(),normal:n.toArray()};
 }
 function invalidate(){if(!raf&&!disposed&&state.active!==false)raf=requestAnimationFrame(draw)}
 // Camera moves swing around the target so a change of view orbits the house instead of cutting through it.
 let tween=null;const still=typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches;
 function fly(position,target,ms=720){
  if(!gl||still||ms<=0){tween=null;cam.position.copy(position);controls.target.copy(target);controls.update();invalidate();return}
  const a=new T.Spherical().setFromVector3(cam.position.clone().sub(controls.target)),b=new T.Spherical().setFromVector3(position.clone().sub(target));
  const turn=((b.theta-a.theta+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
  tween={a,b,turn,from:controls.target.clone(),to:target.clone(),start:performance.now(),ms};invalidate()
 }
 function stepTween(now){
  const k=Math.min(1,Math.max(0,(now-tween.start)/tween.ms)),e=k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2,{a,b}=tween,mix=(x,y)=>x+(y-x)*e;
  controls.target.lerpVectors(tween.from,tween.to,e);
  cam.position.setFromSpherical(new T.Spherical(mix(a.radius,b.radius),mix(a.phi,b.phi),a.theta+tween.turn*e)).add(controls.target);
  if(k>=1)tween=null;controls.update()
 }
 function preset(name,instant=false){
  const [p,t]=views[name]||views.Street;const target=vec(t);fly(vec(p).sub(target).multiplyScalar(Math.max(1,1.12/(w/h))).add(target),target,instant?0:720)
 }
 function focus(point){const target=vec(point),offset=cam.position.clone().sub(controls.target);offset.setLength(Math.min(Math.max(offset.length(),4),13));fly(target.clone().add(offset),target,560)}
 function resize(){if(!host.clientWidth||!host.clientHeight)return;w=Math.max(1,host.clientWidth);h=Math.max(1,host.clientHeight);cam.aspect=w/h;cam.updateProjectionMatrix();gl?.setSize(w,h,false);
  for(const c of [overlay,cpuCanvas].filter(Boolean)){c.width=w;c.height=h}invalidate()}
 const observer=new ResizeObserver(resize);observer.observe(host);resize();preset("Street",true);controls.addEventListener("change",invalidate);controls.addEventListener("start",()=>{tween=null});
 new GLTFLoader().load("/property.glb?rev=retaining-wall-grade-1",asset=>{
  if(disposed){asset.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});return}
  model=asset.scene;base.add(model);model.updateMatrixWorld(true);
  model.traverse(obj=>{if(!obj.isMesh)return;for(let a=obj;a;a=a.parent){if(/Evergreens.and.foundation.shrubs/i.test(a.name)){obj.visible=false;return}}pickMeshes.push(obj);obj.layers.enable(LIGHT_LAYER);
   if(!ctx)return;const geo=obj.geometry,attr=geo.attributes.position,ix=geo.index,materials=Array.isArray(obj.material)?obj.material:[obj.material];
   const vs=Array.from({length:attr.count},(_,i)=>new T.Vector3().fromBufferAttribute(attr,i).applyMatrix4(obj.matrixWorld));
   for(const g of geo.groups.length?geo.groups:[{start:0,count:ix?.count||attr.count,materialIndex:0}]){
    const m=materials[g.materialIndex]||materials[0];
    for(let j=g.start;j<g.start+g.count;j+=3){const [a,b,c]=[0,1,2].map(k=>vs[ix?ix.getX(j+k):j+k]);const n=b.clone().sub(a).cross(c.clone().sub(a)).normalize();const lum=.55+.45*Math.max(0,n.dot(new T.Vector3(-.4,.8,.45)));
     const color=m.color.clone().multiplyScalar(lum);triangles.push({a,b,c,n,day:"#"+color.getHexString(),night:"#"+color.multiply(new T.Color(.26,.34,.48)).getHexString()})}
   }
  });fitted=propertySurface(pickMeshes);routes=createRouteGeometry(fitted);depthCache=null;if(state.design){state={...state,design:routes.placeBodies(state.design)};rebuild()}events.ready(routes);invalidate()
 },undefined,()=>events.fail("The property could not load. Reload to retry."));
 function rebuild(){
  depthCache=null;blockedRoutes.clear();
  wires=state.design?routes.cables(state.design):[];
  buildSnaps();
  if(state.design)stage.sync(state.design,pickMeshes,!!ctx);
  if(bulbs){scene.remove(bulbs);bulbs.geometry.dispose();mat.dispose()}
  for(const r of runs)if(r.board){scene.remove(r.board);r.board.geometry.dispose();r.board.material.dispose()}
  const activeFixtures=(state.design?.fixtures||[]).filter(f=>f.visible&&f.points.length);
  const vgCounts=new Map(), vgIndex=new Map();
  for(const f of activeFixtures)if(f.visualGroup)vgCounts.set(f.visualGroup,(vgCounts.get(f.visualGroup)||0)+1);
  runs=activeFixtures.map(f=>{
   let slot=0, slots=1;
   if(f.visualGroup&&(vgCounts.get(f.visualGroup)||0)>1){
    slots=vgCounts.get(f.visualGroup);
    slot=vgIndex.get(f.visualGroup)||0;
    vgIndex.set(f.visualGroup,slot+1);
   }
   const sign=fmSignLayout(f);
   const bush=f.shape==="bushNet"&&f.plant?state.design.plants?.find(p=>p.id===f.plant):undefined;
   const net=f.shape==="bushNet"?bushNetLayout(f,true,stage.bushEnvelope(f.plant||f.id),bush):null;
   let board=null;
   if(sign){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.Float32BufferAttribute(sign.corners.flat(),3));
    geometry.setIndex([0,1,2,0,2,3]);
    board=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x11161b,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1}));
    board.userData.fixtureId=f.id;
    scene.add(board);
   }
   if(net&&gl){
    const geometry=new T.BufferGeometry().setFromPoints(net.wire.map(vec));
    board=new T.LineSegments(geometry,new T.LineBasicMaterial({color:0x29392c,transparent:true,opacity:.74,depthWrite:false}));
    scene.add(board);
   }
   const diameter=sign?sign.pitch*.9:net?Math.min(.125,.058*f.size+.027)*(state.night?1.55:1):0;
   return {f,sign,board,net,diameter,pts:net?net.bulbs.map(vec):sign?sign.leds.map(vec):samples(f,fixturePath(f),slot,slots),off:state.design.devices.find(d=>d.id===f.device)?.offPorts?.includes(f.port)};
  });
  const total=runs.reduce((n,r)=>n+r.pts.length,0);coords=new Float32Array(total*3);colors=new Float32Array(total*3);
  const diameters=new Float32Array(total);
  let k=0;for(const r of runs)for(const p of r.pts){p.toArray(coords,k);diameters[k/3]=r.diameter;k+=3}
  const geo=new T.BufferGeometry();geo.setAttribute("diameter",new T.BufferAttribute(diameters,1));geo.setAttribute("position",new T.BufferAttribute(coords,3));geo.setAttribute("color",new T.BufferAttribute(colors,3));
  mat=new T.ShaderMaterial({vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{pixelScale:{value:1},night:{value:state.night?1:0}},vertexShader:"varying vec3 v; attribute float diameter; uniform float pixelScale; uniform float night; void main(){v=color;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=diameter>0.?max(1.,diameter*pixelScale/max(.08,-p.z)):clamp((night>.5?200.:120.)/max(1.,-p.z),3.,18.);gl_Position=projectionMatrix*p;}",fragmentShader:"varying vec3 v;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.||max(v.r,max(v.g,v.b))<.0001)discard;float glow=exp(-4.*r*r);gl_FragColor=vec4(mix(v,vec3(1.),.42*exp(-28.*r*r)),glow);}"});
  bulbs=new T.Points(geo,mat);bulbs.frustumCulled=false;scene.add(bulbs);invalidate()
 }
 function draw(now){
  raf=0;if(disposed||state.active===false)return;if(!tween&&state.play&&now-last<(gl?25:130)&&document.hasFocus()){invalidate();return}last=now;if(tween)stepTween(now);
  ambient.intensity=state.night?.82:2;ambient.color.set(state.night?0xaac6ff:0xe9f2ff);key.intensity=state.night?.64:2.15;key.color.set(state.night?0xbdd1ff:0xffedcd);
  cam.updateMatrixWorld();ink.clearRect(0,0,w,h);
  let k=0;projection=[];const time=now/1000;
  const off=(f)=>state.design?.devices.find(d=>d.id===f.device)?.offPorts?.includes(f.port);
  const sampleColor=(f,i,count,t,playing)=>{
   // All on: every light at its own colour and full brightness, ignoring the show and switched-off outputs.
   if(state.allOn)return new T.Color(f.color);
   if(off(f))return new T.Color(0);
   const sampled=state.frameSampler?.(f,i,count,t);
   if(sampled)return new T.Color(sampled[0],sampled[1],sampled[2]);
   return frameColor(f,i,t,playing);
  };
  stage.update(state,(f,i,t,playing)=>sampleColor(f,i,1,t,playing),time);
  const pixelScale=h*cam.projectionMatrix.elements[5]/2;
  if(reducedMotion.matches||document.hidden||!document.hasFocus())flow.clear();
  else{
   const view=w+","+h+","+cam.matrixWorld.elements.join(",");
   flow.update(stage.flowPaths(),view,(p,width)=>{
    const world=vec(p),s=screen(world);
    if(s.z< -1||s.z>1||s.x< -8||s.x>w+8||s.y< -8||s.y>h+8)return null;
    const dir=world.clone().sub(cam.position),distance=dir.length();
    if(fitted?.cast(cam.position,dir.divideScalar(distance),distance-.05,false))return null;
    return {...s,width:Math.min(15,Math.max(2.3,width*pixelScale/(-world.applyMatrix4(cam.matrixWorldInverse).z)))};
   });
  }
  for(const {f,pts,diameter,off:disabled} of runs){
   pts.forEach((point,index)=>{
    const color=disabled&&!state.allOn?new T.Color(0):sampleColor(f,index,pts.length,time,state.play);
    color.toArray(colors,k);k+=3;
    const pixel={...screen(point),id:f.id,c:"#"+color.getHexString()};
    if(!gl&&diameter){
     const depth=-point.clone().applyMatrix4(cam.matrixWorldInverse).z;
     pixel.radius=Math.max(.65,diameter*.5*pixelScale/Math.max(.08,depth));
    }
    projection.push(pixel);
   });
  }
  if(bulbs){bulbs.geometry.attributes.color.needsUpdate=true;mat.uniforms.pixelScale.value=pixelScale*(gl?.getPixelRatio()||1)}
  if(gl){stage.shadows(gl,scene);gl.render(scene,cam);stage.overlay(gl,scene,cam)}else if(ctx){
   ctx.clearRect(0,0,w,h);const faces=[];
   for(const tri of triangles){if(tri.n.dot(cam.position.clone().sub(tri.a))<=0)continue;const a=screen(tri.a),b=screen(tri.b),c=screen(tri.c);
    if(a.z>1||a.z< -1||Math.abs((a.x-b.x)*(c.y-b.y)-(c.x-b.x)*(a.y-b.y))<.52)continue;
    faces.push({z:(a.z+b.z+c.z)/3,a,b,c,fill:state.night?tri.night:tri.day})}
   for(const {sign} of runs)if(sign){
    const [a,b,c,d]=sign.corners.map(p=>screen(vec(p)));
    for(const tri of [[a,b,c],[a,c,d]])if(tri.every(p=>p.z>=-1&&p.z<=1)){
     faces.push({a:tri[0],b:tri[1],c:tri[2],z:tri.reduce((sum,p)=>sum+p.z,0)/3,fill:"#11161b"});
    }
   }
   stage.software(faces,screen,state.night);
   const key=[...cam.matrixWorld.elements,w,h,state.sel,state.wiring].join(",");
   if(!depthCache||key!==depthKey){depthKey=key;depthCache=depthAtPoints(faces,w,h)}
   faces.sort((a,b)=>b.z-a.z);for(const f of faces){ctx.globalAlpha=f.alpha??1;if(f.a){ctx.fillStyle=f.fill;ctx.beginPath();ctx.moveTo(f.a.x,f.a.y);ctx.lineTo(f.b.x,f.b.y);ctx.lineTo(f.c.x,f.c.y);ctx.closePath();ctx.fill()}}ctx.globalAlpha=1;
   ctx.strokeStyle=state.night?"#233529":"#374832";ctx.lineWidth=1;
   ctx.beginPath();
   for(const {net} of runs)if(net)for(let i=0;i<net.wire.length;i+=2){
    const a=screen(vec(net.wire[i])),b=screen(vec(net.wire[i+1]));
    if(depthCache({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2})){ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)}
   }
   ctx.stroke();
   for(const p of [...projection,...faces.filter(f=>!f.a)]){if(!depthCache(p)||p.c==="#000000")continue;ctx.fillStyle=p.c;ctx.beginPath();ctx.arc(p.x,p.y,p.radius??2,0,Math.PI*2);ctx.fill()}
  }
  function line(points,color,dash=[]){if(!points.length)return;ink.strokeStyle=color;ink.lineWidth=1.6;ink.setLineDash(dash);ink.beginPath();points.forEach((p,i)=>{const v=screen(vec(p));if(i)ink.lineTo(v.x,v.y);else ink.moveTo(v.x,v.y)});ink.stroke();ink.setLineDash([])}
  function dot(p,color,r){const v=screen(vec(p));ink.beginPath();ink.fillStyle=color;ink.arc(v.x,v.y,r,0,Math.PI*2);ink.fill()}
  const chosen=new Set(state.multi||[]);
  if(state.mode==="select"&&chosen.size>1)for(const id of chosen){
   const prop=sceneProp(state.design,id);
   if(prop){const s=screen(vec(prop.point));if(s.z>=-1&&s.z<=1){ink.beginPath();ink.arc(s.x,s.y,7,0,Math.PI*2);ink.strokeStyle=prop.row.locked?"#ffffff88":"#ffe097";ink.lineWidth=2;ink.stroke()}continue}
   const f=state.design?.fixtures.find(x=>x.id===id);if(f?.visible&&f.points.length>1)line(fixturePath(f),"#ffe097b0",[3,4]);
  }
  const selectedProp=state.mode==="select"&&chosen.size<2&&sceneProp(state.design,state.sel);
  if(selectedProp&&!selectedProp.row.locked){
   const base=screen(vec(selectedProp.point));
   if(base.z>=-1&&base.z<=1){ink.beginPath();ink.arc(base.x,base.y,6,0,Math.PI*2);ink.fillStyle="#13202c";ink.fill();ink.strokeStyle="#ffe097";ink.lineWidth=2;ink.stroke()}
  }else if(state.mode==="select"&&chosen.size<2&&state.sel){
   const selRun=state.design?.fixtures.find(x=>x.id===state.sel&&x.shape==="run"&&x.visible&&x.points.length>1);
   if(selRun)line(fixturePath(selRun),"#ffe097b0",[3,4]);
  }
  if(ghostRoot){
   const [x,y,z]=ghostRoot,r=ghostPlant.width*.5;
   line(Array.from({length:41},(_,i)=>[x+r*Math.sin(i*Math.PI/20),y+.025,z+r*Math.cos(i*Math.PI/20)]),"#c6e4a1",[4,3]);
   if(!gl){const foot=screen(vec(ghostRoot)),top=screen(vec([x,y+ghostPlant.height,z]));
    const img=plantImages.get(ghostPlant.kind);
    if(img?.naturalWidth){const height=Math.max(4,foot.y-top.y);ink.globalAlpha=.8;ink.drawImage(img,foot.x-height*.76,top.y-height*.08,height*1.52,height*1.15);ink.globalAlpha=1}
    else line([ghostRoot,[x,y+ghostPlant.height,z]],"#c6e4a1");
   }
  }
  labels=[];
  function tag(p,text,color,id){const s=screen(vec(p));if(s.z>1||s.z< -1)return;ink.font="600 12px Figtree, system-ui, sans-serif";const tw=ink.measureText(text).width+20;let y=s.y-30;for(let n=0;n<4&&labels.some(l=>Math.abs(l.y-y)<21&&Math.abs(l.x-s.x)<(tw+l.w)/2);n++)y-=22;const x=s.x-tw/2;ink.fillStyle="#0a101dee";ink.beginPath();ink.roundRect(x,y,tw,21,6);ink.fill();ink.strokeStyle="#ffffff2e";ink.lineWidth=1;ink.stroke();ink.fillStyle=color;ink.beginPath();ink.roundRect(x+4,y+5,2.5,11,1.2);ink.fill();ink.fillStyle="#f5f0e6";ink.fillText(text,x+10,y+14.5);labels.push({x:s.x,y,w:tw,id})}
  for(const r of runs){if(r.pts.length&&(state.labels||r.f.id===state.sel||r.f.id===state.hover||chosen.has(r.f.id)))tag(r.pts[Math.floor(r.pts.length/2)].toArray(),r.f.name,r.f.color,r.f.id);
   if(state.mode==="edit"&&r.f.id===state.sel)line(fixturePath(r.f),"#ffce80")}
  const box=state.design?.devices.find(d=>d.id===state.sel&&d.point&&d.visible!==false);
  if(box){for(const f of state.design.fixtures.filter(f=>f.device===box.id&&f.points.length&&f.visible)){
    const end=f.points[0],c=wires.find(c=>[c.from,c.to].includes("d/"+box.id)&&[c.from,c.to].includes("f/"+f.id));
    if(c?.visible)dot(cablePoints(c,state.design)[0],c.color,3);

    dot(end,f.color,4);
   }}
  for(const p of state.design?.plants||[])if(p.visible&&(p.id===state.sel||p.id===state.hover||state.labels||chosen.has(p.id)))tag([p.point[0],p.point[1]+p.height*.7,p.point[2]],p.name,"#8db88e",p.id);
  const hovered=!(state.wiring||box)&&state.design?.devices.find(d=>d.id===state.hover&&d.point&&d.visible!==false);if(hovered)tag(hovered.point,hovered.name,"#79dccc",hovered.id);
  const selCable=wires.some(c=>c.id===state.sel);
  if((state.wiring||box||selCable)&&state.design){
   for(const d of state.design.devices.filter(d=>d.point&&d.visible!==false)){const parent=state.design.devices.find(p=>p.id===d.parent&&p.point&&p.visible!==false);if(parent&&(state.wiring||box?.id===d.id||box?.id===parent.id)&&!wires.some(c=>[c.from,c.to].includes("d/"+d.id)&&[c.from,c.to].includes("d/"+parent.id)))line([parent.point,d.point],d.model==="rx"?"#bfa8e7":"#83acc3",[2,6]);if(state.labels||d.id===state.sel||d.id===state.hover)tag(d.point,d.name,"#79dccc",d.id)}
   for(const c of wires){if(!cableShown(c))continue;const pts=cablePoints(c,state.design);if(state.labels||c.id===state.sel||c.id===state.hover)tag(pts[Math.floor(pts.length/2)],c.name,c.color,c.id);
    // Keep obstructed spans visible through walls so you can always grab and pull them clear.
    const cp=cordPath(c,state.design);
    if(cp.obstructed&&!(lineDrag?.moving&&lineDrag.line.id===c.id)&&!(axisDrag?.point?.line.id===c.id)){
     for(const span of cp.blockedSegments||[])line(span,"#ff5a67",[6,4]);
    }
   }
  }
  if(state.draft?.length&&!(state.mode==="cable"&&cablePreview)){line(previewPath,state.routeColor||state.ghost?.color||"#ffe097",[4,3]);state.draft.forEach(p=>dot(p,"#ffe097",4))}
  paintTools();
  if(tween||(state.play&&!document.hidden&&document.hasFocus()))invalidate()
 }
 // ---- Placement tools: hover cursor, snapping, live previews and drag-to-draw.
 let cursor=null,anchor=null,stroke=null,dragDraw=null,shapePreview=null,cablePreview=null,feature=null,snapSets={vertices:[],lines:[]},lastMove=null,moveRaf=0;
 const placing=()=>["draw","prop","box","plant","aim","cable"].includes(state.mode);
 const camRight=()=>new T.Vector3().setFromMatrixColumn(cam.matrixWorld,0).toArray();
 const toolOptions=shift=>({...toolDefaults,...state.toolOpts,square:shift,right:camRight()});
 function buildSnaps(){
  const vertices=[],lines=[];
  for(const [key,pts] of Object.entries(mounts)){const normal=guideNormal(key);lines.push({key,snapKey:"mount:"+key,pts,normal});pts.forEach((p,i)=>vertices.push({p,normal,key:"mount:"+key+":"+i}))}
  for(const f of state.design?.fixtures||[])if(f.shape==="run"&&f.visible&&!f.plant&&!f.mount&&f.points.length>1){lines.push({pts:f.points,id:f.id,snapKey:"strand:"+f.id});f.points.forEach((p,i)=>vertices.push({p,id:f.id,key:"strand:"+f.id+":"+i,normal:f.normals?.[i]}))}
  snapSets={vertices,lines};
 }
 // Pull the cursor onto a nearby corner or edge of the house or of another strand.
 function snapped(hit,off){
  if(!hit.point||off||state.toolOpts?.snap===false||!["path","line","rect","circle","arc","swag"].includes(state.tool))return {...hit,kind:null};
  const p=vec(hit.point);let best=null;
  const first=state.tool==="path"&&state.draft?.length>2?[{p:state.draft[0],close:true}]:[];
  for(const c of [...first,...snapSets.vertices]){const q=vec(c.p);if(q.distanceTo(p)>.6)continue;const s=screen(q),d=Math.hypot(s.x-hit.x,s.y-hit.y);
   if(d<13&&(!best||d<best.d))best={d,point:[...c.p],normal:c.normal||hit.normal,kind:c.close?"close":"vertex"}}
  if(best)return {...hit,...best};
  for(const l of snapSets.lines){const near=nearestOnPath(hit.point,l.pts);if(near.distance<.11&&(!best||near.distance<best.d))best={d:near.distance,point:near.point,normal:l.normal||hit.normal,kind:"edge"}}
  return best?{...hit,...best}:{...hit,kind:null};
 }
 // Hold a segment level or plumb when the cursor is nearly there, or always with Shift.
 function aligned(prev,t,force,reSeat=false){
  if(!prev||!t.point||(t.kind&&!force))return t;
  const {du,dv,basis}=measure(prev,t.point,t.normal||[0,0,1],camRight());
  const tolerance=force?Infinity:Math.max(.025,Math.min(.06,cam.position.distanceTo(vec(t.point))*.0035));
  const shift=(axis,amount)=>{
   let pt=t.point.map((v,i)=>v-axis[i]*amount);
   if(reSeat&&fitted&&t.normal){
    const n=vec(t.normal).normalize();
    const hit=fitted.cast(vec(pt).addScaledVector(n,.6),n.clone().negate(),1.4);
    if(hit&&hit.normal.dot(n)>.7&&hit.point.distanceTo(vec(pt))<.10)pt=hit.point.clone().addScaledVector(hit.normal,.045).toArray();
   }
   return pt;
  };
  if(Math.abs(dv)<tolerance&&Math.abs(dv)<=Math.abs(du))return {...t,point:shift(basis.v,dv),kind:"level",alignFrom:prev};
  if(Math.abs(du)<tolerance)return {...t,point:shift(basis.u,du),kind:"plumb",alignFrom:prev};
  return t;
 }
 function snapEndpoint(raw){
  if(!state.design)return null;
  const canFrom=!state.cableFrom&&!(state.cableMid?.length),canTo=!state.cableTo;
  if(!canFrom&&!canTo)return null;
  const candidates=[];
  for(const end of state.ends||[]){
   if(end.id===state.cableFrom||end.id===state.cableTo||end.item.visible===false)continue;
   if(vec(end.point).distanceTo(cam.position)>raw.distance+.14)continue;
   candidates.push({key:"plug:"+end.id,point:end.point,normal:null,kind:"plug",plugId:end.id,plugName:end.name});
  }
  return pickLineSnap(candidates,raw,p=>screen(vec(p)),cursor?.key,12);
 }
 function aim(e){
  const raw=resolveHit(e,{ignorePlants:state.mode==="cable"});
  if(state.mode==="cable"){
   if(!e.altKey&&state.toolOpts?.snap!==false){const plug=snapEndpoint(raw);if(plug)return {...raw,...plug,raw:plug.point}}
   if(!raw.point)return {...raw,kind:null,raw:null};
   const prev=state.cablePrev||state.draft?.at(-1)||null,next=state.cableEnd||null;
   const t=snapLine(raw,e,{id:state.cableId||"",group:"cables",pts:[],radius:(state.cableWidth||.04)/2},[prev,next].filter(Boolean));
   return {...t,raw:raw.point};
  }
  if(state.mode!=="draw")return {...raw,kind:null,raw:raw.point};
  let t=snapped(raw,e.altKey);const from=state.tool==="path"?state.draft?.at(-1):state.tool==="line"?(anchor||dragDraw?.start)?.point:null;
  if(from&&(e.shiftKey||(!e.altKey&&state.toolOpts?.snap!==false)))t=aligned(from,t,e.shiftKey);return {...t,raw:raw.point};
 }
 function refreshPreview(){
  shapePreview=null;cablePreview=null;feature=null;
  if(state.mode==="cable"){
   const start=state.cableStart?[state.cableStart]:[],mid=state.cableMid||[],end=state.cableEnd?[state.cableEnd]:[];
   const pt=cursor?.point&&(state.lift&&!cursor.plugId?[cursor.point[0],cursor.point[1]+state.lift,cursor.point[2]]:cursor.point);
   const pts=[...start,...mid,...(pt?[pt]:[]),...end];
   if(pts.length>=2&&state.cablePending){
    const norms=[...(state.cableStart?[null]:[]),...(state.cableNormals||[]),...(pt?[state.lift||cursor.plugId?null:cursor.normal||null]:[]),...(state.cableEnd?[null]:[])];
    const candidate={...state.cablePending,points:pts,normals:norms,to:cursor?.plugId&&!state.cableTo?cursor.plugId:state.cablePending.to};
    const path=routes.cable(candidate,state.design);
    cablePreview={pts,path,point:pt};
    stage.setPreviewCable(state.cableId,path,state.routeColor||state.cablePending.color,state.cableWidth||.04);
   }else{
    stage.clearPreviewCable();
   }
   return;
  }
  if(!lineDrag?.moving&&!axisDrag?.point)stage.clearPreviewCable();
  if(state.mode!=="draw"||!cursor?.point)return;const tool=state.tool;
  if(tool==="feature"){for(const l of snapSets.lines){if(!l.key)continue;const near=nearestOnPath(cursor.raw||cursor.point,l.pts);if(near.distance<.75&&(!feature||near.distance<feature.distance))feature={...near,key:l.key}}return}
  if(tool==="free"){if(stroke)shapePreview={points:stroke.points};return}
  if(tool==="path"){const last=state.draft?.at(-1);if(last)shapePreview={points:[last,cursor.point],band:true};return}
  const a=anchor||dragDraw?.start;if(a?.point)shapePreview={points:shapePath(tool,a.point,cursor.point,a.normal||cursor.normal||[0,0,1],toolOptions(cursor.shift)),from:a};
 }
 function commitShape(a,b,shift){
  const tool=state.tool,points=shapePath(tool,a.point,b.point,a.normal||b.normal||[0,0,1],toolOptions(shift));anchor=null;shapePreview=null;
  if(points.length>1&&routeLength(points)>.05)events.shape({points,normals:tool==="line"?[a.normal||null,b.normal||null]:points.map(()=>a.normal||null)});
  invalidate();
 }
 function hover(e){
  if((state.mode==="select"||state.mode==="edit")&&!lineDrag&&!marquee&&!axisDrag&&!sideDrag)lineHover(e);
  if(!placing()){if(cursor){cursor=null;cablePreview=null;invalidate()}return}
  const t=aim(e);cursor={...t,shift:e.shiftKey};
  if(dragDraw&&down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)dragDraw.moved=true;
  if(stroke&&t.point&&stroke.points.length<1500&&vec(stroke.points.at(-1)).distanceTo(vec(t.point))>.03){stroke.points.push(t.point);stroke.normals.push(t.normal||null)}
  refreshPreview();invalidate();
 }
 function paintTools(){
  const path=(points,color,width=1.6,dash=[])=>{if(points.length<2)return;ink.strokeStyle=color;ink.lineWidth=width;ink.lineJoin="round";ink.setLineDash(dash);ink.beginPath();points.forEach((p,i)=>{const v=screen(vec(p));if(i)ink.lineTo(v.x,v.y);else ink.moveTo(v.x,v.y)});ink.stroke();ink.setLineDash([])};
  const disc=(p,color,r)=>{const v=screen(vec(p));ink.beginPath();ink.fillStyle=color;ink.arc(v.x,v.y,r,0,Math.PI*2);ink.fill()};
  const ring=(p,r,color,width=1.5)=>{const v=screen(vec(p));ink.beginPath();ink.strokeStyle=color;ink.lineWidth=width;ink.arc(v.x,v.y,r,0,Math.PI*2);ink.stroke()};
  const note=(x,y,text)=>{ink.font="600 12px Figtree, system-ui, sans-serif";const tw=ink.measureText(text).width+16,left=Math.max(6,Math.min(w-tw-6,x+16)),top=Math.max(6,Math.min(h-28,y+18));
   ink.fillStyle="#0a101df2";ink.beginPath();ink.roundRect(left,top,tw,22,6);ink.fill();ink.strokeStyle="#ffffff38";ink.lineWidth=1;ink.stroke();ink.fillStyle="#f5f0e6";ink.fillText(text,left+8,top+15)};
  const ghost=state.ghost||{},color=ghost.color||state.routeColor||"#ffe097",feet=m=>(m/.3048).toFixed(1)+" ft";
  const glow=v=>{ink.globalAlpha=.28;ink.beginPath();ink.arc(v.x,v.y,5,0,Math.PI*2);ink.fill();ink.globalAlpha=1;ink.beginPath();ink.arc(v.x,v.y,2,0,Math.PI*2);ink.fill()};
  const lamps=(points,count)=>{ink.fillStyle=color;for(const q of along(points,Math.min(240,Math.max(2,count||2))))glow(screen(vec(q)))};
  const lampsFor=points=>ghost.spacing?lightCount(routeLength(points),ghost.spacing):ghost.count;
  const snapLabels={level:"level",plumb:"plumb",vertex:"corner",edge:"edge",corner:"house corner",inside:"inside corner",eave:"under eave",base:"wall base",bundle:"along wire",plug:"connect"};
  const paintSnap=(t,s)=>{
   if(t.alignFrom)path([t.alignFrom,t.point],"#ffc46b99",1.2,[3,3]);
   if(t.kind==="plug"){ink.strokeStyle="#74e3ab";ink.lineWidth=2.4;ink.beginPath();ink.arc(s.x,s.y,11,0,Math.PI*2);ink.stroke()}
   else if(t.kind==="vertex"||t.kind==="edge"){ink.strokeStyle="#ffc46b";ink.lineWidth=2;ink.strokeRect(s.x-6,s.y-6,12,12)}
   else if(t.kind==="corner"||t.kind==="inside"){ink.strokeStyle="#ffc46b";ink.lineWidth=2;ink.beginPath();ink.moveTo(s.x-7,s.y-7);ink.lineTo(s.x+7,s.y-7);ink.lineTo(s.x+7,s.y+7);ink.stroke()}
   else if(t.kind==="base"){ink.strokeStyle="#ffc46b";ink.lineWidth=2;ink.beginPath();ink.moveTo(s.x-9,s.y+5);ink.lineTo(s.x+9,s.y+5);ink.moveTo(s.x-9,s.y+5);ink.lineTo(s.x-9,s.y-7);ink.stroke()}
   else if(t.kind==="eave"){ink.strokeStyle="#ffc46b";ink.lineWidth=2;ink.beginPath();ink.moveTo(s.x-9,s.y-5);ink.lineTo(s.x+9,s.y-5);ink.moveTo(s.x-9,s.y-5);ink.lineTo(s.x-9,s.y+7);ink.stroke()}
   else if(t.kind==="bundle"){ink.strokeStyle="#79edbf";ink.lineWidth=2;ink.beginPath();ink.moveTo(s.x-8,s.y-3);ink.lineTo(s.x+8,s.y-3);ink.moveTo(s.x-8,s.y+3);ink.lineTo(s.x+8,s.y+3);ink.stroke()}
  };
  shownHandles=[];
  const activeLines=activeEditLines();
  const singleLine=activeLines.length===1;
  if(activeLines.length&&state.design){
   const taken=[];
   for(const l of activeLines){
    if(lineDrag&&lineDrag.line.id!==l.id)continue;
    // Points first so a bend is never hidden behind an in-between dot.
    // On a single active cable/strand, the smooth sliding "+" bead replaces static midpoint dots so hover never flickers.
    for(const hd of [...l.handles].sort((a,b)=>(a.kind==="point"?0:1)-(b.kind==="point"?0:1))){
     if(singleLine&&hd.kind==="insert")continue;
     const s=screen(vec(hd.point));if(s.z<-1||s.z>1||s.x<-12||s.y<-12||s.x>w+12||s.y>h+12)continue;
     if(hd.kind==="insert"&&taken.some(o=>Math.hypot(o.x-s.x,o.y-s.y)<18))continue;
     taken.push(s);shownHandles.push({line:l,handle:hd,x:s.x,y:s.y});
    }
   }
   for(const {line:l,handle:hd,x,y} of shownHandles){
    if(lineDrag?.moving&&lineDrag.handle===hd)continue;
    const hot=hoverHandle===l.id+":"+hd.kind+":"+hd.index;
    const isSel=hd.kind==="point"&&selectedPoint?.id===l.id&&selectedPoint?.index===hd.index;
    ink.setLineDash([]);
    if(hd.fixed){ink.fillStyle="#ffffff88";ink.fillRect(x-3,y-3,6,6);ink.strokeStyle="#0a101d";ink.lineWidth=1.2;ink.strokeRect(x-3,y-3,6,6);continue}
    if(hd.kind==="point"){
     if(isSel){ink.beginPath();ink.arc(x,y,11,0,Math.PI*2);ink.strokeStyle="#ffe097";ink.lineWidth=2;ink.stroke()}
     else if(hot){ink.beginPath();ink.arc(x,y,10,0,Math.PI*2);ink.strokeStyle="#ffffffcc";ink.lineWidth=1.5;ink.stroke()}
     ink.beginPath();ink.arc(x,y,hot||isSel?6.5:5.2,0,Math.PI*2);ink.fillStyle=isSel?"#ffe097":l.color;ink.fill();ink.strokeStyle="#0a101d";ink.lineWidth=2;ink.stroke();
    }else if(!lineDrag&&!axisDrag){
     ink.beginPath();ink.arc(x,y,hot?5.5:3.5,0,Math.PI*2);ink.fillStyle=hot?l.color:"#0a101dcc";ink.fill();ink.strokeStyle=l.color;ink.lineWidth=1.5;ink.stroke();
    }
   }
   if(hoverSlide&&!lineDrag&&!axisDrag&&!hoverHandle){
    const {x,y,line:l}=hoverSlide;
    ink.beginPath();ink.arc(x,y,8,0,Math.PI*2);ink.fillStyle="#0a101de8";ink.fill();ink.strokeStyle=l.color;ink.lineWidth=2;ink.stroke();
    ink.strokeStyle="#ffffff";ink.lineWidth=1.8;ink.beginPath();ink.moveTo(x-3.5,y);ink.lineTo(x+3.5,y);ink.moveTo(x,y-3.5);ink.lineTo(x,y+3.5);ink.stroke();
   }
  }
  shownSides=[];
  const rectInfo=activeRect();
  if(rectInfo&&!lineDrag&&!marquee&&!axisDrag&&!ctrlHeld){
   const {f:rf,rect}=rectInfo;
   for(const side of rect.sides){
    const sa=screen(vec(side.a)), sb=screen(vec(side.b)), sm=screen(vec(side.mid));
    if(sm.z<-1||sm.z>1||sm.x<-20||sm.y<-20||sm.x>w+20||sm.y>h+20)continue;
    const dx=sb.x-sa.x, dy=sb.y-sa.y, sl=Math.hypot(dx,dy);
    if(sl<22)continue;
    const ux=dx/sl, uy=dy/sl;
    const activeSide=sideDrag?sideDrag.sideIndex===side.index:hoverSide===side.index;
    if(activeSide){
     path([side.a,side.b],"#000000aa",5.5);
     path([side.a,side.b],"#ffe097",2.8);
    }
    const half=Math.min(13,sl*.26);
    ink.save();
    ink.translate(sm.x,sm.y);
    ink.rotate(Math.atan2(uy,ux));
    ink.beginPath();
    ink.roundRect(-half,-4.2,half*2,8.4,4.2);
    ink.fillStyle=activeSide?"#ffe097":"#0c1426ee";
    ink.fill();
    ink.strokeStyle=activeSide?"#0a101d":"#ffe097";
    ink.lineWidth=1.8;
    ink.stroke();
    ink.restore();
    shownSides.push({f:rf,rect,side,x:sm.x,y:sm.y,half});
   }
  }
  if(sideDrag?.preview){
   const pv=sideDrag.preview, s=screen(vec(sideDrag.curMid||sideDrag.rect.sides[sideDrag.sideIndex].mid));
   const dim=pv.height==null?feet(pv.width):`${feet(pv.width)} × ${feet(pv.height)}`;
   note(s.x,s.y,pv.snappedTo?`${dim} · snapped to ${pv.snappedTo}`:dim);
  }
  if(lineDrag?.moving){
   const pv=lineDrag.preview;
   if(pv){
    const isCable=lineDrag.line.group==="cables";
    const fit=pv.path,blocked=isCable&&fit.obstructed,s=screen(vec(pv.t.point));
    if(!gl||!isCable){path(fit,"#000000aa",4.5);path(fit,blocked?"#ffffff99":"#79edbf",2,[5,4])}
    if(isCable)for(const span of fit.blockedSegments||[])path(span,"#ff626e",3.5,[6,4]);
    paintSnap(pv.t,s);
    disc(pv.t.point,blocked?"#ff626e":"#79edbf",5);
    const length=measuredLength(fit)??routeLength(fit),hint=snapLabels[pv.t.kind];
    note(s.x,s.y,blocked?["Clips model",hint].filter(Boolean).join(" · "):[length?feet(length):null,hint].filter(Boolean).join(" · ")||"Move");
   }
  }
  if(axisDrag){
   if(axisDrag.point&&axisDrag.preview){
    const isCable=axisDrag.point.line.group==="cables";
    const fit=axisDrag.preview.path,blocked=isCable&&fit.obstructed;
    if(!gl||!isCable){path(fit,"#000000aa",4.5);path(fit,blocked?"#ffffff99":"#79edbf",2,[5,4])}
    if(isCable)for(const span of fit.blockedSegments||[])path(span,"#ff626e",3.5,[6,4]);
   }
   const s=screen(pivot.position),d=pivot.position.clone().sub(axisDrag.start),sign=v=>(v<0?"−":"+")+Math.abs(v/.3048).toFixed(1)+" ft";
   const parts=[["X",d.x],["Height",d.y],["Z",d.z]].filter(([,v])=>Math.abs(v)>.003).map(([k,v])=>k+" "+sign(v));
   note(s.x,s.y,parts.join(" · ")||"Drag along an arrow");
  }
  if(marquee?.moving){
   const x=Math.min(marquee.x0,marquee.x1),y=Math.min(marquee.y0,marquee.y1),bw=Math.abs(marquee.x1-marquee.x0),bh=Math.abs(marquee.y1-marquee.y0);
   ink.fillStyle="#ffe0971c";ink.fillRect(x,y,bw,bh);ink.strokeStyle="#ffe097";ink.lineWidth=1.2;ink.setLineDash([5,4]);ink.strokeRect(x+.5,y+.5,bw,bh);ink.setLineDash([]);
  }
  if(!cursor?.point&&state.mode==="cable"&&cablePreview&&!gl)path(cablePreview.path,state.routeColor,2.2,[5,4]);
  if(!placing()||!cursor?.point)return;
  const p=cursor.point,s=screen(vec(p));
  if(state.mode==="box"&&ghost.model){
   const device={...ghost,point:p,normal:cursor.normal},spec=cabinets[device.model];
   if(spec){
    const bottom=cabinetBottom(spec,wallMount(device)),left=-spec.width/2,right=-left,top=bottom+spec.height;
    const face=z=>[[left,bottom],[right,bottom],[right,top],[left,top]].map(([x,y])=>devicePoint(device,x,y,z));
    const front=face(spec.depth),back=face(0);
    for(const points of [back,front])path([...points,points[0]],"#95f1d1",2);
    front.forEach((q,i)=>path([back[i],q],"#95f1d1"));
   }
   ring(p,7,"#95f1d1");disc(p,"#fff",2);return;
  }
  if(state.mode==="cable"){
   if(cablePreview){
    const fit=cablePreview.path,blocked=fit.obstructed;
    if(!gl){path(fit,"#000000aa",4.5);path(fit,blocked?"#ffffff99":color,2.2,[5,4])}
    for(const span of fit.blockedSegments||[])path(span,"#ff626e",3.5,[6,4]);
    for(const q of state.draft||[])disc(q,"#ffe097",4);
    paintSnap(cursor,s);
    const length=measuredLength(fit),hint=cursor.plugName?"Connect to "+cursor.plugName:snapLabels[cursor.kind];
    note(s.x,s.y,blocked?["Clips model",hint].filter(Boolean).join(" · "):[length===null?null:feet(length),hint].filter(Boolean).join(" · ")||"Click to add bend");
   }else{
    paintSnap(cursor,s);
    const hint=cursor.plugName?"Start at "+cursor.plugName:snapLabels[cursor.kind];if(hint)note(s.x,s.y,hint);
   }
   ring(p,7,"#ffffffcc");disc(p,cursor.plugId?"#74e3ab":color,3);
   return;
  }
  if(state.mode==="draw"){
   if(state.tool==="feature"){
    if(feature){const pts=mounts[feature.key];path(pts,"#000000aa",6);path(pts,color,2.5);lamps(pts,lampsFor(pts));note(s.x,s.y,(mountNames[feature.key]||"House feature")+" · "+feet(routeLength(pts)))}
    else note(s.x,s.y,"Move over a roofline, window or rail");
   }else{
    const shape=shapePreview?.points||[],from=shapePreview?.from,trail=state.tool==="path"&&state.draft?.length?[...(previewPath.length?previewPath:state.draft),p]:shape;
    if(shape.length>1){path(shape,"#000000aa",4.5);path(shape,color,2,shapePreview.band?[6,4]:[])}
    if(trail.length>1)lamps(trail,lampsFor(trail));
    if(from?.point)disc(from.point,"#ffffff",4);
    if(cursor.kind==="vertex"||cursor.kind==="edge"){ink.strokeStyle="#ffc46b";ink.lineWidth=2;ink.strokeRect(s.x-6,s.y-6,12,12)}
    if(cursor.kind==="close")ring(p,9,"#74e3ab",2.5);
    let text="";
    if(state.tool==="path"&&state.draft?.length){const last=state.draft.at(-1);text=feet(vec(last).distanceTo(vec(p)))+(state.draft.length>1?" · "+feet(routeLength(trail))+" total":"")}
    else if(shape.length>1)text=describe(state.tool,shape,from?.point,p,from?.normal||cursor.normal||[0,0,1],camRight());
    if(text){const n=lampsFor(trail);if(n)text+=" · "+n+" lights";const hint={level:"level",plumb:"plumb",vertex:"corner",edge:"edge",close:"close loop"}[cursor.kind];if(hint)text+=" · "+hint;note(s.x,s.y,text)}
   }
  }else if(state.mode==="prop"&&ghost.shape&&ghost.shape!=="flood"){
   const yaw=ghost.autoYaw?wallYaw(cursor.normal)??(ghost.yaw||0):ghost.yaw||0,row={...ghost,points:[p],normal:cursor.normal,yaw,count:Math.min(ghost.count||1,160)};
   ink.fillStyle=color;for(const q of samples(row,wirePoints(row)))glow(screen(q));
   note(s.x,s.y,feet(ghost.size)+" tall");
  }
  ring(p,7,"#ffffffcc");disc(p,color,2.5);
 }
 function pointerDown(e){down=[e.clientX,e.clientY];
  if(state.mode==="draw"&&dragTools.includes(state.tool)&&e.button===0&&!anchor){const start=aim(e);
   if(start.point){dragDraw={start,moved:false};controls.enabled=false;surface.setPointerCapture(e.pointerId);if(state.tool==="free")stroke={points:[start.point],normals:[start.normal||null]}}}
 }
 function pointerUp(e){const before=down;down=null;if(!before)return;const hit=resolveHit(e),moved=Math.hypot(e.clientX-before[0],e.clientY-before[1]);
  if(dragDraw){const start=dragDraw.start;dragDraw=null;controls.enabled=true;
   if(state.tool==="free"){const s=stroke,end=aim(e);stroke=null;shapePreview=null;invalidate();if(s&&end.point){s.points.push(end.point);s.normals.push(end.normal||null)}if(s&&s.points.length>=2&&routeLength(s.points)>.1){const keep=simplify(s.points);events.shape({points:keep.map(i=>s.points[i]),normals:keep.map(i=>s.normals[i])})}return}
   if(moved>6){const end=aim(e);if(end.point)commitShape(start,end,e.shiftKey);else{shapePreview=null;invalidate()}return}}
  if(moved>6||e.button!==0)return;
  if(state.mode==="draw"){const t=aim(e),tool=state.tool;
   if(tool==="feature"){cursor=t;refreshPreview();if(feature)events.shape({mount:feature.key,points:mounts[feature.key]});return}
   if(!t.point||tool==="free")return;
   if(tool==="path"){if(e.detail>=2)return;events.place(t.point,t.normal,{close:t.kind==="close"});return}
   if(anchor)commitShape(anchor,t,e.shiftKey);else{anchor=t;refreshPreview();invalidate()}return}
  if(state.mode==="cable"){if(e.detail>=2)return;const t=aim(e);if(t.point)events.place(t.point,t.normal,{shift:e.shiftKey,plugId:t.plugId});return}
  if(state.mode==="plant"){const point=lawnAt(e);if(point)events.place(point,[0,1,0],{shift:e.shiftKey});return}
  if(["prop","box","relocate","aim"].includes(state.mode)){if(hit.point)events.place(hit.point,hit.normal,{shift:e.shiftKey});return}
  if(state.mode==="edit"){if(selectedPoint)setSelectedPoint(null);return}
  const id=pickedId(hit);if(id)events.pick(id);else if(selectedPoint)setSelectedPoint(null);
 }
 function pickedId(hit){
  const selected=sceneProp(state.design,state.sel);
  if(selected){const base=screen(vec(selected.point));if(Math.hypot(hit.x-base.x,hit.y-base.y)<11)return selected.row.id}
  const label=labels.find(l=>Math.abs(l.x-hit.x)<l.w/2&&hit.y>=l.y&&hit.y<=l.y+21);
  if(label)return label.id;
  const point=projection.filter(p=>Math.hypot(p.x-hit.x,p.y-hit.y)<10&&p.z>=-1&&p.z<=1).sort((a,b)=>a.z-b.z)[0];
  const board=ray.intersectObjects(runs.filter(r=>r.sign).map(r=>r.board),false)[0];
  const object=stage.pick(ray);
  if(board&&board.distance<=hit.distance+.08&&(!object||board.distance<=object.distance))return board.object.userData.fixtureId;
  if(point&&object&&state.design?.plants?.some(p=>p.id===object.id))return point.id;
  if(object&&object.distance<=hit.distance+.08)return object.id;
  // Generous screen-space picking for thin visible cables (checking depth unless obstructed so red spans remain clickable).
  if(state.design){
   let wireHit=null;
   for(const l of editableLines()){
    if(l.group!=="cables")continue;
    const loc=locateOnRoute(l.pts,l.path,hit.x,hit.y,p=>screen(vec(p)),11);
    if(!loc)continue;
    const dist=vec(loc.point).distanceTo(cam.position);
    if(!l.path.obstructed&&dist>hit.distance+.24)continue;
    if(!wireHit||loc.d<wireHit.d-1||(Math.abs(loc.d-wireHit.d)<=1&&dist<wireHit.dist))wireHit={id:l.id,d:loc.d,dist};
   }
   if(wireHit)return wireHit.id;
  }
  return point?.id;
 }
 // ---- Move arrows: drag one axis (or plane) to move a selected waypoint, prop, or selection exactly.
 const gizmo=gl?new TransformControls(cam,surface):null,pivot=new T.Object3D();scene.add(pivot);
 let axisDrag=null,gizmoArmed=false,axisFrame=0,selectedPoint=null;
 if(gizmo){
  gizmo.setMode("translate");gizmo.setSpace("world");gizmo.setSize(.68);scene.add(gizmo.getHelper());
  gizmo.addEventListener("change",invalidate);
  gizmo.addEventListener("dragging-changed",e=>{controls.enabled=!e.value;if(e.value)startAxis();else endAxis(true)});
  gizmo.addEventListener("objectChange",()=>{if(axisDrag&&!axisFrame)axisFrame=requestAnimationFrame(()=>{axisFrame=0;previewAxis()})});
 }
 function setSelectedPoint(next){
  const same=selectedPoint?.id===next?.id&&selectedPoint?.group===next?.group&&selectedPoint?.index===next?.index;
  if(same)return;
  selectedPoint=next;events.selectPoint?.(next);
  if(!axisDrag)syncGizmo();invalidate();
 }
 function resolvedSelectedPoint(){
  if(!selectedPoint||!state.design||(state.mode!=="select"&&state.mode!=="edit"))return null;
  const line=activeEditLines().find(l=>l.id===selectedPoint.id&&l.group===selectedPoint.group);
  if(!line)return null;
  const hd=line.handles.find(h=>h.kind==="point"&&h.index===selectedPoint.index&&!h.fixed);
  if(!hd)return null;
  const target=lineTarget(line);
  return target?{line,target,index:hd.index,point:hd.point}:null;
 }
 function axisItems(){
  if(!gizmo||state.mode!=="select"||state.gizmo===false||!state.savedDesign||state.active===false)return null;
  const ids=state.multi?.length>1?state.multi:state.sel?[state.sel]:[];
  if(!ids.length)return null;
  const items=ids.map(id=>findRow(state.savedDesign,id)).filter(o=>o&&!o.row.locked&&o.row.visible!==false&&!(o.group==="fixtures"&&o.row.plant)&&rowAnchor(o.group,o.row));
  return items.length?items:null;
 }
 function syncGizmo(){
  if(!gizmo||axisDrag)return;
  const sp=state.gizmo!==false&&state.active!==false?resolvedSelectedPoint():null;
  if(sp){
   pivot.position.fromArray(sp.point);
   gizmo.showY=true;
   const hidden=!!lineDrag||!!marquee||!!sideDrag;gizmo.enabled=!hidden;gizmo.getHelper().visible=!hidden;
   if(gizmo.object!==pivot)gizmo.attach(pivot);
   return;
  }
  const items=axisItems();
  if(!items){if(gizmo.object)gizmo.detach();return}
  const anchors=items.map(o=>{const shown=findRow(state.design,o.row.id)||o;return rowAnchor(shown.group,shown.row)||rowAnchor(o.group,o.row)});
  pivot.position.fromArray([0,1,2].map(k=>anchors.reduce((n,p)=>n+p[k],0)/anchors.length));
  // Plants stay on the ground, so they only slide.
  gizmo.showY=!items.every(o=>o.group==="plants");
  const hidden=ctrlHeld||!!lineDrag||!!marquee||!!sideDrag;gizmo.enabled=!hidden;gizmo.getHelper().visible=!hidden;
  if(gizmo.object!==pivot)gizmo.attach(pivot);
 }
 function overGizmo(e){
  if(!gizmo?.object||!gizmo.enabled)return false;
  const {x,y}=local(e);gizmo.pointerHover({x:x/w*2-1,y:-y/h*2+1,button:e.button});
  return gizmo.axis!==null&&gizmo.axis!=="XYZ";
 }
 function axisRows(){
  const delta=pivot.position.clone().sub(axisDrag.start).toArray();
  return axisDrag.items.map(o=>({group:o.group,row:translateRow(o.group,o.row,delta,o.group==="plants"?groundAt:null),from:o.row}));
 }
 function startAxis(){
  const sp=resolvedSelectedPoint();
  if(sp){tween=null;axisDrag={point:sp,start:pivot.position.clone(),axis:gizmo.axis,preview:null};return}
  const items=axisItems();if(!items)return;tween=null;axisDrag={items,start:pivot.position.clone(),axis:gizmo.axis};
 }
 function previewAxis(){
  if(!axisDrag)return;
  if(axisDrag.point){
   const {line,target,index}=axisDrag.point,pos=pivot.position.toArray();
   const lifted=axisDrag.axis?.includes("Y")&&(!fitted||!fitted.nearest(pivot.position,.12));
   const normal=lifted?null:fitted?.support(pos)||null;
   const row=editRoutePoint(target,"move",index,pos,normal,0);
   const path=row&&(line.group==="cables"?routes.cable(row,state.design):routes.fixture(row));
   axisDrag.preview=path?{point:pos,normal,path,row}:null;
   if(path&&line.group==="cables")stage.setPreviewCable(line.id,path,line.color,line.radius*2);
   invalidate();return;
  }
  axisDrag.rows=axisRows();const [first]=axisDrag.items;events.propPreview({prop:first,rows:axisDrag.rows});invalidate();
 }
 function endAxis(commit){
  cancelAnimationFrame(axisFrame);axisFrame=0;gizmoArmed=false;const d=axisDrag;
  stage.clearPreviewCable();
  if(d){
   const moved=pivot.position.distanceTo(d.start)>1e-4;
   const rows=commit&&moved&&!d.point?(d.rows||axisRows()):null;
   axisDrag=null;
   if(d.point){
    if(commit&&moved&&d.preview){
     events.editLine({id:d.point.line.id,group:d.point.line.group,action:"move",index:d.point.index,point:d.preview.point,normal:d.preview.normal});
    }
   }else{
    events.propPreview(null);
    if(rows)events.propDrop(d.items[0],rows);
   }
  }
  syncGizmo();invalidate();
 }
 // ---- Direct wire/strand handle editing, Ctrl quick-edit for all wires, and box selection.
 // Registered before prop gestures so a dot on a wire wins over the prop behind it.
 const viewportEl=host.parentElement;
 let ctrlHeld=false,ctrlTimer=0,lineDrag=null,marquee=null,sideDrag=null,hoverHandle=null,hoverSlide=null,hoverSide=null,shownHandles=[],shownSides=[],lineFrame=0,sideFrame=0,handleKey=null,handleLines=[];
 const consume=e=>{e.preventDefault();e.stopImmediatePropagation()};
 function activeRect(){
  if((state.mode!=="select"&&state.mode!=="edit")||state.multi?.length>1||!state.sel||!state.design)return null;
  const f=state.design.fixtures.find(x=>x.id===state.sel);
  if(!f||f.shape!=="run"||f.plant||f.locked||!f.visible)return null;
  const visible=f.points.map(p=>mountPoint(f,p));
  if(isIcicle(f))return (rect=>rect?{f,rect}:null)(icicleEnds(f,visible));
  const rect=fixtureRectangle(f,visible);
  return rect?{f,rect}:null;
 }
 function sideAt(e){
  const {x,y}=local(e);let best=null;
  for(const s of shownSides){
   const d=Math.hypot(s.x-x,s.y-y);
   if(d<Math.max(15,s.half+5)&&(!best||d<best.d))best={...s,d};
  }
  return best;
 }
 function updateSide(e){
  if(!sideDrag)return;
  const {x,y}=local(e);
  cam.updateMatrixWorld();
  ray.setFromCamera({x:2*x/w-1,y:1-2*y/h},cam);
  const dragged=sideDrag.rect.sides[sideDrag.sideIndex];
  const plane=new T.Plane().setFromNormalAndCoplanarPoint(vec(dragged.normal||sideDrag.rect.normal),vec(dragged.normal?dragged.mid:sideDrag.rect.center));
  const hitPt=new T.Vector3();
  if(!ray.ray.intersectPlane(plane,hitPt))return;
  const resize=sideDrag.rect.resize||((i,t,o)=>resizeRectangleSide(sideDrag.rect,i,t,o));
  const res=resize(sideDrag.sideIndex,hitPt.toArray(),{snapEdges:sideDrag.snapEdges,snapTol:e.altKey?0:0.14});
  if(!res)return;
  const s=sideDrag.rect.sides[sideDrag.sideIndex];
  sideDrag.preview=res;
  sideDrag.curMid=[(res.points[s.i0][0]+res.points[s.i1][0])/2,(res.points[s.i0][1]+res.points[s.i1][1])/2,(res.points[s.i0][2]+res.points[s.i1][2])/2];
  const nextRow={...sideDrag.savedRow,points:res.points,normals:res.normals,mount:""};
  events.propPreview({prop:{group:"fixtures",row:sideDrag.savedRow},rows:[{group:"fixtures",row:nextRow,from:sideDrag.savedRow}]});
  invalidate();
 }
 function endSide(commit){
  const d=sideDrag;sideDrag=null;cancelAnimationFrame(sideFrame);sideFrame=0;controls.enabled=true;
  if(d&&surface.hasPointerCapture?.(d.pointer))surface.releasePointerCapture(d.pointer);
  surface.style.cursor="";
  events.propPreview(null);
  if(commit&&d?.preview)events.editRect?.({id:d.savedRow.id,points:d.preview.points,normals:d.preview.normals});
  syncGizmo();invalidate();
 }
 function setCtrl(on){
  clearTimeout(ctrlTimer);if(on===ctrlHeld)return;ctrlHeld=on;
  if(on)viewportEl.dataset.ctrl="on";else{delete viewportEl.dataset.ctrl;hoverHandle=null;if(!lineDrag)surface.style.cursor="";if(selectedPoint&&!resolvedSelectedPoint())setSelectedPoint(null)}
  if(!axisDrag)syncGizmo();invalidate();
 }
 function groundAt(p){
  if(pickMeshes.length){
   const downRay=new T.Raycaster(vec([p[0],Math.max(p[1]+2.5,6),p[2]]),new T.Vector3(0,-1,0),0,32);
   const hits=downRay.intersectObjects(pickMeshes,false);
   const lawn=hits.find(isLawn);
   if(lawn)return lawn.point.toArray();
  }
  if(!fitted)return null;
  const hit=fitted.cast(vec([p[0],p[1]+1.2,p[2]]),new T.Vector3(0,-1,0),12);
  return hit?hit.point.toArray():null;
 }
 const cableShown=c=>cableVisible(c,state);
 // All visible wires plus selected strands, with fitted routes and grab handles.
 function editableLines(){
  const k=handleKey;if(k&&k.design===state.design&&k.sel===state.sel&&k.wiring===state.wiring&&k.filter===state.wiringFilter&&k.mode===state.mode&&k.multi===state.multi&&k.wires===wires)return handleLines;
  const lines=[];
  if(state.design){
   for(const c of wires){if(!cableShown(c))continue;const edit=routes.editableCable(c,state.design),pts=cablePoints(edit,state.design);if(pts.length<2)continue;
    const fixed=[];if(edit.from)fixed.push(0);if(edit.to)fixed.push(pts.length-1);
    const path=cordPath(c,state.design);
    lines.push({id:c.id,group:"cables",color:c.color,radius:(c.width||.04)/2,pts,path,handles:lineHandles(pts,path,{fixed})})}
   const picked=new Set([state.sel,...(state.multi||[])]);
   for(const f of state.design.fixtures){if(!picked.has(f.id)||f.shape!=="run"||f.fmFrequency||f.plant||f.locked||!f.visible||f.points.length<2)continue;
    const pts=f.points.map(p=>mountPoint(f,p)),path=fixturePath(f);
    lines.push({id:f.id,group:"fixtures",color:f.color,radius:.015,pts,path,handles:lineHandles(pts,path)})}
  }
  handleKey={design:state.design,sel:state.sel,wiring:state.wiring,filter:state.wiringFilter,mode:state.mode,multi:state.multi,wires};handleLines=lines;return lines;
 }
 // Lines whose handles are currently interactive on screen:
 // - The strand being reshaped in edit mode ("Move points")
 // - The selected cable in select mode (no Ctrl required), or all visible cables when holding Ctrl
 function activeEditLines(){
  if(state.mode==="edit")return editableLines().filter(l=>l.group==="fixtures"&&l.id===state.sel);
  if(state.mode!=="select")return [];
  if(state.multi?.length>1)return [];
  const cables=editableLines().filter(l=>l.group==="cables");
  if(ctrlHeld||lineDrag)return cables;
  return cables.filter(l=>l.id===state.sel);
 }
 function local(e){const rect=surface.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top}}
 function handleAt(e){
  const {x,y}=local(e);let best=null;
  for(const s of shownHandles){if(s.handle.fixed)continue;const point=s.handle.kind==="point",d=Math.hypot(s.x-x,s.y-y)+(point?0:3);if(d<(point?14:11)&&(!best||d<best.d))best={...s,d}}
  return best;
 }
 function slideAt(e){
  const active=activeEditLines();
  if(active.length!==1||active[0].pts.length>=160)return null;
  const l=active[0],{x,y}=local(e);
  // Don't compete with an existing waypoint dot.
  for(const s of shownHandles)if(s.line.id===l.id&&s.handle.kind==="point"&&Math.hypot(s.x-x,s.y-y)<14)return null;
  const loc=locateOnRoute(l.pts,l.path,x,y,p=>screen(vec(p)),15);
  return loc?{line:l,index:loc.index,point:loc.point,x:loc.x,y:loc.y}:null;
 }
 function lineTarget(line){
  if(line.group==="cables"){const c=wires.find(c=>c.id===line.id);return c&&routes.editableCable(c,state.design)}
  return state.design.fixtures.find(f=>f.id===line.id);
 }
 // Snap a dragged or drawn point: house corners/edges/eaves/wall-base, parallel
 // bundling beside other cables, mounts, and level/plumb alignment with neighbours.
 function snapLine(raw,e,line,neighbours){
  const free={...raw,kind:null};
  if(e.altKey||(!e.shiftKey&&state.toolOpts?.snap===false))return free;
  const previous=lineDrag?.preview?.t||cursor,project=p=>screen(vec(p)),candidates=[];
  const radius=line.radius||.02;
  if(!e.shiftKey){
   const at=vec(raw.point);
   for(const v of snapSets.vertices){
    if(v.id===line.id||vec(v.p).distanceTo(at)>.30)continue;
    candidates.push({key:v.key,point:v.p,normal:v.normal||raw.normal,kind:"vertex",bias:-1});
   }
   for(const guide of snapSets.lines){
    if(guide.id===line.id)continue;
    const near=nearestOnPath(raw.point,guide.pts);
    if(near.distance<.10)candidates.push({key:guide.snapKey,point:near.point,normal:guide.normal||raw.normal,kind:"edge"});
   }
   if(line.group==="cables")for(const other of editableLines()){
    if(other.id===line.id||other.group!=="cables")continue;
    const key="bundle:"+other.id;
    const bundle=parallelBundlePoint(raw.point,raw.normal,other.path,radius,other.radius||.02,.18,previous?.key===key?previous.sideSign:null,project);
    if(bundle)candidates.push({...bundle,key,kind:"bundle"});
   }
   const edge=fitted&&raw.normal&&fitted.snapEdge(raw.point,raw.normal,{reach:.18,radius});
   if(edge)candidates.push({key:"surface:"+edge.kind,point:edge.point,normal:edge.normal,kind:edge.kind});
   const picked=pickLineSnap(candidates,raw,project,previous?.key);
   if(picked)return {...raw,...picked};
  }
  const alignments=neighbours.map((n,i)=>{
   const a=aligned(n,free,e.shiftKey,true);
   return {...a,key:"align:"+i+":"+a.kind};
  }).filter(a=>a.kind);
  return pickLineSnap(alignments,raw,project,previous?.key,e.shiftKey?Infinity:10)||free;
 }
 function updateLine(e){
  if(!lineDrag)return;
  const {line,handle}=lineDrag;
  const cable=line.group==="cables";
  const pointer=cable?{clientX:e.clientX+lineDrag.gripX,clientY:e.clientY+lineDrag.gripY}:e;
  let raw=resolveHit(pointer,{ignorePlants:cable});
  if(cable){
   const direction=cam.getWorldDirection(new T.Vector3());
   const depth=vec(lineDrag.lastPoint).sub(cam.position).dot(direction);
   const worldPerPixel=2*depth*Math.tan(T.MathUtils.degToRad(cam.fov/2))/h;
   raw={...raw,...resolveCableDrag(ray.ray,raw,lineDrag.lastPoint,lineDrag.lastNormal,direction,worldPerPixel)};
  }else if(!raw.point){
   const fb=fallbackPlaneHit(lineDrag.lastPoint||handle.point,lineDrag.lastNormal);
   if(fb)raw={...raw,point:fb.point,normal:fb.normal};
  }
  const target=raw.point&&lineTarget(line);
  if(!target){lineDrag.preview=null;stage.clearPreviewCable();invalidate();return}
  lineDrag.lastPoint=raw.point;lineDrag.lastNormal=raw.normal;
  const neighbours=[line.pts[handle.index-1],line.pts[handle.kind==="insert"?handle.index:handle.index+1]].filter(Boolean);
  const t=snapLine(raw,e,line,neighbours),insert=handle.kind==="insert";
  const row=editRoutePoint(target,insert?"insert":"move",handle.index,t.point,t.normal,0);
  const path=row&&(line.group==="cables"?routes.cable(row,state.design):routes.fixture(row));
  lineDrag.preview=path?{t,row,path}:null;
  if(path&&line.group==="cables")stage.setPreviewCable(line.id,path,line.color,line.radius*2);
  else stage.clearPreviewCable();
  viewportEl.dataset.propDrag=path&&(line.group!=="cables"||!path.obstructed)?"moving":"invalid";invalidate();
 }
 function endLine(){
  const d=lineDrag;lineDrag=null;cancelAnimationFrame(lineFrame);lineFrame=0;controls.enabled=true;delete viewportEl.dataset.propDrag;
  stage.clearPreviewCable();
  if(d&&surface.hasPointerCapture?.(d.pointer))surface.releasePointerCapture(d.pointer);surface.style.cursor="";
  syncGizmo();invalidate();
 }
 function endMarquee(){
  const m=marquee;marquee=null;controls.enabled=true;
  if(m&&surface.hasPointerCapture?.(m.pointer))surface.releasePointerCapture(m.pointer);invalidate();
 }
 function boxed(m){
  const x0=Math.min(m.x0,m.x1),x1=Math.max(m.x0,m.x1),y0=Math.min(m.y0,m.y1),y1=Math.max(m.y0,m.y1);
  const inside=p=>{const s=screen(p.isVector3?p:vec(p));return s.z>=-1&&s.z<=1&&s.x>=x0&&s.x<=x1&&s.y>=y0&&s.y<=y1};
  const d=state.design,ids=[];
  // Match strands when a meaningful slice of their bulbs is inside; match props if any bulb or anchor is inside.
  for(const r of runs){
   const n=r.pts.filter(inside).length;
   if(!n)continue;
   if(r.f.shape==="run"||r.f.plant){
    const need=Math.min(2,r.pts.length,Math.max(1,Math.ceil(r.pts.length*.2)));
    if(n>=need)ids.push(r.f.id);
   }else{
    ids.push(r.f.id);
   }
  }
  for(const f of d.fixtures)if(f.visible&&f.points.length&&f.shape!=="run"&&!f.plant&&inside(f.points[0]))ids.push(f.id);
  for(const p of d.plants||[])if(p.visible&&(inside(p.point)||inside([p.point[0],p.point[1]+p.height*.45,p.point[2]])||inside([p.point[0],p.point[1]+p.height*.8,p.point[2]])))ids.push(p.id);
  for(const x of d.devices)if(x.point&&x.visible!==false&&inside(x.point))ids.push(x.id);
  return [...new Set(ids)];
 }
 function editDown(e){
  if((state.mode!=="select"&&state.mode!=="edit")||!e.isPrimary||e.button!==0||!model)return;
  const held=e.ctrlKey||e.metaKey;if(e.pointerType!=="touch")setCtrl(held);
  // Let axis arrows win unless the pointer is right on top of a waypoint dot center
  // (so clicking, double-clicking, or surface-dragging the dot itself is never hijacked).
  const directHit=!e.shiftKey?handleAt(e):null;
  const onDotCenter=directHit?.handle.kind==="point"&&directHit.d<9;
  if(!onDotCenter&&overGizmo(e)){gizmoArmed=true;controls.enabled=false;return}
  // Grab one of the 4 side bars on a rectangular light strand to resize that whole side cleanly.
  if(!e.shiftKey&&!held&&!e.altKey&&!onDotCenter){
   const sh=sideAt(e);
   if(sh){
    consume(e);tween=null;controls.enabled=false;surface.setPointerCapture(e.pointerId);
    surface.style.cursor=sh.side.vertical?"ns-resize":"ew-resize";
    const savedRow=state.savedDesign?.fixtures?.find(x=>x.id===sh.f.id)||sh.f;
    const skipIds=savedRow.visualGroup?(state.savedDesign?.fixtures||[]).filter(x=>x.visualGroup===savedRow.visualGroup).map(x=>x.id):[savedRow.id];
    sideDrag={f:sh.f,savedRow,rect:sh.rect,sideIndex:sh.side.index,pointer:e.pointerId,snapEdges:collectSnapEdges(state.savedDesign,skipIds),preview:null,curMid:sh.side.mid};
    syncGizmo();invalidate();return;
   }
  }
  // Grab a waypoint dot, midpoint dot, or sliding "+" bead directly (no Ctrl required on the selected cable or edited strand).
  if(!e.shiftKey){
   const slide=!directHit&&slideAt(e);
   const grab=directHit||(slide&&{line:slide.line,handle:{kind:"insert",index:slide.index,point:slide.point}});
   if(grab){
    consume(e);tween=null;controls.enabled=false;surface.setPointerCapture(e.pointerId);surface.style.cursor="grabbing";
    hoverSlide=null;
    const start=screen(vec(grab.handle.point)),mouse=local(e);
    const savedNormal=grab.handle.kind==="point"&&lineTarget(grab.line)?.normals?.[grab.handle.index];
    lineDrag={line:grab.line,handle:grab.handle,pointer:e.pointerId,x:e.clientX,y:e.clientY,moving:false,preview:null,
     lastPoint:grab.handle.point,lastNormal:savedNormal||fitted?.support(grab.handle.point)||null,gripX:start.x-mouse.x,gripY:start.y-mouse.y};
    syncGizmo();invalidate();return;
   }
  }
  if(state.mode==="select"&&!held&&!e.altKey&&(e.shiftKey||state.boxSelect)){
   consume(e);tween=null;controls.enabled=false;surface.setPointerCapture(e.pointerId);
   const {x,y}=local(e);marquee={pointer:e.pointerId,x0:x,y0:y,x1:x,y1:y,add:e.shiftKey,moving:false};
  }
 }
 function editMove(e){
  if(e.pointerType==="mouse"&&!lineDrag&&!sideDrag)setCtrl(e.ctrlKey||e.metaKey);
  if(sideDrag&&e.pointerId===sideDrag.pointer){
   consume(e);sideDrag.last=e;
   if(!sideFrame)sideFrame=requestAnimationFrame(()=>{sideFrame=0;if(sideDrag?.last)updateSide(sideDrag.last)});return;
  }
  if(lineDrag&&e.pointerId===lineDrag.pointer){
   consume(e);if(!lineDrag.moving&&Math.hypot(e.clientX-lineDrag.x,e.clientY-lineDrag.y)<3)return;
   lineDrag.moving=true;lineDrag.last=e;
   if(!lineFrame)lineFrame=requestAnimationFrame(()=>{lineFrame=0;if(lineDrag?.last)updateLine(lineDrag.last)});return;
  }
  if(marquee&&e.pointerId===marquee.pointer){
   consume(e);const {x,y}=local(e);marquee.x1=x;marquee.y1=y;if(Math.hypot(x-marquee.x0,y-marquee.y0)>5)marquee.moving=true;invalidate();
  }
 }
 function editUp(e){
  if(gizmoArmed){gizmoArmed=false;if(!gizmo.dragging)controls.enabled=true}
  if(sideDrag&&e.pointerId===sideDrag.pointer){
   consume(e);updateSide(e);endSide(true);return;
  }
  if(lineDrag&&e.pointerId===lineDrag.pointer){
   consume(e);const d=lineDrag;if(d.moving)updateLine(e);const p=d.preview;endLine();
   const keepFocus=d.line.id===state.sel;
   if(!d.moving){
    // Clicking a waypoint dot selects it for fine control (Move Arrows, arrow-key nudge, Del).
    if(d.handle.kind==="point"){
     if(keepFocus)setSelectedPoint({id:d.line.id,group:d.line.group,index:d.handle.index});
    }else{
     // Clicking a "+" bead inserts a bend right there and selects it.
     const normal=fitted?.support(d.handle.point)||null;
     events.editLine({id:d.line.id,group:d.line.group,action:"insert",index:d.handle.index,point:d.handle.point,normal});
     if(keepFocus)setSelectedPoint({id:d.line.id,group:d.line.group,index:d.handle.index});
    }
    return;
   }
   if(p){
    events.editLine({id:d.line.id,group:d.line.group,action:d.handle.kind==="insert"?"insert":"move",index:d.handle.index,point:p.t.point,normal:p.t.normal});
    if(keepFocus)setSelectedPoint({id:d.line.id,group:d.line.group,index:d.handle.index});
   }
   return;
  }
  if(marquee&&e.pointerId===marquee.pointer){
   consume(e);const m=marquee;endMarquee();
   if(m.moving){events.selectMany(boxed(m),m.add);return}
   const id=pickedId(resolveHit(e));if(id)events.pick(id,{toggle:m.add});else if(!m.add)events.pick("");
  }
 }
 function editCancel(e){if(sideDrag&&e.pointerId===sideDrag.pointer)endSide(false);if(lineDrag&&e.pointerId===lineDrag.pointer)endLine();if(marquee&&e.pointerId===marquee.pointer)endMarquee()}
 function editKey(e){
  if(e.key==="Shift")gizmo?.setTranslationSnap(e.type==="keydown"?.1524:null);
  if(e.type==="keyup"){if(e.key==="Control"||e.key==="Meta")setCtrl(false);return}
  if((lineDrag||marquee||sideDrag)&&e.key==="Escape"){const cable=lineDrag?.line.group==="cables";consume(e);endLine();if(cable){setSelectedPoint(null);events.pick("")}endMarquee();if(sideDrag)endSide(false);return}
  if(axisDrag&&e.key==="Escape"){
   const cable=axisDrag.point?.line.group==="cables";consume(e);endAxis(false);
   if(cable){setSelectedPoint(null);events.pick("")}
   return;
  }
  if(e.key==="Control"||e.key==="Meta"){if(!ctrlHeld&&!e.repeat){clearTimeout(ctrlTimer);ctrlTimer=setTimeout(()=>setCtrl(true),140)}return}
  // A shortcut such as Ctrl C should not flash the dots.
  if(e.ctrlKey||e.metaKey){clearTimeout(ctrlTimer);if(!lineDrag&&!sideDrag)setCtrl(false)}
 }
 // Any scene item that can be dragged as a whole (single-anchor props/plants/boxes + unmounted light strands).
 function movableItem(design,id){
  const prop=sceneProp(design,id);
  if(prop&&prop.row.visible!==false)return prop;
  const f=design?.fixtures?.find(x=>x.id===id);
  if(!f||f.shape!=="run"||f.plant||!f.visible||f.points.length<2)return null;
  const point=rowAnchor("fixtures",f);
  return point?{group:"fixtures",row:f,point,isRun:true}:null;
 }
 // Hover feedback for active cable/strand handles, rectangle side bars, sliding "+" insert bead, box-select crosshair, and Ctrl moves.
 function lineHover(e){
  const hit=handleAt(e),key=hit?hit.line.id+":"+hit.handle.kind+":"+hit.handle.index:null;
  const sh=!hit&&!ctrlHeld?sideAt(e):null;
  const sideIdx=sh?sh.side.index:null;
  const slide=!hit&&!sh?slideAt(e):null;
  const slideChanged=(hoverSlide?.line.id!==slide?.line.id)||(hoverSlide?.index!==slide?.index)||(slide&&hoverSlide&&Math.hypot(slide.x-hoverSlide.x,slide.y-hoverSlide.y)>1.5)||(!!slide!==!!hoverSlide);
  if(key!==hoverHandle||sideIdx!==hoverSide||slideChanged){hoverHandle=key;hoverSide=sideIdx;hoverSlide=slide;invalidate()}
  let cur=hit||slide?"grab":sh?(sh.side.vertical?"ns-resize":"ew-resize"):"";
  if(!cur&&state.mode==="select"&&state.boxSelect&&!ctrlHeld)cur="crosshair";
  if(!cur&&ctrlHeld&&model){const id=pickedId(resolveHit(e)),prop=movableItem(state.savedDesign,id);if(prop&&!prop.row.locked)cur="move"}
  surface.style.cursor=cur;
 }
 function nudgeWaypoint(key,big,vertical){
  const sp=resolvedSelectedPoint();if(!sp)return false;
  const step=big?.25:.04;
  let delta;
  if(vertical&&(key==="ArrowUp"||key==="ArrowDown")){
   delta=[0,(key==="ArrowUp"?1:-1)*step,0];
  }else{
   const axes=camAxes(),side=key==="ArrowLeft"||key==="ArrowRight",sign=key==="ArrowLeft"||key==="ArrowDown"?-1:1;
   const n=sp.target.normals?.[sp.index]||fitted?.support(sp.point)||[0,1,0],wall=Math.abs(n[1])<.55;
   let dir=side?axes.right:wall?[0,1,0]:axes.forward;
   if(side&&wall){const d=dir.reduce((t,v,i)=>t+v*n[i],0),flat=dir.map((v,i)=>v-n[i]*d),len=Math.hypot(...flat)||1;dir=flat.map(v=>v/len)}
   delta=dir.map(v=>v*step*sign);
  }
  const moved=sp.point.map((v,i)=>v+delta[i]);
  const wasAerial=!sp.target.normals?.[sp.index]&&(!fitted||!fitted.nearest(vec(sp.point),.12));
  let point=moved,normal=vertical||wasAerial?null:sp.target.normals?.[sp.index]||null;
  if(!vertical&&!wasAerial&&fitted){
   const near=fitted.nearest(vec(moved),.35);
   if(near){normal=near.normal.toArray();point=fitted.seat(vec(moved),near.normal,sp.line.radius||.02,.32,.22).toArray()}
  }
  events.editLine({id:sp.line.id,group:sp.line.group,action:"move",index:sp.index,point,normal});
  return true;
 }
 function removeSelectedWaypoint(){
  const sp=resolvedSelectedPoint();if(!sp)return false;
  events.editLine({id:sp.line.id,group:sp.line.group,action:"remove",index:sp.index});
  setSelectedPoint(null);return true;
 }
 const editAbort=new AbortController(),editOpts={signal:editAbort.signal,capture:true,passive:false};
 surface.addEventListener("pointerdown",editDown,editOpts);surface.addEventListener("pointermove",editMove,editOpts);
 surface.addEventListener("pointerup",editUp,editOpts);surface.addEventListener("pointercancel",editCancel,editOpts);
 window.addEventListener("keydown",editKey,editOpts);window.addEventListener("keyup",editKey,editOpts);
 window.addEventListener("blur",()=>{setCtrl(false);endLine();endMarquee();if(sideDrag)endSide(false)},editOpts);
 const gestures=bindPropGestures(surface,host.parentElement,{
  selected:()=>state.mode==="select"?sceneProp(state.savedDesign,state.sel):null,
  grab(ev){
   if(!model||state.mode!=="select"||gizmoArmed)return null;
   const hit=resolveHit(ev),id=pickedId(hit),prop=movableItem(state.savedDesign,id);
   if(!prop||prop.row.locked)return null;
   const shown=movableItem(state.design,id)||prop,base=screen(vec(shown.point));
   // Dragging one item of a multi-selection carries the rest along by the same offset.
   const others=state.multi?.length>1&&state.multi.includes(id)?state.multi.filter(x=>x!==id).map(x=>findRow(state.savedDesign,x)).filter(o=>o&&!o.row.locked&&o.row.visible!==false):[];
   tween=null;return {prop,offset:{x:base.x-hit.x,y:base.y-hit.y},others};
  },
  select:id=>{if(!state.multi?.includes(id))events.pick(id)},
  place({prop,offset,others},ev){
   if(state.mode!=="select"||movableItem(state.savedDesign,prop.row.id)?.row!==prop.row)return null;
   const hit=propertyHit(ev,offset);
   let row,delta;
   if(prop.isRun){
    let targetPt=null;
    if(hit){
     const normal=hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
     if(normal.dot(ray.ray.direction)>0)normal.negate();
     targetPt=hit.point.clone().addScaledVector(normal,.045).toArray();
    }
    if(!targetPt){
     const {x,y}=local(ev);
     cam.updateMatrixWorld();
     ray.setFromCamera({x:2*(x+offset.x)/w-1,y:1-2*(y+offset.y)/h},cam);
     targetPt=fallbackPlaneHit(prop.point,[0,1,0])?.point||null;
    }
    if(!targetPt)return null;
    delta=targetPt.map((v,i)=>v-prop.point[i]);
    row=translateRow("fixtures",prop.row,delta);
   }else{
    if(!hit)return null;
    if(prop.group==="plants"){if(!isLawn(hit))return null;row=moveProp(prop,hit.point.toArray())}
    else{
     const normal=hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
     if(normal.dot(ray.ray.direction)>0)normal.negate();
     row=moveProp(prop,hit.point.clone().addScaledVector(normal,.045).toArray(),normal.toArray());
    }
    const to=rowAnchor(prop.group,row);
    delta=to.map((v,i)=>v-prop.point[i]);
   }
   return [{group:prop.group,row,from:prop.row},...others.map(o=>({group:o.group,row:translateRow(o.group,o.row,delta,o.group==="plants"?groundAt:null),from:o.row}))];
  },
  preview:target=>events.propPreview(target),
  commit:(prop,rows)=>events.propDrop(prop,rows),
  // The wheel scales or turns the whole selection; any unlocked prop in it can stand in for the group.
  transformTarget(){
   if(state.mode!=="select")return null;
   const ids=state.multi?.length>1?[state.sel,...state.multi]:[state.sel],props=ids.map(id=>sceneProp(state.savedDesign,id)).filter(Boolean);
   return props.find(p=>!p.row.locked)||props[0]||null;
  },
  scale:(prop,factor)=>events.propTransform(prop,"scale",factor),
  rotate:(prop,degrees)=>events.propTransform(prop,"rotate",degrees)
 });
 function doubleClick(e){
  if((state.mode==="draw"&&state.tool==="path")||state.mode==="cable"){events.finish();return}
  if(state.mode==="select"||state.mode==="edit"){
   const hit=handleAt(e);
   if(hit?.handle.kind==="point"){
    events.editLine({id:hit.line.id,group:hit.line.group,action:"remove",index:hit.handle.index});
    if(selectedPoint?.id===hit.line.id&&selectedPoint?.index===hit.handle.index)setSelectedPoint(null);
   }
  }
 }
 const plantImages=new Map();
 const pointerMove=e=>{lastMove=e;if(!moveRaf)moveRaf=requestAnimationFrame(()=>{moveRaf=0;if(disposed||!lastMove)return;
  if(state.mode==="plant"){if(state.ghost&&!down&&lastMove.pointerType!=="touch")previewPlant(state.ghost,lastMove)}else hover(lastMove)})};
 const pointerLeave=()=>{lastMove=null;hoverHandle=null;hoverSlide=null;hoverSide=null;if(state.mode==="plant")clearPlantPreview();if(cursor&&!dragDraw){cursor=null;shapePreview=null;cablePreview=null;feature=null;if(state.mode==="cable")refreshPreview()}invalidate()};
 const cancel=()=>{down=null;dragDraw=null;stroke=null;controls.enabled=true;invalidate()};
 surface.addEventListener("pointerdown",pointerDown,true);surface.addEventListener("pointerup",pointerUp);surface.addEventListener("pointermove",pointerMove);surface.addEventListener("pointerleave",pointerLeave);surface.addEventListener("dblclick",doubleClick);surface.addEventListener("pointercancel",cancel);
 const visibility=()=>{if(document.hidden||!document.hasFocus())flow.clear();else invalidate()};window.addEventListener("blur",visibility);reducedMotion.addEventListener("change",visibility);document.addEventListener("visibilitychange",visibility);window.addEventListener("focus",visibility);
 // Where the pointer rests on the property, for pasting at the cursor.
 function pointerPoint(opts){if(!lastMove||!model||state.mode!=="select")return null;const hit=resolveHit(lastMove,opts);return hit.point?{point:hit.point,normal:hit.normal}:null}
 function camAxes(){const right=new T.Vector3().setFromMatrixColumn(cam.matrixWorld,0).setY(0).normalize(),forward=new T.Vector3().setFromMatrixColumn(cam.matrixWorld,2).negate().setY(0).normalize();return {right:right.toArray(),forward:forward.toArray()}}
 return {projectCorners:f=>f.points.slice(0,4).map(p=>{const {x,y}=screen(vec(mountPoint(f,p)));return [x,y]}),invalidate,previewPlant,clearPlantPreview,lawnAt,pointerPoint,camAxes,groundAt,nudgeWaypoint,removeSelectedWaypoint,selectedWaypoint:()=>resolvedSelectedPoint()?selectedPoint:null,clearWaypoint:()=>setSelectedPoint(null),update(s){if(state.mode==="plant"&&s.mode!=="plant")clearPlantPreview();const design=routes.placeBodies(s.design),refresh=design!==state.design||s.night!==state.night;const preview=s.draft!==state.draft||refresh;
  // A new tool starts clean; while a drag tool is active the right button orbits instead of panning.
  if(s.mode!==state.mode||s.tool!==state.tool||s.active!==state.active){cancel();endLine();endMarquee();if(sideDrag)endSide(false);setSelectedPoint(null);hoverHandle=null;hoverSlide=null;hoverSide=null;surface.style.cursor="";anchor=null;stroke=null;dragDraw=null;shapePreview=null;cablePreview=null;feature=null;controls.enabled=true;controls.mouseButtons.RIGHT=s.mode==="draw"&&dragTools.includes(s.tool)?T.MOUSE.ROTATE:T.MOUSE.PAN}
  if(s.sel!==state.sel){hoverHandle=null;hoverSlide=null;hoverSide=null;if(!lineDrag&&!sideDrag)surface.style.cursor="";if(selectedPoint&&selectedPoint.id!==s.sel)setSelectedPoint(null)}
  const reAim=s.toolOpts?.snap!==state.toolOpts?.snap||s.cableFrom!==state.cableFrom||s.cableTo!==state.cableTo;
  state={...s,design};if(!s.active)flow.clear();if(reAim&&lastMove&&state.mode==="cable")cursor=aim(lastMove);if(!placing())cursor=null;refreshPreview();if(preview){const pts=s.draft||[];previewPath=pts.length>=2&&fitted&&s.routeStyle!=="hanging"?fitted.route(pts,{radius:s.mode==="cable"?.02:0,window:s.mode==="draw"}):routedPoints(pts,s.routeStyle||"corners",s.routeSag)}if(refresh)rebuild();else invalidate();syncGizmo()},preset,focus,zoom(f){const offset=cam.position.clone().sub(controls.target);offset.setLength(Math.min(controls.maxDistance,Math.max(controls.minDistance,offset.length()*f)));fly(controls.target.clone().add(offset),controls.target.clone(),220)},
 dispose(){disposed=true;gestures();editAbort.abort();clearTimeout(ctrlTimer);cancelAnimationFrame(axisFrame);cancelAnimationFrame(sideFrame);gizmo?.detach();gizmo?.dispose();cancelAnimationFrame(raf);cancelAnimationFrame(moveRaf);observer.disconnect();controls.dispose();stage.dispose();flow.clear();window.removeEventListener("blur",visibility);reducedMotion.removeEventListener("change",visibility);document.removeEventListener("visibilitychange",visibility);window.removeEventListener("focus",visibility);scene.traverse(o=>{o.geometry?.dispose();for(const m of [].concat(o.material||[]))m.dispose()});gl?.dispose();host.replaceChildren()}}
}


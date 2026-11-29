// Create light strands from words instead of clicks: the property model ships named mount
// guides (rooflines, rails, fences, and every measured window), so an AI can say
// "outline Window 3" or "the left half of the porch fascia" and get exact geometry.
import {defaultFixture,mountNames,mounts,palette} from "./show.js";
import {guideNormal,windowFrames} from "./window-mounts.js";
import {lightCount,pathLength} from "./draw-tools.js";
import {lampPresets} from "./stage.js";
import {seriesName} from "./draw-tools.js";
import {defaultDrop,toIcicle} from "./icicle.js";

const windows=new Set(windowFrames.map(f=>f.id));
const ft=m=>Math.round(m/.3048*10)/10;
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const len=v=>Math.hypot(...v);
export const strandPresets=Object.fromEntries(lampPresets.filter(p=>p[1]==="run").map(p=>[p[0],{type:p[2],count:p[3],color:p[4]}]));

/** Every named guide an AI can hang lights on. */
export function mountGuides(){
 return Object.entries(mounts).map(([id,points])=>({id,name:mountNames[id]||id,kind:windows.has(id)?"window":"line",
  lengthFt:ft(pathLength(points)),start:points[0],end:points.at(-1),points:points.length}));
}

// The part of a polyline between two fractions of its length.
export function slicePath(points,from=0,to=1){
 const total=pathLength(points),a=Math.max(0,Math.min(from,to))*total,b=Math.min(1,Math.max(from,to))*total;
 const at=d=>{let run=0;for(let i=1;i<points.length;i++){const seg=len(sub(points[i],points[i-1]));if(run+seg>=d||i===points.length-1){const k=seg?(d-run)/seg:0;return {i,p:points[i-1].map((v,j)=>v+(points[i][j]-v)*Math.min(1,Math.max(0,k)))}}run+=seg}return {i:1,p:points[0]}};
 const s=at(a),e=at(b);
 const out=[s.p,...points.slice(s.i,e.i),e.p].map(p=>p.map(v=>Math.round(v*10000)/10000));
 return out.filter((p,i)=>i===0||len(sub(p,out[i-1]))>.005);
}

/**
 * Build a strand fixture. Give `mount` (a guide id, optionally `from`/`to` fractions) or
 * `points` (metres, at least two). Bulbs come from `count`, or `spacingInches`, or the preset.
 * Returns {fixture} or {error}.
 */
export function buildStrand(design,{name,zone="Added by AI",preset="Pixel strand",color,count,spacingInches,mount,from=0,to=1,points,icicles=false}={}){
 const kind=strandPresets[preset];
 if(!kind)return {error:"Unknown preset. Use one of: "+Object.keys(strandPresets).join(", ")};
 let path,normal=null,mountId="";
 if(mount){
  if(!mounts[mount])return {error:"Unknown mount guide "+mount+". Use list_mount_guides."};
  const whole=from<=0&&to>=1;
  path=whole?mounts[mount].map(p=>[...p]):slicePath(mounts[mount],from,to);
  normal=guideNormal(mount);mountId=whole?mount:"";
 }else if(points){
  if(points.length<2)return {error:"A strand needs at least two points"};
  path=points;
 }else return {error:"Give a mount guide or points"};
 if(icicles){const flat=toIcicle(path,normal?path.map(()=>normal):null);path=flat.points;mountId=""}
 if(path.length<2||pathLength(path)<.05)return {error:"That strand would be too short"};
 if(design.fixtures.length>=300)return {error:"This show allows up to 300 lights"};
 const bulbs=count??lightCount(pathLength(path),spacingInches)??kind.count;
 const base=defaultFixture(),used=design.fixtures.map(f=>f.name);
 const fixture={...base,name:seriesName((name||(mount?mountNames[mount]||mount:preset)).slice(0,160),used),zone:zone.slice(0,160),
  type:kind.type,shape:"run",mount:mountId,points:path,normals:normal?path.map(()=>normal):undefined,
  color:color||kind.color||palette[0],count:Math.max(1,Math.min(2048,Math.round(bulbs))),device:"",
  ...(icicles?{icicle:defaultDrop}:{})};
 return {fixture};
}

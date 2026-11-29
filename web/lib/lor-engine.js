import {FX_INTENSITY,FX_SHIMMER,FX_TWINKLE,isArgbValue,argbToRgb,hexToArgb,packEffects,unpackEffects} from "./lor-format.js";
import {hex,isPixel,isSerial,profile,serialPixel} from "./show.js";

// ---------- Low-level Helpers ----------
const clamp01=v=>v<0?0:v>1?1:v;
const clamp255=v=>v<=0?0:v>=255?255:Math.round(v);

function hexToRgb01(hexStr){
 const clean=String(hexStr||"#ffd394").replace(/^#/,"");
 const n=parseInt(clean.length===6?clean:"ffd394",16);
 return [((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255];
}

// Deterministic pseudo-random hash in [0, 1) for twinkle stability across frames.
function hash01(seed){
 let x=(seed|0)+0x6d2b79f5;
 x=Math.imul(x^(x>>>15),x|1);
 x^=x+Math.imul(x^(x>>>7),x|61);
 return ((x^(x>>>14))>>>0)/4294967296;
}

function shimmerFactor(tCs){
 // LOR hardware shimmer pulses ~16–18 Hz (~6 cs period).
 return Math.floor(tCs/3)%2===0?1:0.06;
}

function twinkleFactor(tCs,seed){
 // Smooth asynchronous per-bulb sparkle (~6–12 cs cycle).
 const bucket=Math.floor(tCs/8);
 const h0=hash01(seed*37+bucket);
 const h1=hash01(seed*37+bucket+1);
 const frac=(tCs%8)/8;
 const v=h0+(h1-h0)*frac;
 return v>0.42?(v-0.42)/0.58:0.05;
}

// O(log N) binary search for effect covering timestamp tCs inside packed TypedArrays.
export function findPackedEffect(packed,tCs){
 if(!packed||!packed.count)return -1;
 const starts=packed.starts, ends=packed.ends;
 let lo=0, hi=packed.count-1;
 while(lo<=hi){
  const mid=(lo+hi)>>1;
  if(tCs<starts[mid])hi=mid-1;
  else if(tCs>=ends[mid])lo=mid+1;
  else return mid;
 }
 return -1;
}

// Evaluate a single packed channel at timestamp tCs.
// Returns either {isRgb:true, r, g, b} (0..1) or {isRgb:false, v} (0..1) or null if off.
export function evalPackedChannel(packed,tCs,seed=0){
 const idx=findPackedEffect(packed,tCs);
 if(idx<0)return null;
 const s=packed.starts[idx], e=packed.ends[idx];
 const p=e>s?clamp01((tCs-s)/(e-s)):0;
 const sv=packed.sVals[idx], ev=packed.eVals[idx];
 const kind=packed.kinds[idx];
 let mod=1;
 if(kind===FX_SHIMMER)mod=shimmerFactor(tCs);
 else if(kind===FX_TWINKLE)mod=twinkleFactor(tCs,seed);
 if(isArgbValue(sv)||isArgbValue(ev)){
  const [r1,g1,b1]=isArgbValue(sv)?argbToRgb(sv):[0,0,0];
  const [r2,g2,b2]=isArgbValue(ev)?argbToRgb(ev):[r1,g1,b1];
  return {
   isRgb:true,
   r:((r1+(r2-r1)*p)/255)*mod,
   g:((g1+(g2-g1)*p)/255)*mod,
   b:((b1+(b2-b1)*p)/255)*mod
  };
 }
 const v=((sv+(ev-sv)*p)/100)*mod;
 return {isRgb:false,v:clamp01(v)};
}

// ---------- LOR S6 Motion Effect Parser & Evaluator ----------
const parsedMotionCache=new Map();

function parsePalette(str){
 const colors=[];
 if(!str)return [[1,1,1]];
 for(const item of str.split(";")){
  const [argbHex,flag]=item.split(",");
  if(flag==="1"&&argbHex&&argbHex.length>=6){
   const hex6=argbHex.length===8?argbHex.slice(2):argbHex.slice(0,6);
   colors.push(hexToRgb01("#"+hex6));
  }
 }
 return colors.length?colors:[[1,1,1]];
}

function parseLayer(spec){
 if(!spec)return {gen:"lightorama_none",colors:[[0,0,0]],params:[]};
 const parts=spec.split(":");
 const gen=parts[0]||"lightorama_none";
 const colors=parsePalette(parts[1]||"");
 const params=(parts[2]||"").split(",").map(s=>s.trim());
 return {gen,colors,params};
}

export function parseMotionSettings(settings){
 if(!settings)return null;
 const cached=parsedMotionCache.get(settings);
 if(cached)return cached;
 const parts=settings.split("|");
 const parsed={
  mix:parts[0]||"Mix_Average",
  slider1:parseFloat(parts[1]||"0")||0,
  slider2:parseFloat(parts[2]||"0")||0,
  mode:parts[3]||"full",
  rate:parseFloat(parts[4]||"20")||20,
  left:parseLayer(parts[5]),
  right:parseLayer(parts[6])
 };
 if(parsedMotionCache.size>2000)parsedMotionCache.clear();
 parsedMotionCache.set(settings,parsed);
 return parsed;
}

export function formatMotionSettings({mix="Mix_Average",mode="full",rate=20,leftGen="lightorama_colorwash",colors=["#ffffff"],params=[],rightGen="lightorama_none"}){
 const pal=colors.map(c=>"FF"+String(c).replace(/^#/,"").toUpperCase()+",1").join(";");
 const leftParams=params.length?params.join(","):
  leftGen==="lightorama_colorwash"?"full,full,single_color":
  leftGen==="lightorama_curtain"?"center,open,0,once_fit_to_duration,12,R0R100R1.00R2.00R0.00":
  leftGen==="lightorama_singleblock"?"up,0,0,50,50,100,50,single_color":
  leftGen==="lightorama_blendedbars"?"down_right,50,12,0":
  leftGen==="lightorama_scanner"?"left_and_right,25,50,A0A50A1.00A2.00A0.00,50,False":
  leftGen==="lightorama_spirals"?"1,left_to_right,20,50,0,False,trail_left,7":"";
 return `${mix}|0|0|${mode}|${rate}|${leftGen}:${pal}:${leftParams}|${rightGen}::`;
}

export const MOTION_GENERATORS=[
 {id:"lightorama_colorwash",label:"Color Wash"},
 {id:"lightorama_curtain",label:"Curtain"},
 {id:"lightorama_singleblock",label:"Single Block"},
 {id:"lightorama_blendedbars",label:"Blended Bars"},
 {id:"lightorama_scanner",label:"Scanner"},
 {id:"lightorama_spirals",label:"Spirals"}
];

function samplePalette(colors,t){
 if(colors.length===1)return colors[0];
 const pos=((t%1)+1)%1*colors.length;
 const i0=Math.floor(pos)%colors.length;
 const i1=(i0+1)%colors.length;
 const f=pos-Math.floor(pos);
 const a=colors[i0], b=colors[i1];
 return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f];
}

// Evaluate one motion layer at normalized coordinates (u, v) in [0,1] and effect progress p in [0,1].
function evalMotionLayer(layer,u,v,p,tSec){
 const {gen,colors,params}=layer;
 if(gen==="lightorama_none")return null;
 const c0=colors[0];

 if(gen==="lightorama_colorwash"){
  // Params: [fadeInMode, fadeOutMode, colorMode]
  const color=colors.length>1?samplePalette(colors,p):c0;
  return [color[0],color[1],color[2],1];
 }

 if(gen==="lightorama_curtain"){
  // Params: [edge (center/left/right/top/bottom), action (open/close), swag, repeat, ...]
  const edge=(params[0]||"center").toLowerCase();
  const action=(params[1]||"open").toLowerCase();
  const prog=action==="open"?1-p:p;
  let inside=false;
  if(edge==="center")inside=Math.abs(u-0.5)*2<=prog;
  else if(edge==="left")inside=u<=prog;
  else if(edge==="right")inside=1-u<=prog;
  else if(edge==="top")inside=1-v<=prog;
  else if(edge==="bottom")inside=v<=prog;
  else inside=u<=prog;
  if(!inside)return [0,0,0,0];
  const color=colors.length>1?samplePalette(colors,u):c0;
  return [color[0],color[1],color[2],1];
 }

 if(gen==="lightorama_singleblock"){
  // Params: [dir (up/down/left/right), ...]
  const dir=(params[0]||"up").toLowerCase();
  const size=Math.max(0.08,Math.min(1,(parseFloat(params[5]||"50")||50)/100));
  const coord=dir==="up"?v:dir==="down"?1-v:dir==="left"?1-u:u;
  const center=p*(1+size)-size/2;
  const dist=Math.abs(coord-center);
  if(dist>size/2)return [0,0,0,0];
  const edgeFade=clamp01(1-dist/(size/2)*0.3);
  return [c0[0]*edgeFade,c0[1]*edgeFade,c0[2]*edgeFade,1];
 }

 if(gen==="lightorama_blendedbars"){
  // Params: [dir (up/down/left/right/down_right/down_left/up_right/up_left), width/count, speed, ...]
  const dir=(params[0]||"down_right").toLowerCase();
  const speed=(parseFloat(params[2]||"12")||12)/25;
  const scale=Math.max(0.5,(parseFloat(params[1]||"50")||50)/35);
  let axis=u;
  if(dir==="up")axis=v-tSec*speed;
  else if(dir==="down")axis=-v-tSec*speed;
  else if(dir==="left")axis=u+tSec*speed;
  else if(dir==="right")axis=-u+tSec*speed;
  else if(dir==="down_right")axis=(u-v)*0.7-tSec*speed;
  else if(dir==="down_left")axis=(-u-v)*0.7-tSec*speed;
  else if(dir==="up_right")axis=(u+v)*0.7-tSec*speed;
  else if(dir==="up_left")axis=(-u+v)*0.7-tSec*speed;
  const col=samplePalette(colors,axis*scale);
  return [col[0],col[1],col[2],1];
 }

 if(gen==="lightorama_scanner"){
  // Params: [dir, widthPct, speed, ..., mirror]
  const dir=(params[0]||"left_and_right").toLowerCase();
  const width=Math.max(0.06,(parseFloat(params[1]||"25")||25)/100);
  const cycles=Math.max(1,(parseFloat(params[2]||"50")||50)/25);
  const phase=(p*cycles)%2;
  const head=phase<=1?phase:2-phase;
  const coord=dir.includes("up")||dir.includes("down")?v:u;
  const d=Math.abs(coord-head);
  const glow=d<width?Math.pow(1-d/width,1.6):0;
  if(glow<=0.001)return [0,0,0,0];
  const col=samplePalette(colors,p);
  return [col[0]*glow,col[1]*glow,col[2]*glow,glow];
 }

 if(gen==="lightorama_spirals"){
  // Params: [repeat/arms, dir, speed, thickness, ...]
  const arms=Math.max(1,parseInt(params[0]||"1",10)||1);
  const dir=(params[1]||"left_to_right").toLowerCase();
  const speed=(parseFloat(params[2]||"20")||20)/20;
  const sign=dir.includes("right_to_left")?-1:1;
  const twist=2.2;
  const val=(u*arms+v*twist-tSec*speed*sign);
  const col=samplePalette(colors,val);
  return [col[0],col[1],col[2],1];
 }

 // Fallback for any other generator: gentle palette wash so nothing renders blank.
 const col=samplePalette(colors,p);
 return [col[0],col[1],col[2],1];
}

function mixMotionLayers(mix,L,R,slider1){
 if(!L&&!R)return [0,0,0];
 if(L&&!R)return [L[0],L[1],L[2]];
 if(!L&&R)return [R[0],R[1],R[2]];
 const lLum=Math.max(L[0],L[1],L[2]), rLum=Math.max(R[0],R[1],R[2]);
 if(mix==="Mix_Maximum")return [Math.max(L[0],R[0]),Math.max(L[1],R[1]),Math.max(L[2],R[2])];
 if(mix==="Mix_Overlay")return lLum>0.02?[L[0],L[1],L[2]]:[R[0],R[1],R[2]];
 if(mix==="Mix_Rt_Hides_Lt")return rLum>0.04?[0,0,0]:[L[0],L[1],L[2]];
 if(mix==="Mix_Rt_Reveals_Lt")return rLum>0.04?[L[0],L[1],L[2]]:[0,0,0];
 if(mix==="Mix_Alpha_Blend"){
  const a=clamp01(0.5+(slider1||0)/200);
  return [L[0]*(1-a)+R[0]*a,L[1]*(1-a)+R[1]*a,L[2]*(1-a)+R[2]*a];
 }
 // Mix_Average (default)
 return [(L[0]+R[0])*0.5,(L[1]+R[1])*0.5,(L[2]+R[2])*0.5];
}

function findTrackEffect(effects,tCs){
 let lo=0, hi=effects.length-1;
 while(lo<=hi){
  const mid=(lo+hi)>>1;
  const e=effects[mid];
  if(tCs<e.startCs)hi=mid-1;
  else if(tCs>=e.endCs)lo=mid+1;
  else return e;
 }
 return null;
}

// Compute visual 2D grid dimensions (cols × rows) for a pixel prop,
// accounting for single-strand horizontal props (e.g. Arches) and folded strands (Parm3 > 0, e.g. Pixle Tree 8×50 folded 1× -> 16×25).
export function propGridDimensions(prop){
 if(prop.stringType!=="RGB"||prop.pixelCount<=1)return {cols:1,rows:1,folds:0};
 const strings=Math.max(1,prop.parm1||1);
 const folds=Math.max(0,prop.parm3||0);
 if(strings===1&&folds===0)return {cols:prop.pixelCount,rows:1,folds:0};
 const cols=strings*(folds+1);
 const rows=Math.max(1,Math.ceil(prop.pixelCount/cols));
 return {cols,rows,folds};
}

// Convert visual grid coordinate (col: 0..cols-1 left-to-right, row: 0..rows-1 top-to-bottom)
// into physical 0-based pixel index along the hardware strings (handles zig-zag folding).
export function gridToPixelIndex(prop,col,row){
 const {cols,rows,folds}=propGridDimensions(prop);
 if(rows<=1)return Math.max(0,Math.min(prop.pixelCount-1,col));
 const c=Math.max(0,Math.min(cols-1,col));
 const r=Math.max(0,Math.min(rows-1,row));
 const legs=folds+1;
 const stringIdx=Math.floor(c/legs);
 const leg=c%legs;
 const perString=Math.max(1,Math.ceil(prop.pixelCount/Math.max(1,prop.parm1||1)));
 // Leg 0 goes bottom-to-top (row rows-1 -> 0); odd legs fold top-to-bottom (row 0 -> rows-1).
 const posInLeg=leg%2===0?(rows-1-r):r;
 return Math.max(0,Math.min(prop.pixelCount-1,stringIdx*perString+leg*rows+posInLeg));
}

// ---------- SuperStar <morph> Evaluator ----------
function evalSuperstarMorphs(morphs,tCs,prop,cols,rows,outRgb){
 if(!morphs?.length)return;
 // Determine source coordinate bounds lazily once per morph array.
 if(!morphs._bounds){
  let maxX=1, maxY=1;
  for(const m of morphs){
   maxX=Math.max(maxX,m.x1a,m.x1b,m.x2a,m.x2b);
   maxY=Math.max(maxY,m.y1a,m.y1b,m.y2a,m.y2b);
  }
  morphs._bounds={maxX:Math.max(1,maxX),maxY:Math.max(1,maxY)};
 }
 const {maxX,maxY}=morphs._bounds;
 for(let i=0;i<morphs.length;i++){
  const m=morphs[i];
  if(m.t1>tCs)break;
  const dur=Math.max(1,m.t2-m.t1);
  if(tCs>m.t2+m.tailCs)continue;
  const steps=5;
  for(let s=0;s<=steps;s++){
   const sampleT=tCs-(s/steps)*Math.min(m.tailCs,tCs-m.t1);
   if(sampleT<m.t1||sampleT>m.t2)continue;
   const prog=clamp01((sampleT-m.t1)/dur);
   const age=(tCs-sampleT)/Math.max(1,m.tailCs);
   const isHead=s===0&&tCs<=m.t2;
   const r=(isHead?m.r+(m.r2-m.r)*prog:m.tr1+(m.tr2-m.tr1)*age)/255;
   const g=(isHead?m.g+(m.g2-m.g)*prog:m.tg1+(m.tg2-m.tg1)*age)/255;
   const b=(isHead?m.b+(m.b2-m.b)*prog:m.tb1+(m.tb2-m.tb1)*age)/255;
   if(r+g+b<0.01)continue;
   const xa=m.x1a+(m.x2a-m.x1a)*prog, ya=m.y1a+(m.y2a-m.y1a)*prog;
   const xb=m.x1b+(m.x2b-m.x1b)*prog, yb=m.y1b+(m.y2b-m.y1b)*prog;
   const segSteps=Math.max(1,Math.ceil(Math.hypot(xb-xa,yb-ya)));
   for(let k=0;k<=segSteps;k++){
    const f=k/segSteps;
    const u=clamp01((xa+(xb-xa)*f)/maxX);
    const v=clamp01((ya+(yb-ya)*f)/maxY);
    const col=Math.min(cols-1,Math.round(u*(cols-1)));
    const row=Math.min(rows-1,Math.round(v*(rows-1)));
    const px=gridToPixelIndex(prop,col,row);
    const idx=px*3;
    if(idx+2<outRgb.length){
     outRgb[idx]=Math.max(outRgb[idx],r);
     outRgb[idx+1]=Math.max(outRgb[idx+1],g);
     outRgb[idx+2]=Math.max(outRgb[idx+2],b);
    }
   }
  }
 }
}

// ---------- Full Sequence Frame Evaluator ----------
// Evaluates every prop in `seq` at timestamp `tCs` (centiseconds).
// Returns { propRgb: Map<propId, Float32Array>, channels: Map<addrKey, uint8> }.
export function evaluateSequenceFrame(seq,tCs){
 const propRgb=new Map();
 const channels=new Map();
 if(!seq?.preview?.props)return {propRgb,channels};
 const tSec=tCs/100;
 const propsById=new Map(seq.preview.props.map(p=>[p.id,p]));

 // Allocate output buffers per prop.
 for(const prop of seq.preview.props){
  propRgb.set(prop.id,new Float32Array(prop.pixelCount*3));
 }

 // Helper to evaluate a prop's motion track onto a target RGB buffer using its true visual grid.
 function applyTrackToBuffer(tr,prop,buf,cols,rows,seedBase){
  const fx=findTrackEffect(tr.effects,tCs);
  if(!fx||!fx.settings)return false;
  const parsed=parseMotionSettings(fx.settings);
  if(!parsed)return false;
  const p=fx.endCs>fx.startCs?clamp01((tCs-fx.startCs)/(fx.endCs-fx.startCs)):0;
  const env=clamp01((fx.startIntensity+(fx.endIntensity-fx.startIntensity)*p)/100);
  if(env<=0.001)return false;
  const globalMod=parsed.mode==="blink_in_unison"?shimmerFactor(tCs):1;
  for(let col=0;col<cols;col++){
   const u=cols>1?col/(cols-1):0.5;
   for(let row=0;row<rows;row++){
    const v=rows>1?1-row/(rows-1):0.5; // v=0 bottom, v=1 top
    const L=evalMotionLayer(parsed.left,u,v,p,tSec);
    const R=evalMotionLayer(parsed.right,u,v,p,tSec);
    const rgb=mixMotionLayers(parsed.mix,L,R,parsed.slider1);
    const px=gridToPixelIndex(prop,col,row);
    const tw=parsed.mode==="twinkle"?twinkleFactor(tCs,seedBase+px):1;
    const scale=env*globalMod*tw;
    const o=px*3;
    buf[o]=Math.max(buf[o],clamp01(rgb[0]*scale));
    buf[o+1]=Math.max(buf[o+1],clamp01(rgb[1]*scale));
    buf[o+2]=Math.max(buf[o+2],clamp01(rgb[2]*scale));
   }
  }
  return true;
 }

 // 1. Evaluate PropGroup tracks (cascade onto member props).
 for(const group of seq.preview.groups||[]){
  const sp=seq.seqProps?.get(group.id);
  if(!sp?.tracks?.length)continue;
  const members=(group.members||[]).map(m=>propsById.get(m.id)).filter(Boolean);
  if(!members.length)continue;
  for(const tr of sp.tracks){
   if(!tr.effects?.length)continue;
   const fx=findTrackEffect(tr.effects,tCs);
   if(!fx||!fx.settings)continue;
   const parsed=parseMotionSettings(fx.settings);
   if(!parsed)continue;
   const p=fx.endCs>fx.startCs?clamp01((tCs-fx.startCs)/(fx.endCs-fx.startCs)):0;
   const env=clamp01((fx.startIntensity+(fx.endIntensity-fx.startIntensity)*p)/100);
   if(env<=0.001)continue;
   const globalMod=parsed.mode==="blink_in_unison"?shimmerFactor(tCs):1;
   for(let mi=0;mi<members.length;mi++){
    const prop=members[mi];
    const buf=propRgb.get(prop.id);
    const count=prop.pixelCount;
    for(let i=0;i<count;i++){
     const u=members.length>1?(mi+(count>1?i/(count-1):0.5))/members.length:(count>1?i/(count-1):0.5);
     const v=count>1?i/(count-1):0.5;
     const L=evalMotionLayer(parsed.left,u,v,p,tSec);
     const R=evalMotionLayer(parsed.right,u,v,p,tSec);
     const rgb=mixMotionLayers(parsed.mix,L,R,parsed.slider1);
     const scale=env*globalMod*(parsed.mode==="twinkle"?twinkleFactor(tCs,mi*100+i):1);
     const o=i*3;
     buf[o]=Math.max(buf[o],clamp01(rgb[0]*scale));
     buf[o+1]=Math.max(buf[o+1],clamp01(rgb[1]*scale));
     buf[o+2]=Math.max(buf[o+2],clamp01(rgb[2]*scale));
    }
   }
  }
 }

 // 2. Evaluate individual Prop SeqProps (channels, motion tracks, superstar morphs).
 for(let pi=0;pi<seq.preview.props.length;pi++){
  const prop=seq.preview.props[pi];
  const sp=seq.seqProps?.get(prop.id);
  const buf=propRgb.get(prop.id);
  if(sp){
   const {cols,rows}=propGridDimensions(prop);
   // Motion tracks.
   for(const tr of sp.tracks||[]){
    if(tr.effects?.length)applyTrackToBuffer(tr,prop,buf,cols,rows,pi*500);
   }
   // SuperStar morphs (only when pixel channels aren't already baked in).
   if(sp.superstarMorphs?.length&&!sp.channels?.length){
    evalSuperstarMorphs(sp.superstarMorphs,tCs,prop,cols,rows,buf);
   }
   // Explicit channel effects (traditional, dumb RGB, or baked per-pixel RGB).
   const baseColor=hexToRgb01(prop.defaultColor);
   for(let ci=0;ci<(sp.channels?.length||0);ci++){
    const ch=sp.channels[ci];
    const res=evalPackedChannel(ch.effects,tCs,pi*500+ci);
    if(!res)continue;
    if(prop.stringType==="RGB"){
     const pxIdx=gridToPixelIndex(prop,ch.col,ch.row);
     const o=pxIdx*3;
     if(res.isRgb){
      buf[o]=Math.max(buf[o],res.r);
      buf[o+1]=Math.max(buf[o+1],res.g);
      buf[o+2]=Math.max(buf[o+2],res.b);
     }else{
      buf[o]=Math.max(buf[o],res.v);
      buf[o+1]=Math.max(buf[o+1],res.v);
      buf[o+2]=Math.max(buf[o+2],res.v);
     }
    }else if(prop.stringType==="DumbRGB"){
     if(res.isRgb){
      buf[0]=Math.max(buf[0],res.r);
      buf[1]=Math.max(buf[1],res.g);
      buf[2]=Math.max(buf[2],res.b);
     }else{
      const cIdx=Math.min(2,ch.color||ci);
      buf[cIdx]=Math.max(buf[cIdx],res.v);
     }
    }else{
     const v=res.isRgb?Math.max(res.r,res.g,res.b):res.v;
     buf[0]=Math.max(buf[0],baseColor[0]*v);
     buf[1]=Math.max(buf[1],baseColor[1]*v);
     buf[2]=Math.max(buf[2],baseColor[2]*v);
    }
   }
  }

  // 3. Emit exact hardware channel bytes (0..255) keyed by "network|UNIT|ch".
  let pxCursor=0;
  for(const row of prop.channels||[]){
   const netKey=row.network.toLowerCase();
   const unitKey=row.unit.toUpperCase();
   if(prop.stringType==="RGB"){
    const span=row.endCh-row.startCh+1;
    const pixelsInRow=Math.floor(span/3);
    for(let k=0;k<pixelsInRow&&pxCursor<prop.pixelCount;k++,pxCursor++){
     const o=pxCursor*3;
     const baseCh=row.startCh+k*3;
     const r=clamp255(buf[o]*255), g=clamp255(buf[o+1]*255), b=clamp255(buf[o+2]*255);
     channels.set(`${netKey}|${unitKey}|${baseCh}`,r);
     channels.set(`${netKey}|${unitKey}|${baseCh+1}`,g);
     channels.set(`${netKey}|${unitKey}|${baseCh+2}`,b);
    }
   }else if(prop.stringType==="DumbRGB"){
    if(row.endCh-row.startCh>=2){
     channels.set(`${netKey}|${unitKey}|${row.startCh}`,clamp255(buf[0]*255));
     channels.set(`${netKey}|${unitKey}|${row.startCh+1}`,clamp255(buf[1]*255));
     channels.set(`${netKey}|${unitKey}|${row.startCh+2}`,clamp255(buf[2]*255));
    }else{
     const cIdx=row.color.toLowerCase()==="green"?1:row.color.toLowerCase()==="blue"?2:0;
     channels.set(`${netKey}|${unitKey}|${row.startCh}`,clamp255(buf[cIdx]*255));
    }
   }else{
    const lum=Math.max(buf[0],buf[1],buf[2]);
    // For single-color traditional strings, recover intensity independent of tint color.
    const base=hexToRgb01(prop.defaultColor);
    const maxBase=Math.max(0.01,base[0],base[1],base[2]);
    const val=clamp255((lum/maxBase)*255);
    channels.set(`${netKey}|${unitKey}|${row.startCh}`,val);
   }
  }
 }

 return {propRgb,channels};
}

// ---------- Lampey Lights 3D Scene Binder ----------
// Set or clear an explicit `LOR prop <id>` binding inside fixture.notes.
export function bindFixtureToProp(fixture,propId){
 const cleaned=String(fixture.notes||"").replace(/\s*LOR prop [^\s,;]+\s*/gi," ").trim();
 const notes=propId?(cleaned?cleaned+" ":"")+"LOR prop "+propId:cleaned;
 return {...fixture,notes:notes.slice(0,800)};
}

// Compute LOR binding metadata for every fixture in `design` against `seq`.
export function resolveFixtureBindings(design,seq){
 const devById=new Map((design?.devices||[]).map(d=>[d.id,d]));
 const netById=new Map((design?.networks||[]).map(n=>[n.id,n]));
 const propById=new Map((seq?.preview?.props||[]).map(p=>[p.id,p]));
 const propByName=new Map((seq?.preview?.props||[]).map(p=>[p.name.toLowerCase(),p]));
 const propByAddr=new Map();
 for(const p of seq?.preview?.props||[]){
  for(const row of p.channels||[]){
   propByAddr.set(`${row.network.toLowerCase()}|${row.unit}|${row.startCh}`,p);
  }
 }
 const bindings=new Map();
 for(const f of design?.fixtures||[]){
  const d=devById.get(f.device);
  const n=d&&netById.get(d.net);
  let matchedProp=null;
  let source="";
  let addr=null;
  if(d&&n&&isSerial(n)){
   const m=profile(d);
   const px=m?.kind==="pixel"&&isPixel(f)?serialPixel(f,d):null;
   const uid=hex(parseInt(d.unit,16)+(px?.relative||0));
   const startCh=px?px.channel:m?.kind==="dc"&&f.type==="rgb"?(f.port-1)*3+1:f.port;
   const netKey=n.name.toLowerCase();
   addr={netKey,unit:uid,startCh,isPixel:isPixel(f),isFlood:f.shape==="flood"||m?.kind==="flood",isRgb:f.type==="rgb"};
  }
  // Priority 1: explicit binding saved on the fixture.
  if(f.notes){
   const m=f.notes.match(/LOR prop ([^\s,;]+)/i);
   if(m&&propById.has(m[1])){matchedProp=propById.get(m[1]);source="linked"}
  }
  // Priority 2: exact (network, unit, channel) address match.
  if(!matchedProp&&addr){
   const hit=propByAddr.get(`${addr.netKey}|${addr.unit}|${addr.startCh}`);
   if(hit){matchedProp=hit;source="address"}
  }
  // Priority 3: case-insensitive name match.
  if(!matchedProp){
   const hit=propByName.get(f.name.toLowerCase());
   if(hit){matchedProp=hit;source="name"}
  }
  bindings.set(f.id,{addr,prop:matchedProp,source,baseRgb:hexToRgb01(f.color)});
 }
 return bindings;
}

// Creates a fast sampler `(fixture, bulbIndex, bulbCount, time) -> [r, g, b]` (0..1)
// mapping Lampey Lights fixtures to the active evaluated LOR frame.
export function createSceneFrameSampler(design,seq,frameRef){
 const bindings=resolveFixtureBindings(design,seq);

 return function sampleFixture(f,i,bulbCount,time){
  const frame=frameRef.current;
  if(!frame)return null;
  const b=bindings.get(f.id);
  if(!b)return null;

  // Prefer exact channel address lookup for per-port/partial pixel strands (e.g. split multi-unit tree strands
  // or shared-port arches), and prop RGB buffer for whole-prop/name-linked fixtures.
  if(b.prop&&!(b.addr?.isPixel&&f.count<b.prop.pixelCount)){
   const buf=frame.propRgb.get(b.prop.id);
   if(buf&&buf.length>=3){
    const count=b.prop.pixelCount;
    const px=count>1?Math.min(count-1,Math.floor((i/Math.max(1,bulbCount))*count)):0;
    const o=px*3;
    let r=buf[o], g=buf[o+1], bl=buf[o+2];
    // Apply CF50D strobe channel modulation if flood strobe ch 4 is active.
    if(b.addr?.isFlood&&b.addr.netKey){
     const strobeOn=frame.channels.get(`${b.addr.netKey}|${b.addr.unit}|4`)||0;
     if(strobeOn>10){
      const flash=Math.floor(time*14)%2===0?1:0.05;
      r*=flash;g*=flash;bl*=flash;
     }
    }
    return [r,g,bl];
   }
  }

  // Fallback to exact channel address lookup.
  if(b.addr){
   const {netKey,unit,startCh,isPixel:px,isFlood,isRgb}=b.addr;
   if(px){
    const pixelIdx=Math.floor((i/Math.max(1,bulbCount))*f.count);
    const ch=startCh+pixelIdx*3;
    const r=(frame.channels.get(`${netKey}|${unit}|${ch}`)||0)/255;
    const g=(frame.channels.get(`${netKey}|${unit}|${ch+1}`)||0)/255;
    const bl=(frame.channels.get(`${netKey}|${unit}|${ch+2}`)||0)/255;
    return [r,g,bl];
   }
   if(isFlood||isRgb){
    let r=(frame.channels.get(`${netKey}|${unit}|${startCh}`)||0)/255;
    let g=(frame.channels.get(`${netKey}|${unit}|${startCh+1}`)||0)/255;
    let bl=(frame.channels.get(`${netKey}|${unit}|${startCh+2}`)||0)/255;
    if(isFlood){
     const strobeOn=frame.channels.get(`${netKey}|${unit}|4`)||0;
     if(strobeOn>10){
      const flash=Math.floor(time*14)%2===0?1:0.05;
      r*=flash;g*=flash;bl*=flash;
     }
    }
    return [r,g,bl];
   }
   const v=(frame.channels.get(`${netKey}|${unit}|${startCh}`)||0)/255;
   return [b.baseRgb[0]*v,b.baseRgb[1]*v,b.baseRgb[2]*v];
  }

  return null;
 };
}

// ---------- Sequence Timeline Editing Mutations ----------
// Returns a shallow-cloned sequence with the edited prop replaced (immutable for Undo/Redo).
function cloneSeqProp(seq,propId){
 const nextMap=new Map(seq.seqProps);
 const prop=seq.preview?.props?.find(p=>p.id===propId)||seq.preview?.groups?.find(g=>g.id===propId);
 const existing=nextMap.get(propId)||{
  id:propId,name:prop?.name||"Prop",enablePixelChannels:false,overlayMotionRows:false,tracks:[],channels:[],superstarMorphs:[]
 };
 const copy={
  ...existing,
  tracks:existing.tracks.map(t=>({...t,effects:[...t.effects]})),
  channels:existing.channels.map(c=>({...c}))
 };
 nextMap.set(propId,copy);
 return {seq:{...seq,seqProps:nextMap},sp:copy,prop};
}

// Split/remove existing channel effects overlapping [startCs, endCs), then optionally insert `item`.
function splicePackedEffects(packed,startCs,endCs,item){
 const list=unpackEffects(packed);
 const next=[];
 for(const e of list){
  if(e.endCs<=startCs||e.startCs>=endCs){next.push(e);continue}
  if(e.startCs<startCs){
   const p=(startCs-e.startCs)/Math.max(1,e.endCs-e.startCs);
   const midVal=isArgbValue(e.startVal)?e.startVal:Math.round(e.startVal+(e.endVal-e.startVal)*p);
   next.push({...e,endCs:startCs,endVal:midVal});
  }
  if(e.endCs>endCs){
   const p=(endCs-e.startCs)/Math.max(1,e.endCs-e.startCs);
   const midVal=isArgbValue(e.startVal)?e.endVal:Math.round(e.startVal+(e.endVal-e.startVal)*p);
   next.push({...e,startCs:endCs,startVal:midVal});
  }
 }
 if(item)next.push(item);
 next.sort((a,b)=>a.startCs-b.startCs);
 return packEffects(next);
}

// Apply a channel-level effect edit (on, off, intensity, fadeUp, fadeDown, shimmer, twinkle, color, colorFade).
export function applyChannelTool(seq,propId,startCs,endCs,tool){
 if(endCs<=startCs)return seq;
 const {seq:nextSeq,sp,prop}=cloneSeqProp(seq,propId);
 const isRgbProp=prop?.stringType==="RGB"||prop?.stringType==="DumbRGB";

 // For RGB smart pixel props using Motion Effect tracks, route motion/color edits to track 0.
 if(prop?.stringType==="RGB"&&tool.mode==="motion"){
  if(!sp.tracks.length)sp.tracks.push({id:crypto.randomUUID?.()||"tr-0",name:"Effects 01",effects:[]});
  const tr=sp.tracks[0];
  tr.effects=tr.effects.filter(e=>e.endCs<=startCs||e.startCs>=endCs);
  if(tool.kind!=="off"){
   tr.effects.push({
    startCs,endCs,
    startIntensity:tool.startIntensity??100,
    endIntensity:tool.endIntensity??(tool.startIntensity??100),
    settings:tool.settings||formatMotionSettings({leftGen:tool.motionGen||"lightorama_colorwash",colors:[tool.color||"#ffffff",...(tool.color2?[tool.color2]:[])]})
   });
   tr.effects.sort((a,b)=>a.startCs-b.startCs);
  }
  return nextSeq;
 }

 // If RGB prop uses motion tracks and user applies a simple tool (on/off/fade/color/shimmer/twinkle), apply as ColorWash motion effect on track 0!
 if(prop?.stringType==="RGB"&&!sp.enablePixelChannels){
  if(!sp.tracks.length)sp.tracks.push({id:crypto.randomUUID?.()||"tr-0",name:"Effects 01",effects:[]});
  const tr=sp.tracks[0];
  tr.effects=tr.effects.filter(e=>e.endCs<=startCs||e.startCs>=endCs);
  if(tool.kind!=="off"){
   const mode=tool.kind==="shimmer"?"blink_in_unison":tool.kind==="twinkle"?"twinkle":"full";
   const sInt=tool.kind==="fadeUp"?0:tool.kind==="fadeDown"?100:(tool.intensity??100);
   const eInt=tool.kind==="fadeUp"?100:tool.kind==="fadeDown"?0:(tool.intensity??100);
   const cols=tool.kind==="colorFade"&&tool.color2?[tool.color||"#ffffff",tool.color2]:[tool.color||"#ffffff"];
   tr.effects.push({
    startCs,endCs,startIntensity:sInt,endIntensity:eInt,
    settings:formatMotionSettings({mode,leftGen:"lightorama_colorwash",colors:cols})
   });
   tr.effects.sort((a,b)=>a.startCs-b.startCs);
  }
  return nextSeq;
 }

 // Channel 0 edit (traditional AC/DC, DumbRGB floods, or pixel channel 0).
 if(!sp.channels.length)sp.channels.push({row:0,col:0,color:0,effects:packEffects([])});
 const ch=sp.channels[0];
 let item=null;
 if(tool.kind!=="off"){
  const kind=tool.kind==="shimmer"?FX_SHIMMER:tool.kind==="twinkle"?FX_TWINKLE:FX_INTENSITY;
  if(isRgbProp){
   const c1=hexToArgb(tool.color||"#ffffff");
   const c2=tool.kind==="colorFade"?hexToArgb(tool.color2||"#000000"):tool.kind==="fadeDown"?hexToArgb("#000000"):c1;
   const startVal=tool.kind==="fadeUp"?hexToArgb("#000000"):c1;
   const endVal=tool.kind==="fadeUp"?c1:c2;
   item={startCs,endCs,startVal,endVal,kind};
  }else{
   const inten=tool.intensity??100;
   const startVal=tool.kind==="fadeUp"?0:inten;
   const endVal=tool.kind==="fadeDown"?0:inten;
   item={startCs,endCs,startVal,endVal,kind};
  }
 }
 ch.effects=splicePackedEffects(ch.effects,startCs,endCs,item);
 return nextSeq;
}

// LOR Chase tool: staggers a tool across multiple props over [startCs, endCs].
export function applyChaseTool(seq,propIds,startCs,endCs,tool){
 if(!propIds.length||endCs<=startCs)return seq;
 const n=propIds.length;
 const step=Math.max(1,Math.floor((endCs-startCs)/n));
 let next=seq;
 for(let i=0;i<n;i++){
  const s=startCs+i*step;
  const e=Math.min(endCs,s+Math.max(step,Math.round(step*1.25)));
  next=applyChannelTool(next,propIds[i],s,e,tool);
 }
 return next;
}

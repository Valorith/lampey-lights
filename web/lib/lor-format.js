import {id as uuid,defaultNet,defaultDevice,defaultFixture,hex,isSerial,profile} from "./show.js";

// Effect kind constants for compact TypedArray storage.
export const FX_INTENSITY=0, FX_SHIMMER=1, FX_TWINKLE=2;

export function basename(path){
 if(!path)return "";
 const clean=String(path).replace(/\\/g,"/");
 const i=clean.lastIndexOf("/");
 return i>=0?clean.slice(i+1):clean;
}

export function decodeXmlEntities(s){
 if(!s||!s.includes("&"))return s||"";
 return s.replace(/&(?:quot|apos|lt|gt|amp|#(\d+)|#x([0-9a-fA-F]+));/g,(m,d,h)=>{
  if(d)return String.fromCodePoint(Number(d));
  if(h)return String.fromCodePoint(parseInt(h,16));
  return m==="&quot;"?'"':m==="&apos;"?"'":m==="&lt;"?"<":m==="&gt;"?">":"&";
 });
}

export function escapeXml(s){
 return String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

// Parse XML attributes from an opening tag's attribute substring.
function parseAttrs(str){
 const out={};
 if(!str)return out;
 const re=/([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
 let m;
 while((m=re.exec(str)))out[m[1]]=decodeXmlEntities(m[2]);
 return out;
}

// Parse LOR ARGB signed 32-bit int (e.g. -16776961 -> 0xFF0000FF) or 0..100 scalar.
export function isArgbValue(v){return v<0}
export function argbToRgb(v){
 const u=v>>>0;
 return [(u>>16)&255,(u>>8)&255,u&255];
}
export function rgbToArgb(r,g,b){
 return ((0xFF<<24)|((r&255)<<16)|((g&255)<<8)|(b&255))|0;
}
export function hexToArgb(hexColor){
 const clean=String(hexColor||"#ffffff").replace(/^#/,"");
 const n=parseInt(clean.length===6?clean:"ffffff",16);
 return ((0xFF<<24)|n)|0;
}
export function argbToHex(v){
 const [r,g,b]=argbToRgb(v);
 return "#"+[r,g,b].map(x=>x.toString(16).padStart(2,"0")).join("");
}

// Map LOR traditional color names to hex for preview visualization.
const tradColors={
 white:"#fff4dc","warm white":"#ffd394","cool white":"#e6f2ff",red:"#ff4d4d",
 green:"#4ce882",blue:"#5aa4ff",yellow:"#ffe055",orange:"#ff9438",
 purple:"#b978ff",pink:"#ff7ec4",cyan:"#4de6ff",multi:"#ffd394",custom:"#ffd394"
};
export function propDefaultColor(prop){
 if(prop.stringType==="RGB"||prop.stringType==="DumbRGB")return "#ffffff";
 const first=(prop.traditionalColors||"").split(",")[0]?.trim().toLowerCase();
 if(first&&tradColors[first])return tradColors[first];
 if(prop.customBulbColor&&/^[0-9A-Fa-f]{8}$/.test(prop.customBulbColor)){
  return "#"+prop.customBulbColor.slice(2).toLowerCase();
 }
 return "#ffd394";
}

// Parse LOR S5/S6 ChannelGrid attribute:
// "Regular,05,1,150,0,;Regular,06,1,150,0," or "Aux A,01,15,15,0,Multi"
export function parseChannelGrid(gridStr,deviceType="LOR"){
 const rows=[];
 if(!gridStr)return rows;
 for(const part of String(gridStr).split(";")){
  const trimmed=part.trim();
  if(!trimmed)continue;
  const cols=trimmed.split(",");
  if(cols.length<4)continue;
  const network=cols[0].trim();
  const unitRaw=cols[1].trim().toUpperCase();
  const startCh=parseInt(cols[2],10);
  const endCh=parseInt(cols[3],10);
  if(!Number.isFinite(startCh)||!Number.isFinite(endCh))continue;
  rows.push({
   deviceType:deviceType||"LOR",
   network:network||"Regular",
   unit:unitRaw.padStart(2,"0"),
   startCh:Math.min(startCh,endCh),
   endCh:Math.max(startCh,endCh),
   reversed:startCh>endCh,
   extra:parseInt(cols[4]||"0",10)||0,
   color:(cols[5]||"").trim()
  });
 }
 return rows;
}

// ---------- Pure-JS ZIP Reader (STORE + DEFLATE, browser & Node) ----------
async function inflateRaw(bytes){
 if(typeof DecompressionStream==="function"){
  const ds=new DecompressionStream("deflate-raw");
  const writer=ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const res=new Response(ds.readable);
  return new Uint8Array(await res.arrayBuffer());
 }
 const mod="node:"+"zlib";
 const zlib=await import(/* @vite-ignore */ mod);
 return new Uint8Array(zlib.inflateRawSync(bytes));
}

export async function unzipBuffer(buffer){
 const u8=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
 const view=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
 // Find End of Central Directory signature (0x06054b50) from end of archive.
 let eocd=-1;
 const minPos=Math.max(0,u8.length-65557);
 for(let i=u8.length-22;i>=minPos;i--){
  if(view.getUint32(i,true)===0x06054b50){eocd=i;break}
 }
 if(eocd<0)throw new Error("Not a valid ZIP archive.");
 const entryCount=view.getUint16(eocd+10,true);
 const cdOffset=view.getUint32(eocd+16,true);
 const decoder=new TextDecoder("utf-8");
 const files=new Map();
 let pos=cdOffset;
 for(let n=0;n<entryCount;n++){
  if(pos+46>u8.length||view.getUint32(pos,true)!==0x02014b50)break;
  const method=view.getUint16(pos+10,true);
  const compSize=view.getUint32(pos+20,true);
  const nameLen=view.getUint16(pos+28,true);
  const extraLen=view.getUint16(pos+30,true);
  const commentLen=view.getUint16(pos+32,true);
  const localOffset=view.getUint32(pos+42,true);
  const name=decoder.decode(u8.subarray(pos+46,pos+46+nameLen)).replace(/\\/g,"/");
  pos+=46+nameLen+extraLen+commentLen;
  if(name.endsWith("/"))continue;
  if(localOffset+30>u8.length||view.getUint32(localOffset,true)!==0x04034b50)continue;
  const lNameLen=view.getUint16(localOffset+26,true);
  const lExtraLen=view.getUint16(localOffset+28,true);
  const dataStart=localOffset+30+lNameLen+lExtraLen;
  const raw=u8.subarray(dataStart,dataStart+compSize);
  if(method===0)files.set(name,new Uint8Array(raw));
  else if(method===8)files.set(name,await inflateRaw(raw));
 }
 return files;
}

// ---------- LOR S6 & S4 Show File (.lss) Parser & Serializer ----------
function parseTuple(text){
 let i=0;
 const skipWs=()=>{while(i<text.length&&/\s/.test(text[i]))i++};
 function readAtom(){
  let start=i;
  while(i<text.length&&text[i]!==","&&text[i]!==")"&&text[i]!=="(")i++;
  return text.slice(start,i).trim();
 }
 function readList(){
  i++; // skip '('
  const items=[];
  while(i<text.length){
   skipWs();
   if(text[i]===")"){i++;break}
   if(text[i]==="(")items.push(readList());
   else items.push(readAtom());
   skipWs();
   if(text[i]===","){i++;if(text[i]===")")items.push("")}
  }
  return items;
 }
 skipWs();
 return text[i]==="("?readList():null;
}

function extractSectionList(sectionTuple){
 if(!Array.isArray(sectionTuple))return [];
 const list=sectionTuple[5];
 if(Array.isArray(list))return list.filter(Boolean).map(p=>({path:p,name:basename(p)}));
 if(typeof list==="string"&&list)return [{path:list,name:basename(list)}];
 return [];
}

export function parseLss(text,fileName="Show.lss"){
 const trimmed=String(text||"").trim();
 const show={
  name:basename(fileName).replace(/\.lss$/i,"")||"LOR Show",
  fileName:basename(fileName),
  format:"s6",
  sections:{startup:[],background:[],musical:[],animation:[],shutdown:[]}
 };
 if(trimmed.startsWith("<")){
  show.format="s4";
  const map={StartupSection:"startup",BackgroundSection:"background",MusicalSection:"musical",AnimationSection:"animation",ShutdownSection:"shutdown"};
  for(const [tag,key] of Object.entries(map)){
   const m=trimmed.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`,"i"));
   if(!m)continue;
   const re=/fileName\s*=\s*"([^"]+)"/gi;
   let fm;
   while((fm=re.exec(m[1]))){
    const p=decodeXmlEntities(fm[1]);
    show.sections[key].push({path:p,name:basename(p)});
   }
  }
  return show;
 }
 // S6 tuple layout verified against LOR 6.3 .lss:
 // [0]=background, [1]=shutdown, [2]=startup, [3]=musical, [4]=interactive, [5]=animation
 const root=parseTuple(trimmed);
 if(Array.isArray(root)){
  show.sections.background=extractSectionList(root[0]);
  show.sections.shutdown=extractSectionList(root[1]);
  show.sections.startup=extractSectionList(root[2]);
  show.sections.musical=extractSectionList(root[3]);
  show.sections.animation=extractSectionList(root[5]);
 }
 return show;
}

export function serializeLss(show){
 const fmt=(list,isAnim=false)=>{
  const items=(list||[]).map(x=>x.path||x.name).filter(Boolean);
  const paths=items.length?`(${items.join(",")})`:"";
  const delays=items.length?`(${items.map(()=>"PT0S").join(",")})`:"";
  return isAnim
   ?`(1,0,1,0,,${paths},T,F,F,${delays},PT0S)`
   :`(0,1,2,${items.length?2:0},,${paths},T,F,F,${delays},PT0S)`;
 };
 const s=show.sections||{};
 return `(${fmt(s.background)},${fmt(s.shutdown)},${fmt(s.startup,true)},${fmt(s.musical)},,${fmt(s.animation,true)},,0,(1,,1,0),F,,1)`;
}

// ---------- Compact Channel Effect Packing ----------
// Channels can hold up to 150k+ effects (e.g. per-pixel mega trees).
// Storing them in flat TypedArrays keeps memory ~17 bytes/effect instead of ~400 bytes/object.
export function packEffects(list){
 const n=list.length;
 const starts=new Int32Array(n);
 const ends=new Int32Array(n);
 const sVals=new Int32Array(n);
 const eVals=new Int32Array(n);
 const kinds=new Uint8Array(n);
 for(let i=0;i<n;i++){
  const e=list[i];
  starts[i]=e.startCs;
  ends[i]=e.endCs;
  sVals[i]=e.startVal;
  eVals[i]=e.endVal;
  kinds[i]=e.kind;
 }
 return {count:n,starts,ends,sVals,eVals,kinds};
}

export function unpackEffects(packed){
 if(!packed||!packed.count)return [];
 const out=new Array(packed.count);
 for(let i=0;i<packed.count;i++){
  out[i]={
   startCs:packed.starts[i],
   endCs:packed.ends[i],
   startVal:packed.sVals[i],
   endVal:packed.eVals[i],
   kind:packed.kinds[i]
  };
 }
 return out;
}

// ---------- LOR S5/S6 (.loredit) & S4 (.lms/.las) Fast Parser ----------
function parsePreviewSection(xml){
 const start=xml.indexOf("<PreviewClass");
 if(start<0)return {id:"",name:"",revision:0,props:[],groups:[]};
 const end=xml.indexOf("</PreviewClass>",start);
 if(end<0)return {id:"",name:"",revision:0,props:[],groups:[]};
 // Strip <BackgroundImage>...</BackgroundImage> (often 800KB+ base64) before regex scanning.
 let chunk=xml.slice(start,end+15);
 const bgStart=chunk.indexOf("<BackgroundImage");
 if(bgStart>=0){
  const bgEnd=chunk.indexOf("</BackgroundImage>",bgStart);
  if(bgEnd>=0)chunk=chunk.slice(0,bgStart)+chunk.slice(bgEnd+18);
 }
 const headEnd=chunk.indexOf(">");
 const pAttrs=parseAttrs(chunk.slice(13,headEnd));
 const props=[];
 const propRe=/<PropClass\b([^>]*?)(?:\/>|>([\s\S]*?)<\/PropClass>)/g;
 let m;
 while((m=propRe.exec(chunk))){
  const a=parseAttrs(m[1]);
  const body=m[2]||"";
  let shapeName="", shapeBox=null;
  const points=[];
  const sm=body.match(/<shape\b([^>]*?)\/?>/);
  if(sm){
   const sa=parseAttrs(sm[1]);
   shapeName=sa.ShapeName||"";
   if(sa.OffsetX!==undefined||sa.ScaleX!==undefined){
    shapeBox={
     ox:parseFloat(sa.OffsetX||"0")||0,
     oy:parseFloat(sa.OffsetY||"0")||0,
     sx:parseFloat(sa.ScaleX||"0.08")||0.08,
     sy:parseFloat(sa.ScaleY||"0.08")||0.08,
     rad:parseFloat(sa.Radians||"0")||0
    };
   }
  }
  const ptRe=/<point\s+x="([^"]+)"\s+y="([^"]+)"/g;
  let pm;
  while((pm=ptRe.exec(body)))points.push([parseFloat(pm[1]),parseFloat(pm[2])]);
  const channels=parseChannelGrid(a.ChannelGrid,a.DeviceType||"LOR");
  const parm1=parseInt(a.Parm1||"1",10)||1;
  const parm2=parseInt(a.Parm2||"1",10)||1;
  const parm3=parseInt(a.Parm3||"0",10)||0;
  const stringType=a.StringType||"Traditional";
  const isRgb=stringType==="RGB"||stringType==="DumbRGB";
  const pixelCount=stringType==="RGB"
   ?Math.max(1,channels.reduce((sum,r)=>sum+Math.floor((r.endCh-r.startCh+1)/3),0))
   :1;
  props.push({
   id:a.id||uuid(),
   name:a.Name||"Unnamed prop",
   deviceType:a.DeviceType||"LOR",
   stringType,
   traditionalType:a.TraditionalType||"",
   traditionalColors:a.TraditionalColors||"",
   customBulbColor:a.CustomBulbColor||"",
   bulbShape:a.BulbShape||"Square",
   bulbSize:parseInt(a.PreviewBulbSize||"3",10)||3,
   rgbOrder:(a.RgbOrder||"RGB order").split(" ")[0].toUpperCase(),
   maxChannels:parseInt(a.MaxChannels||"16",10)||16,
   separateIds:a.SeparateIds==="True",
   parm1,
   parm2,
   parm3,
   pixelCount,
   isRgb,
   channelGrid:a.ChannelGrid||"",
   channels,
   shapeName,
   shapeBox,
   points,
   defaultColor:propDefaultColor({stringType,traditionalColors:a.TraditionalColors,customBulbColor:a.CustomBulbColor})
  });
 }
 const groups=[];
 const groupRe=/<PropGroup\b([^>]*?)(?:\/>|>([\s\S]*?)<\/PropGroup>)/g;
 while((m=groupRe.exec(chunk))){
  const a=parseAttrs(m[1]);
  const members=[];
  const body=m[2]||"";
  const memRe=/<member\b([^>]*)\/>/g;
  let mm;
  while((mm=memRe.exec(body))){
   const ma=parseAttrs(mm[1]);
   if(ma.id)members.push({id:ma.id,orientation:ma.orientation||"normal",top:Number(ma.top||0),left:Number(ma.left||0)});
  }
  groups.push({id:a.id||uuid(),name:a.Name||"Group",arrangement:a.Arrangement||"None",members});
 }
 return {
  id:pAttrs.id||"",
  name:pAttrs.Name||"Preview",
  revision:parseInt(pAttrs.Revision||"0",10)||0,
  props,
  groups
 };
}

function parseTimingGrids(xml){
 const start=xml.indexOf("<TimingGrids");
 if(start<0)return [{name:"Fixed 0.05s",kind:"fixed",spacingCs:5,marks:[]}];
 const end=xml.indexOf("</TimingGrids>",start);
 if(end<0)return [{name:"Fixed 0.05s",kind:"fixed",spacingCs:5,marks:[]}];
 const chunk=xml.slice(start,end+14);
 const grids=[];
 const fixedRe=/<TimingGridFixed\b([^>]*)\/>/g;
 let m;
 while((m=fixedRe.exec(chunk))){
  const a=parseAttrs(m[1]);
  grids.push({name:a.name||"Fixed",kind:"fixed",spacingCs:Math.max(1,parseInt(a.spacing||"5",10)||5),marks:[]});
 }
 const freeRe=/<TimingGridFree\b([^>]*)>([\s\S]*?)<\/TimingGridFree>/g;
 while((m=freeRe.exec(chunk))){
  const a=parseAttrs(m[1]);
  const marks=[];
  const tRe=/centisecond="(\d+)"/g;
  let tm;
  while((tm=tRe.exec(m[2])))marks.push(parseInt(tm[1],10));
  marks.sort((x,y)=>x-y);
  grids.push({name:a.name||"Freeform",kind:"free",spacingCs:0,marks});
 }
 return grids.length?grids:[{name:"Fixed 0.05s",kind:"fixed",spacingCs:5,marks:[]}];
}

function parseSuperstarMorphs(block){
 const morphs=[];
 const re=/<morph\b([^>]*)>([\s\S]*?)<\/morph>/g;
 let m;
 while((m=re.exec(block))){
  const ma=parseAttrs(m[1]);
  const body=m[2];
  const s1m=body.match(/<state1\b([^>]*)\/>/);
  const s2m=body.match(/<state2\b([^>]*)\/>/);
  const rm=body.match(/<ramp\b([^>]*)\/>/);
  if(!s1m||!s2m)continue;
  const s1=parseAttrs(s1m[1]), s2=parseAttrs(s2m[1]), rp=rm?parseAttrs(rm[1]):{};
  morphs.push({
   layer:parseInt(ma.layer||"0",10)||0,
   t1:parseInt(s1.time||"0",10)||0,
   t2:parseInt(s2.time||"0",10)||0,
   x1a:parseFloat(s1.x1||"0"),y1a:parseFloat(s1.y1||"0"),x1b:parseFloat(s1.x2||"0"),y1b:parseFloat(s1.y2||"0"),
   x2a:parseFloat(s2.x1||"0"),y2a:parseFloat(s2.y1||"0"),x2b:parseFloat(s2.x2||"0"),y2b:parseFloat(s2.y2||"0"),
   r:Math.round((parseInt(s1.red||"100",10)||0)*2.55),
   g:Math.round((parseInt(s1.green||"100",10)||0)*2.55),
   b:Math.round((parseInt(s1.blue||"100",10)||0)*2.55),
   r2:Math.round((parseInt(s2.red||s1.red||"100",10)||0)*2.55),
   g2:Math.round((parseInt(s2.green||s1.green||"100",10)||0)*2.55),
   b2:Math.round((parseInt(s2.blue||s1.blue||"100",10)||0)*2.55),
   tailCs:Math.max(1,parseInt(rp.timeExt||"15",10)||15),
   tr1:Math.round((parseInt(rp.red1||"0",10)||0)*2.55),
   tg1:Math.round((parseInt(rp.green1||"0",10)||0)*2.55),
   tb1:Math.round((parseInt(rp.blue1||"0",10)||0)*2.55),
   tr2:Math.round((parseInt(rp.red2||"0",10)||0)*2.55),
   tg2:Math.round((parseInt(rp.green2||"0",10)||0)*2.55),
   tb2:Math.round((parseInt(rp.blue2||"0",10)||0)*2.55)
  });
 }
 morphs.sort((a,b)=>a.t1-b.t1);
 return morphs;
}

// Fast linear scanner for <channel> effects — avoids catastrophic backtracking on 30MB XML.
function parseChannelBlock(block){
 const starts=[], ends=[], sVals=[], eVals=[], kinds=[];
 const re=/<effect\s+([^>]+?)\/>/g;
 let m;
 while((m=re.exec(block))){
  const s=m[1];
  const sc=s.match(/startCentisecond="(\d+)"/);
  const ec=s.match(/endCentisecond="(\d+)"/);
  if(!sc||!ec)continue;
  const iv=s.match(/\bintensity="(-?\d+)"/);
  let sv, ev;
  if(iv){sv=ev=parseInt(iv[1],10)}
  else{
   const si=s.match(/startIntensity="(-?\d+)"/);
   const ei=s.match(/endIntensity="(-?\d+)"/);
   sv=si?parseInt(si[1],10):100;
   ev=ei?parseInt(ei[1],10):sv;
  }
  const st=s.match(/settings="([^"]+)"/);
  const k=st?.[1]==="SHIMMER"?FX_SHIMMER:st?.[1]==="TWINKLE"?FX_TWINKLE:FX_INTENSITY;
  starts.push(parseInt(sc[1],10));
  ends.push(parseInt(ec[1],10));
  sVals.push(sv);
  eVals.push(ev);
  kinds.push(k);
 }
 return {
  count:starts.length,
  starts:Int32Array.from(starts),
  ends:Int32Array.from(ends),
  sVals:Int32Array.from(sVals),
  eVals:Int32Array.from(eVals),
  kinds:Uint8Array.from(kinds)
 };
}

function parseTrackEffects(block){
 const effects=[];
 const re=/<effect\s+([^>]+?)\/>/g;
 let m;
 while((m=re.exec(block))){
  const a=parseAttrs(m[1]);
  const startCs=parseInt(a.startCentisecond||"0",10);
  const endCs=parseInt(a.endCentisecond||"0",10);
  if(endCs<=startCs)continue;
  const hasInt=a.intensity!==undefined;
  const startIntensity=hasInt?parseInt(a.intensity,10):parseInt(a.startIntensity??"100",10);
  const endIntensity=hasInt?startIntensity:parseInt(a.endIntensity??String(startIntensity),10);
  effects.push({startCs,endCs,startIntensity,endIntensity,settings:a.settings||""});
 }
 effects.sort((a,b)=>a.startCs-b.startCs);
 return effects;
}

function parseSequencePropsSection(xml){
 const start=xml.indexOf("<SequenceProps");
 if(start<0)return new Map();
 const end=xml.indexOf("</SequenceProps>",start);
 if(end<0)return new Map();
 const seqProps=new Map();
 let pos=start;
 while(pos<end){
  const open=xml.indexOf("<SeqProp ",pos);
  if(open<0||open>=end)break;
  const tagEnd=xml.indexOf(">",open);
  if(tagEnd<0||tagEnd>=end)break;
  const selfClosing=xml[tagEnd-1]==="/";
  const header=parseAttrs(xml.slice(open+9,selfClosing?tagEnd-1:tagEnd));
  let body="";
  if(selfClosing){
   pos=tagEnd+1;
  }else{
   const close=xml.indexOf("</SeqProp>",tagEnd);
   if(close<0||close>end)break;
   body=xml.slice(tagEnd+1,close);
   pos=close+10;
  }
  const propData={
   id:header.id||"",
   name:header.name||"",
   enablePixelChannels:header.EnablePixelChannels==="1",
   overlayMotionRows:header.OverlayMotionRows==="1",
   tracks:[],
   channels:[],
   superstarMorphs:[]
  };
  // Parse <track> blocks (motion effects & optional <superstar>).
  let tPos=0;
  while(tPos<body.length){
   const tOpen=body.indexOf("<track ",tPos);
   if(tOpen<0)break;
   const tEnd=body.indexOf(">",tOpen);
   if(tEnd<0)break;
   const tSelf=body[tEnd-1]==="/";
   const tAttrs=parseAttrs(body.slice(tOpen+7,tSelf?tEnd-1:tEnd));
   let tBody="";
   if(tSelf){tPos=tEnd+1}
   else{
    const tClose=body.indexOf("</track>",tEnd);
    if(tClose<0)break;
    tBody=body.slice(tEnd+1,tClose);
    tPos=tClose+8;
   }
   const ssStart=tBody.indexOf("<superstar");
   let effectsXml=tBody;
   if(ssStart>=0){
    const ssEnd=tBody.indexOf("</superstar>",ssStart);
    if(ssEnd>=0){
     const ssBlock=tBody.slice(ssStart,ssEnd+12);
     if(ssBlock.includes("<morph "))propData.superstarMorphs.push(...parseSuperstarMorphs(ssBlock));
     effectsXml=tBody.slice(0,ssStart)+tBody.slice(ssEnd+12);
    }
   }
   propData.tracks.push({
    id:tAttrs.id||uuid(),
    name:tAttrs.name||"Effects 01",
    effects:parseTrackEffects(effectsXml)
   });
  }
  // Parse <channel> blocks.
  let cPos=0;
  while(cPos<body.length){
   const cOpen=body.indexOf("<channel ",cPos);
   if(cOpen<0)break;
   const cEnd=body.indexOf(">",cOpen);
   if(cEnd<0)break;
   const cSelf=body[cEnd-1]==="/";
   const cAttrs=parseAttrs(body.slice(cOpen+9,cSelf?cEnd-1:cEnd));
   let cBody="";
   if(cSelf){cPos=cEnd+1}
   else{
    const cClose=body.indexOf("</channel>",cEnd);
    if(cClose<0)break;
    cBody=body.slice(cEnd+1,cClose);
    cPos=cClose+10;
   }
   propData.channels.push({
    row:parseInt(cAttrs.row||"0",10)||0,
    col:parseInt(cAttrs.col||"0",10)||0,
    color:parseInt(cAttrs.color||"0",10)||0,
    effects:parseChannelBlock(cBody)
   });
  }
  if(propData.id)seqProps.set(propData.id,propData);
 }
 return seqProps;
}

// Legacy S4 .lms/.las parser normalized to the exact same sequence model.
function parseLegacyLms(xml,fileName){
 const seqOpen=xml.indexOf("<sequence");
 const seqEnd=xml.indexOf(">",seqOpen);
 const root=parseAttrs(xml.slice(seqOpen+9,seqEnd));
 const props=[];
 const seqProps=new Map();
 let maxCs=0;
 const chRe=/<channel\b([^>]*)>([\s\S]*?)<\/channel>/g;
 let m;
 while((m=chRe.exec(xml))){
  const a=parseAttrs(m[1]);
  const body=m[2];
  const unitHex=a.unit?hex(parseInt(a.unit,10)||1):"01";
  const circuit=parseInt(a.circuit||"1",10)||1;
  const network=a.network||"Regular";
  const pid="s4-"+(a.savedIndex??props.length);
  const effects=[];
  const eRe=/<effect\b([^>]*)\/>/g;
  let em;
  while((em=eRe.exec(body))){
   const ea=parseAttrs(em[1]);
   const sc=parseInt(ea.startCentisecond||"0",10);
   const ec=parseInt(ea.endCentisecond||"0",10);
   if(ec>maxCs)maxCs=ec;
   const sv=ea.intensity!==undefined?parseInt(ea.intensity,10):parseInt(ea.startIntensity||"100",10);
   const ev=ea.intensity!==undefined?sv:parseInt(ea.endIntensity||String(sv),10);
   const t=(ea.type||"intensity").toLowerCase();
   const kind=t==="shimmer"?FX_SHIMMER:t==="twinkle"?FX_TWINKLE:FX_INTENSITY;
   effects.push({startCs:sc,endCs:ec,startVal:sv,endVal:ev,kind});
  }
  effects.sort((x,y)=>x.startCs-y.startCs);
  props.push({
   id:pid,name:a.name||`Unit ${unitHex} Ch ${circuit}`,
   deviceType:a.deviceType||"LOR",stringType:"Traditional",
   traditionalType:"Channel",traditionalColors:"White",customBulbColor:"",
   rgbOrder:"RGB",maxChannels:16,separateIds:false,parm1:1,parm2:1,
   pixelCount:1,isRgb:false,
   channelGrid:`${network},${unitHex},${circuit},${circuit},0,White`,
   channels:[{deviceType:a.deviceType||"LOR",network,unit:unitHex,startCh:circuit,endCh:circuit,reversed:false,extra:0,color:"White"}],
   shapeName:"",points:[],defaultColor:"#ffd394"
  });
  seqProps.set(pid,{id:pid,name:a.name||pid,enablePixelChannels:false,overlayMotionRows:false,tracks:[],channels:[{row:0,col:0,color:0,effects:packEffects(effects)}],superstarMorphs:[]});
 }
 const totalCs=parseInt(root.totalCentiseconds||"0",10)||maxCs||6000;
 return {
  id:uuid(),
  fileName:basename(fileName),
  name:basename(fileName).replace(/\.(lms|las)$/i,""),
  format:"s4",
  appVersion:root.saveFileVersion||"S4",
  author:root.author||"",
  musicFilename:root.musicFilename||"",
  audioName:basename(root.musicFilename||""),
  totalCentiseconds:totalCs,
  preview:{id:"s4-preview",name:"Legacy S4",revision:1,props,groups:[]},
  timingGrids:[{name:"Fixed 0.05s",kind:"fixed",spacingCs:5,marks:[]}],
  seqProps
 };
}

export function parseLoredit(xmlText,fileName="Sequence.loredit"){
 const xml=String(xmlText||"");
 const seqOpen=xml.indexOf("<sequence");
 if(seqOpen<0)throw new Error("Not a Light-O-Rama sequence XML file.");
 const seqEnd=xml.indexOf(">",seqOpen);
 const root=parseAttrs(xml.slice(seqOpen+9,seqEnd));
 // Detect legacy S4 .lms/.las (has <channels> at top level, no <PreviewClass>).
 if(!xml.includes("<PreviewClass")&&xml.includes("<channels>")){
  return parseLegacyLms(xml,fileName);
 }
 const preview=parsePreviewSection(xml);
 const timingGrids=parseTimingGrids(xml);
 const seqProps=parseSequencePropsSection(xml);
 return {
  id:root.id||uuid(),
  fileName:basename(fileName),
  name:basename(fileName).replace(/\.loredit$/i,""),
  format:"s6",
  appVersion:root.AppVersion||"6.3.0.10",
  author:root.author||"",
  musicFilename:root.musicFilename||"",
  audioName:basename(root.musicFilename||""),
  totalCentiseconds:parseInt(root.totalCentiseconds||"0",10)||6000,
  preview,
  timingGrids,
  seqProps
 };
}

// ---------- LOR S6 (.loredit) XML Serializer ----------
export function serializeLoredit(seq){
 const lines=[
  '<?xml version="1.0" encoding="utf-8"?>',
  `<sequence saveFileVersion="15" AppVersion="${escapeXml(seq.appVersion||"6.3.0.10")}" id="${escapeXml(seq.id||uuid())}" totalCentiseconds="${Math.round(seq.totalCentiseconds||6000)}"${seq.musicFilename?` musicFilename="${escapeXml(seq.musicFilename)}"`:""} author="${escapeXml(seq.author||"Lampey Lights")}">`
 ];
 const pv=seq.preview||{id:uuid(),name:"Lampey Preview",revision:1,props:[],groups:[]};
 lines.push(`  <PreviewClass id="${escapeXml(pv.id||uuid())}" BackgroundFile="" Brightness="2" Revision="${pv.revision||1}" Name="${escapeXml(pv.name||"Preview")}">`);
 for(const p of pv.props||[]){
  lines.push(`    <PropClass id="${escapeXml(p.id)}" BulbShape="${escapeXml(p.bulbShape||"Square")}" PreviewBulbSize="${p.bulbSize||3}" ChannelGrid="${escapeXml(p.channelGrid)}" DeviceType="${escapeXml(p.deviceType||"LOR")}" MaxChannels="${p.maxChannels||16}" RgbOrder="${escapeXml((p.rgbOrder||"RGB")+" order")}" StringType="${escapeXml(p.stringType||"Traditional")}" TraditionalColors="${escapeXml(p.traditionalColors||"White")}" TraditionalType="${escapeXml(p.traditionalType||"Multicolor_string_1_ch")}" Name="${escapeXml(p.name)}" Parm1="${p.parm1||1}" Parm2="${p.parm2||1}"${p.parm3?` Parm3="${p.parm3}"`:""}>`);
  if(p.shapeBox){
   lines.push(`      <shape ShapeName="${escapeXml(p.shapeName||"Arch")}" OffsetX="${p.shapeBox.ox}" OffsetY="${p.shapeBox.oy}" ScaleX="${p.shapeBox.sx}" ScaleY="${p.shapeBox.sy}" Radians="${p.shapeBox.rad||0}" />`);
  }else if(p.points?.length){
   lines.push(`      <shape ShapeName="${escapeXml(p.shapeName||"Lines-Connected")}">`);
   for(const [x,y] of p.points)lines.push(`        <point x="${x}" y="${y}" />`);
   lines.push("      </shape>");
  }
  lines.push("    </PropClass>");
 }
 for(const g of pv.groups||[]){
  if(!g.members?.length){lines.push(`    <PropGroup id="${escapeXml(g.id)}" Arrangement="${escapeXml(g.arrangement||"None")}" Name="${escapeXml(g.name)}" />`);continue}
  lines.push(`    <PropGroup id="${escapeXml(g.id)}" Arrangement="${escapeXml(g.arrangement||"None")}" Name="${escapeXml(g.name)}">`);
  for(const m of g.members)lines.push(`      <member id="${escapeXml(m.id)}" orientation="${escapeXml(m.orientation||"normal")}" top="${m.top||0}" left="${m.left||0}" />`);
  lines.push("    </PropGroup>");
 }
 lines.push("  </PreviewClass>");
 lines.push("  <TimingGrids>");
 for(const g of seq.timingGrids||[]){
  if(g.kind==="fixed")lines.push(`    <TimingGridFixed name="${escapeXml(g.name)}" spacing="${g.spacingCs||5}" />`);
  else{
   lines.push(`    <TimingGridFree name="${escapeXml(g.name)}">`);
   for(const cs of g.marks||[])lines.push(`      <timing centisecond="${cs}" />`);
   lines.push("    </TimingGridFree>");
  }
 }
 lines.push("  </TimingGrids>");
 lines.push("  <SequenceProps>");
 for(const sp of (seq.seqProps instanceof Map?seq.seqProps.values():Object.values(seq.seqProps||{}))){
  lines.push(`    <SeqProp id="${escapeXml(sp.id)}" name="${escapeXml(sp.name)}" EnablePixelChannels="${sp.enablePixelChannels?1:0}" OverlayMotionRows="${sp.overlayMotionRows?1:0}">`);
  for(let ti=0;ti<(sp.tracks?.length||0);ti++){
   const tr=sp.tracks[ti];
   const hasSs=ti===0&&sp.superstarMorphs?.length>0;
   if(!tr.effects?.length&&!hasSs){lines.push(`      <track id="${escapeXml(tr.id)}" name="${escapeXml(tr.name)}" />`);continue}
   lines.push(`      <track id="${escapeXml(tr.id)}" name="${escapeXml(tr.name)}">`);
   if(hasSs){
    lines.push(`        <superstar startCentisecond="0" endCentisecond="${Math.round(seq.totalCentiseconds||6000)}" intensity="100">`);
    for(const m of sp.superstarMorphs){
     lines.push(`          <morph layer="${m.layer||0}"><state1 time="${m.t1}" x1="${m.x1a}" y1="${m.y1a}" x2="${m.x1b}" y2="${m.y1b}" red="${Math.round(m.r/2.55)}" green="${Math.round(m.g/2.55)}" blue="${Math.round(m.b/2.55)}" /><state2 time="${m.t2}" x1="${m.x2a}" y1="${m.y2a}" x2="${m.x2b}" y2="${m.y2b}" red="${Math.round(m.r2/2.55)}" green="${Math.round(m.g2/2.55)}" blue="${Math.round(m.b2/2.55)}" /><ramp timeExt="${m.tailCs}" red1="${Math.round(m.tr1/2.55)}" green1="${Math.round(m.tg1/2.55)}" blue1="${Math.round(m.tb1/2.55)}" red2="${Math.round(m.tr2/2.55)}" green2="${Math.round(m.tg2/2.55)}" blue2="${Math.round(m.tb2/2.55)}" /></morph>`);
    }
    lines.push("        </superstar>");
   }
   for(const e of tr.effects||[]){
    const intAttr=e.startIntensity===e.endIntensity?`intensity="${e.startIntensity}"`:`startIntensity="${e.startIntensity}" endIntensity="${e.endIntensity}"`;
    lines.push(`        <effect startCentisecond="${e.startCs}" endCentisecond="${e.endCs}" ${intAttr} settings="${escapeXml(e.settings)}" />`);
   }
   lines.push("      </track>");
  }
  for(const ch of sp.channels||[]){
   const fx=ch.effects;
   if(!fx||!fx.count){lines.push(`      <channel row="${ch.row}" col="${ch.col}" color="${ch.color}" />`);continue}
   lines.push(`      <channel row="${ch.row}" col="${ch.col}" color="${ch.color}">`);
   for(let i=0;i<fx.count;i++){
    const s=fx.starts[i], en=fx.ends[i], sv=fx.sVals[i], ev=fx.eVals[i];
    const set=fx.kinds[i]===FX_SHIMMER?"SHIMMER":fx.kinds[i]===FX_TWINKLE?"TWINKLE":"INTENSITY";
    const intAttr=sv===ev?`intensity="${sv}"`:`startIntensity="${sv}" endIntensity="${ev}"`;
    lines.push(`        <effect startCentisecond="${s}" endCentisecond="${en}" ${intAttr} settings="${set}" />`);
   }
   lines.push("      </channel>");
  }
  lines.push("    </SeqProp>");
 }
 lines.push("  </SequenceProps>");
 lines.push("</sequence>");
 return lines.join("\n");
}

// ---------- High-level Show Backup (.zip) Loader ----------
export async function loadLorZip(arrayBuffer,zipName="LOR Show.zip",onProgress){
 const entries=await unzipBuffer(arrayBuffer);
 const decoder=new TextDecoder("utf-8");
 let show=null;
 const sequences=[];
 const audioBlobs=new Map(); // lowerCaseBasename -> {name, bytes, mime}
 const loreditEntries=[];
 for(const [path,bytes] of entries){
  const lower=path.toLowerCase();
  const base=basename(path);
  if(lower.endsWith(".lss")&&!show){
   show=parseLss(decoder.decode(bytes),base);
  }else if(lower.endsWith(".loredit")||lower.endsWith(".lms")||lower.endsWith(".las")){
   loreditEntries.push({path,base,bytes});
  }else if(/\.(mp3|wav|ogg|m4a)$/.test(lower)){
   const mime=lower.endsWith(".wav")?"audio/wav":lower.endsWith(".ogg")?"audio/ogg":"audio/mpeg";
   audioBlobs.set(base.toLowerCase(),{name:base,bytes,mime});
  }
 }
 for(let i=0;i<loreditEntries.length;i++){
  const item=loreditEntries[i];
  onProgress?.({step:"parse",index:i,total:loreditEntries.length,name:item.base});
  const xml=decoder.decode(item.bytes);
  const seq=parseLoredit(xml,item.base);
  sequences.push(seq);
 }
 if(!show){
  show={
   name:basename(zipName).replace(/\.zip$/i,"")||"LOR Show",
   fileName:"Show.lss",
   format:"s6",
   sections:{startup:[],background:[],musical:sequences.map(s=>({path:s.fileName,name:s.fileName})),animation:[],shutdown:[]}
  };
 }
 return {show,sequences,audioBlobs};
}

// ---------- Import LOR Preview into Lampey Lights Design ----------
// Non-destructively adds missing LOR networks, controllers (auto-detecting CTB16PC/CF50D/Pixie),
// and unplaced fixtures so they immediately bind to the 3D scene & Patch/Matrix views.
export function importPreviewToDesign(preview,design){
 const networks=[...design.networks];
 const devices=[...design.devices];
 const fixtures=[...design.fixtures];
 const netByName=new Map(networks.map(n=>[n.name.toLowerCase(),n]));

 // Collect all units per network from preview props.
 const unitMeta=new Map(); // "netLower|UNIT" -> {network, unit, maxCh, isPixel, isFlood, props:[]}
 for(const p of preview.props||[]){
  for(const row of p.channels||[]){
   if(row.deviceType!=="LOR")continue;
   const key=row.network.toLowerCase()+"|"+row.unit;
   if(!unitMeta.has(key))unitMeta.set(key,{network:row.network,unit:row.unit,maxCh:0,isPixel:false,isFlood:false,props:[]});
   const m=unitMeta.get(key);
   m.maxCh=Math.max(m.maxCh,row.endCh);
   if(p.stringType==="RGB")m.isPixel=true;
   if(p.stringType==="DumbRGB"&&p.maxChannels===5)m.isFlood=true;
   if(!m.props.includes(p))m.props.push(p);
  }
 }

 // Ensure networks exist (mark networks with pixel units as ELOR 500k, traditional-only as LOR 115.2k).
 const netHasPixels=new Set();
 for(const m of unitMeta.values())if(m.isPixel)netHasPixels.add(m.network.toLowerCase());
 let addedNets=0, addedDevices=0, addedFixtures=0;

 for(const m of unitMeta.values()){
  const lk=m.network.toLowerCase();
  if(!netByName.has(lk)){
   const elor=netHasPixels.has(lk);
   const n={...defaultNet(),id:uuid(),name:m.network,protocol:elor?"elor":"lor",source:elor?"USB485-HS":"USB485",speed:elor?500000:115200};
   networks.push(n);netByName.set(lk,n);addedNets++;
  }
 }

 // Group contiguous pixel units (e.g. 05..0C -> Pixie8, 55..58 -> Pixie4) into multi-port Pixie controllers.
 const existingUnitKey=new Map();
 for(const d of devices){
  const n=networks.find(x=>x.id===d.net);
  if(!n||!isSerial(n))continue;
  const m=profile(d);
  const first=parseInt(d.unit,16);
  const count=m?.kind==="pixel"?m.ports:1;
  for(let k=0;k<count;k++)existingUnitKey.set(n.name.toLowerCase()+"|"+hex(first+k),{device:d,port:k+1});
 }

 // Group pixel units per network into contiguous runs of 2/4/8/16.
 const pixelUnitsByNet=new Map();
 for(const m of unitMeta.values()){
  const key=m.network.toLowerCase()+"|"+m.unit;
  if(existingUnitKey.has(key))continue;
  if(m.isPixel){
   const arr=pixelUnitsByNet.get(m.network.toLowerCase())||[];
   arr.push(m);pixelUnitsByNet.set(m.network.toLowerCase(),arr);
  }else{
   const n=netByName.get(m.network.toLowerCase());
   const model=m.isFlood?"cf50":m.maxCh<=8?"ac8":"ac16";
   const name=m.isFlood?`Flood ${m.unit}`:`LOR Box ${m.unit}`;
   const d={...defaultDevice(n.id),id:uuid(),name,model,unit:m.unit,notes:`Imported from ${preview.name}`};
   devices.push(d);addedDevices++;
   existingUnitKey.set(key,{device:d,port:1});
  }
 }

 for(const [netLower,list] of pixelUnitsByNet){
  list.sort((a,b)=>parseInt(a.unit,16)-parseInt(b.unit,16));
  const n=netByName.get(netLower);
  let i=0;
  while(i<list.length){
   let j=i+1;
   while(j<list.length&&parseInt(list[j].unit,16)===parseInt(list[j-1].unit,16)+1&&j-i<16)j++;
   const runLen=j-i;
   const ports=runLen<=2?2:runLen<=4?4:runLen<=8?8:16;
   const first=list[i];
   const d={...defaultDevice(n.id),id:uuid(),name:`Pixie${ports} (${first.unit}–${list[j-1].unit})`,model:"pixie"+ports,unit:first.unit,pixelLimit:170,notes:`Imported from ${preview.name}`};
   devices.push(d);addedDevices++;
   for(let k=0;k<runLen;k++)existingUnitKey.set(netLower+"|"+list[i+k].unit,{device:d,port:k+1});
   i=j;
  }
 }

 // Match existing fixtures by (network, unit, startCh) or add new unplaced fixtures (up to schema 300 cap).
 const existingAddrs=new Set();
 for(const f of fixtures){
  const d=devices.find(x=>x.id===f.device);
  const n=d&&networks.find(x=>x.id===d.net);
  if(!d||!n||!isSerial(n))continue;
  const isPx=profile(d)?.kind==="pixel";
  const uid=hex(parseInt(d.unit,16)+(isPx?f.port-1:0));
  const ch=isPx?(f.offset-1)*3+1:f.port;
  existingAddrs.add(`${n.name.toLowerCase()}|${uid}|${ch}`);
 }

 for(const p of preview.props||[]){
  if(fixtures.length>=300)break;
  const firstRow=p.channels?.[0];
  if(!firstRow||firstRow.deviceType!=="LOR")continue;
  // Skip CF50D strobe helper props (channels 4 & 5); the RGB flood already represents the fixture.
  if(p.maxChannels===5&&p.stringType==="Traditional"&&firstRow.startCh>=4)continue;
  const addrKey=`${firstRow.network.toLowerCase()}|${firstRow.unit}|${firstRow.startCh}`;
  if(existingAddrs.has(addrKey))continue;
  const slot=existingUnitKey.get(`${firstRow.network.toLowerCase()}|${firstRow.unit}`);
  if(!slot)continue;
  const isPx=p.stringType==="RGB";
  const isFlood=p.stringType==="DumbRGB"&&p.maxChannels===5;
  const fx={
   ...defaultFixture(),
   id:uuid(),
   name:p.name.slice(0,160),
   zone:firstRow.network,
   type:isPx?"pixel":isFlood?"rgb":"ac",
   shape:isFlood?"flood":/tree/i.test(p.name)?"tree":/arch/i.test(p.name)?"arch":/wreath/i.test(p.name)?"wreath":/star/i.test(p.name)?"star":"run",
   mount:"",
   points:[],
   color:p.defaultColor,
   count:isPx?Math.min(2048,p.pixelCount):isFlood?1:50,
   device:slot.device.id,
   port:isPx?slot.port:firstRow.startCh,
   offset:isPx?Math.floor((firstRow.startCh-1)/3)+1:1,
   reference:`${firstRow.network} ${firstRow.unit} Ch ${firstRow.startCh}`,
   state:"Planned",
   notes:`LOR prop ${p.id}`
  };
  fixtures.push(fx);
  existingAddrs.add(addrKey);
  addedFixtures++;
 }
 return {design:{...design,networks,devices,fixtures},addedNets,addedDevices,addedFixtures};
}

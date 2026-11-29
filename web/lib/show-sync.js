// Browser client for the shared Light-O-Rama show stored through /api/shows.
// Sequences are serialised (Maps and typed arrays included), gzipped and stored by SHA-256,
// so unchanged sequences and audio are never uploaded or downloaded twice.
import {partBytes,partCount} from "./show-share.js";
import {getCachedBlob,putCachedBlob} from "./show-store.js";

const api="/api/shows";
const typed={Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array};

export function toBase64(bytes){
 let s="";for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));
 return btoa(s);
}
export function fromBase64(text){
 const s=atob(text),out=new Uint8Array(s.length);for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i);return out;
}

// JSON that keeps Maps, Sets and typed arrays.
export function encodeValue(value){
 return JSON.stringify(value,(k,v)=>{
  if(v instanceof Map)return {$map:[...v.entries()]};
  if(v instanceof Set)return {$set:[...v]};
  if(ArrayBuffer.isView(v)&&typed[v.constructor.name])return {$typed:v.constructor.name,b:toBase64(new Uint8Array(v.buffer,v.byteOffset,v.byteLength))};
  return v;
 });
}
export function decodeValue(text){
 return JSON.parse(text,(k,v)=>{
  if(v&&typeof v==="object"&&!Array.isArray(v)){
   if(Array.isArray(v.$map))return new Map(v.$map);
   if(Array.isArray(v.$set))return new Set(v.$set);
   if(typeof v.$typed==="string"&&typed[v.$typed]&&typeof v.b==="string")return new typed[v.$typed](fromBase64(v.b).buffer);
  }
  return v;
 });
}

const streamBytes=async stream=>new Uint8Array(await new Response(stream).arrayBuffer());
const canZip=()=>typeof CompressionStream!=="undefined";
const gzip=bytes=>streamBytes(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip")));
const gunzip=bytes=>streamBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")));
export async function sha256(bytes){
 const d=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
 return [...d].map(b=>b.toString(16).padStart(2,"0")).join("");
}

// Stored form of each sequence or audio object, remembered so edits only re-hash what changed.
const stored=new WeakMap();
async function sequenceFile(seq){
 if(stored.has(seq))return stored.get(seq);
 const text=new TextEncoder().encode(encodeValue(seq)),zip=canZip();
 const bytes=zip?await gzip(text):text;
 const file={fileName:seq.fileName,enc:zip?"json.gz":"json",hash:await sha256(bytes),size:bytes.length,parts:partCount(bytes.length),bytes};
 stored.set(seq,file);return file;
}
async function audioFile(key,item){
 if(stored.has(item))return {...stored.get(item),key};
 const file={key,name:item.name,mime:item.mime||"audio/mpeg",hash:await sha256(item.bytes),size:item.bytes.length,parts:partCount(item.bytes.length),bytes:item.bytes};
 stored.set(item,file);return file;
}
const strip=({bytes,...entry})=>{void bytes;return entry};

export function buildManifest(show,seqFiles,audioFiles){
 return {name:show?.name||"Show",show:show?encodeValue(show):undefined,sequences:seqFiles.map(strip),audio:audioFiles.map(strip)};
}

async function call(url,init){
 const res=await fetch(url,{cache:"no-store",...init});
 const data=await res.json().catch(()=>({}));
 return {ok:res.ok,status:res.status,data};
}

/** The shared show's version and manifest: {version, showId, name, cleared, manifest}. */
export async function fetchShared(project,{headOnly=false}={}){
 const r=await call(api+"?project="+encodeURIComponent(project)+(headOnly?"&head=1":""));
 if(!r.ok)throw new Error(r.data.error||"Could not reach the shared show");
 return r.data;
}

/**
 * Upload any missing files, then store the manifest. Returns {version, showId, manifest}
 * or {conflict} when someone else changed the shared show first (unless `force`).
 */
export async function publishShared(project,{show,sequences,audioBlobs},{baseVersion,showId,force=false,onProgress}={}){
 const seqFiles=[];for(const s of sequences)seqFiles.push(await sequenceFile(s));
 const audioFiles=[];for(const [key,item] of audioBlobs)audioFiles.push(await audioFile(key,item));
 const files=[...seqFiles,...audioFiles];
 const have=(await call(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({hashes:[...new Set(files.map(f=>f.hash))]})})).data.have||{};
 const jobs=[],seen=new Set();
 for(const f of files){
  if(seen.has(f.hash))continue;seen.add(f.hash);
  const got=new Set(have[f.hash]||[]);
  for(let part=0;part<f.parts;part++)if(!got.has(part))jobs.push({f,part});
 }
 const total=jobs.reduce((n,j)=>n+Math.min(partBytes,j.f.size-j.part*partBytes),0)||1;let sent=0;
 // A few parts at a time keeps large audio moving without flooding the Worker.
 const queue=[...jobs];
 await Promise.all(Array.from({length:Math.min(3,queue.length)},async()=>{
  for(let job=queue.shift();job;job=queue.shift()){
   const {f,part}=job,slice=f.bytes.subarray(part*partBytes,Math.min(f.size,(part+1)*partBytes));
   const r=await call(`${api}?blob=${f.hash}&part=${part}&parts=${f.parts}`,{method:"PUT",headers:{"Content-Type":"text/plain"},body:toBase64(slice)});
   if(!r.ok)throw new Error(r.data.error||"Upload failed");
   sent+=slice.length;onProgress?.(sent/total);
  }
 }));
 for(const f of files)putCachedBlob(f.hash,f.bytes);
 const manifest=buildManifest(show,seqFiles,audioFiles);
 const r=await call(api+"?project="+encodeURIComponent(project),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({manifest,showId,baseVersion,force})});
 if(r.status===409&&r.data.version!==undefined)return {conflict:r.data};
 if(!r.ok)throw new Error(r.data.error||"Could not save the shared show");
 return {version:r.data.version,showId,manifest};
}

export async function clearShared(project){
 const r=await call(api+"?project="+encodeURIComponent(project),{method:"DELETE"});
 if(!r.ok)throw new Error(r.data.error||"Could not clear the shared show");
 return r.data;
}

async function fileBytes(entry){
 const cached=await getCachedBlob(entry.hash);
 if(cached)return cached;
 const out=new Uint8Array(entry.size);
 for(let part=0;part<entry.parts;part++){
  const res=await fetch(`${api}?blob=${entry.hash}&part=${part}`);
  if(!res.ok)throw new Error("A show file is missing. Try reloading.");
  out.set(fromBase64(await res.text()),part*partBytes);
 }
 if(await sha256(out)!==entry.hash)throw new Error("A show file did not download correctly.");
 putCachedBlob(entry.hash,out);
 return out;
}

/**
 * Rebuild {show, sequences, audioBlobs} from a manifest. `known` maps hashes to objects
 * already in memory so a small edit elsewhere only fetches the changed sequence.
 */
export async function loadShared(manifest,{known=new Map(),onProgress}={}){
 const entries=[...manifest.sequences,...manifest.audio],total=entries.reduce((n,e)=>n+e.size,0)||1;let done=0;
 const tick=e=>{done+=e.size;onProgress?.(done/total)};
 const sequences=[];
 for(const e of manifest.sequences){
  let seq=known.get(e.hash);
  if(!seq){
   const bytes=await fileBytes(e);
   seq=decodeValue(new TextDecoder().decode(e.enc==="json.gz"?await gunzip(bytes):bytes));
   stored.set(seq,{...e,bytes});
  }
  sequences.push(seq);tick(e);
 }
 const audioBlobs=new Map();
 for(const e of manifest.audio){
  let item=known.get(e.hash);
  if(!item){const bytes=await fileBytes(e);item={name:e.name,mime:e.mime,bytes};stored.set(item,{...e,bytes})}
  audioBlobs.set(e.key,item);tick(e);
 }
 return {show:manifest.show?decodeValue(manifest.show):null,sequences,audioBlobs};
}

// Hash → in-memory object for everything currently loaded, for loadShared's `known`.
export function knownFiles(sequences,audioBlobs){
 const map=new Map();
 for(const s of sequences){const f=stored.get(s);if(f)map.set(f.hash,s)}
 for(const a of audioBlobs.values()){const f=stored.get(a);if(f)map.set(f.hash,a)}
 return map;
}

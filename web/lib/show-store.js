// Local IndexedDB storage for imported Light-O-Rama shows, sequences, and audio tracks.
// Keeps multi-megabyte .loredit / .mp3 assets out of D1's 900 KB design document limit.

const DB_NAME="lampey.lor.shows.v1";
const DB_VERSION=2;
const STORE_SHOWS="shows";
const STORE_SEQS="sequences";
const STORE_AUDIO="audio";
// Shared-show files by content hash, and the last shared manifest per project.
const STORE_BLOBS="blobs";

function openDb(){
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==="undefined"){reject(new Error("IndexedDB unavailable"));return}
  const req=indexedDB.open(DB_NAME,DB_VERSION);
  req.onupgradeneeded=()=>{
   const db=req.result;
   if(!db.objectStoreNames.contains(STORE_SHOWS))db.createObjectStore(STORE_SHOWS,{keyPath:"id"});
   if(!db.objectStoreNames.contains(STORE_SEQS))db.createObjectStore(STORE_SEQS,{keyPath:"key"});
   if(!db.objectStoreNames.contains(STORE_AUDIO))db.createObjectStore(STORE_AUDIO,{keyPath:"key"});
   if(!db.objectStoreNames.contains(STORE_BLOBS))db.createObjectStore(STORE_BLOBS,{keyPath:"hash"});
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}

function txDone(tx){
 return new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
  tx.onabort=()=>reject(tx.error||new Error("Transaction aborted"));
 });
}

function reqPromise(req){
 return new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}

// Convert seqProps Map <-> plain entries for maximally portable IndexedDB storage.
function packSeqForDb(seq){
 const entries=seq.seqProps instanceof Map?[...seq.seqProps.entries()]:Object.entries(seq.seqProps||{});
 return {...seq,seqPropsEntries:entries,seqProps:undefined};
}

function unpackSeqFromDb(rec){
 if(!rec)return null;
 const {seqPropsEntries,...rest}=rec;
 return {...rest,seqProps:new Map(seqPropsEntries||[])};
}

export async function saveWorkspaceShow(showId,{show,sequences,audioBlobs}){
 const db=await openDb();
 const tx=db.transaction([STORE_SHOWS,STORE_SEQS,STORE_AUDIO],"readwrite");
 const seqKeys=[];
 for(const seq of sequences){
  const key=showId+"/"+seq.fileName;
  seqKeys.push({key,fileName:seq.fileName,name:seq.name,totalCentiseconds:seq.totalCentiseconds,audioName:seq.audioName});
  tx.objectStore(STORE_SEQS).put({key,showId,data:packSeqForDb(seq)});
 }
 const audioKeys=[];
 for(const [lowerName,item] of audioBlobs.entries()){
  const key=showId+"/"+lowerName;
  audioKeys.push({key,lowerName,name:item.name,mime:item.mime});
  tx.objectStore(STORE_AUDIO).put({key,showId,name:item.name,mime:item.mime,bytes:item.bytes});
 }
 tx.objectStore(STORE_SHOWS).put({id:showId,updated:Date.now(),show,seqKeys,audioKeys});
 await txDone(tx);
 db.close();
}

export async function saveSequenceToDb(showId,seq){
 const db=await openDb();
 const tx=db.transaction([STORE_SEQS],"readwrite");
 const key=showId+"/"+seq.fileName;
 tx.objectStore(STORE_SEQS).put({key,showId,data:packSeqForDb(seq)});
 await txDone(tx);
 db.close();
}

export async function saveShowMetaToDb(showId,show){
 const db=await openDb();
 const tx=db.transaction([STORE_SHOWS],"readwrite");
 const store=tx.objectStore(STORE_SHOWS);
 const existing=await reqPromise(store.get(showId));
 if(existing)store.put({...existing,show,updated:Date.now()});
 await txDone(tx);
 db.close();
}

export async function loadWorkspaceShow(showId){
 try{
  const db=await openDb();
  const tx=db.transaction([STORE_SHOWS,STORE_SEQS,STORE_AUDIO],"readonly");
  const meta=await reqPromise(tx.objectStore(STORE_SHOWS).get(showId));
  if(!meta){db.close();return null}
  const sequences=[];
  for(const item of meta.seqKeys||[]){
   const rec=await reqPromise(tx.objectStore(STORE_SEQS).get(item.key));
   if(rec?.data)sequences.push(unpackSeqFromDb(rec.data));
  }
  const audioBlobs=new Map();
  for(const item of meta.audioKeys||[]){
   const rec=await reqPromise(tx.objectStore(STORE_AUDIO).get(item.key));
   if(rec?.bytes)audioBlobs.set(item.lowerName,{name:rec.name,mime:rec.mime,bytes:rec.bytes});
  }
  db.close();
  return {show:meta.show,sequences,audioBlobs};
 }catch{
  return null;
 }
}

export async function clearWorkspaceShow(showId){
 try{
  const db=await openDb();
  const tx=db.transaction([STORE_SHOWS,STORE_SEQS,STORE_AUDIO],"readwrite");
  const meta=await reqPromise(tx.objectStore(STORE_SHOWS).get(showId));
  if(meta){
   for(const s of meta.seqKeys||[])tx.objectStore(STORE_SEQS).delete(s.key);
   for(const a of meta.audioKeys||[])tx.objectStore(STORE_AUDIO).delete(a.key);
   tx.objectStore(STORE_SHOWS).delete(showId);
  }
  await txDone(tx);
  db.close();
 }catch{}
}

export async function getCachedBlob(hash){
 try{const db=await openDb();const rec=await reqPromise(db.transaction([STORE_BLOBS],"readonly").objectStore(STORE_BLOBS).get(hash));db.close();return rec?.bytes||null}catch{return null}
}

export async function putCachedBlob(hash,bytes){
 try{const db=await openDb();const tx=db.transaction([STORE_BLOBS],"readwrite");tx.objectStore(STORE_BLOBS).put({hash,bytes,used:Date.now()});await txDone(tx);db.close()}catch{}
}

// Keep only the files a shared manifest still names.
export async function pruneCachedBlobs(keep){
 try{
  const db=await openDb();const tx=db.transaction([STORE_BLOBS],"readwrite"),store=tx.objectStore(STORE_BLOBS);
  for(const hash of await reqPromise(store.getAllKeys()))if(!keep.has(hash))store.delete(hash);
  await txDone(tx);db.close();
 }catch{}
}

export async function getSharedCopy(project){
 try{const db=await openDb();const rec=await reqPromise(db.transaction([STORE_SHOWS],"readonly").objectStore(STORE_SHOWS).get("shared:"+project));db.close();return rec||null}catch{return null}
}

export async function putSharedCopy(project,copy){
 try{const db=await openDb();const tx=db.transaction([STORE_SHOWS],"readwrite");tx.objectStore(STORE_SHOWS).put({...copy,id:"shared:"+project});await txDone(tx);db.close()}catch{}
}

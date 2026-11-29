"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {basename,loadLorZip,parseLoredit,parseLss} from "../lib/lor-format";
import {applyChannelTool,applyChaseTool,evaluateSequenceFrame} from "../lib/lor-engine";
import {createLorSerialManager,webSerialSupported} from "../lib/lor-serial";
import {clearWorkspaceShow,loadWorkspaceShow,saveSequenceToDb,saveShowMetaToDb,saveWorkspaceShow} from "../lib/show-store";

// Compute compact ~1600-bin waveform peak envelope from an MP3/WAV buffer.
async function decodeWaveform(bytes){
 try{
  const AC=window.AudioContext||window.webkitAudioContext;
  if(!AC)return null;
  const ctx=new AC();
  const copy=bytes.slice().buffer;
  const decoded=await ctx.decodeAudioData(copy);
  const data=decoded.getChannelData(0);
  const bins=1600;
  const step=Math.max(1,Math.floor(data.length/bins));
  const peaks=new Float32Array(bins);
  for(let b=0;b<bins;b++){
   let max=0;
   const start=b*step, end=Math.min(data.length,start+step);
   for(let i=start;i<end;i+=4){const v=Math.abs(data[i]);if(v>max)max=v}
   peaks[b]=max;
  }
  const durationCs=Math.round(decoded.duration*100);
  await ctx.close();
  return {peaks,durationCs};
 }catch{
  return null;
 }
}

export function useLorShow(projectId,onFramePaint){
 const [show,setShow]=useState(null);
 const [sequences,setSequences]=useState([]);
 const [audioBlobs,setAudioBlobs]=useState(()=>new Map());
 const [activeFile,setActiveFile]=useState("");
 const [playing,setPlaying]=useState(false);
 const [playWholeShow,setPlayWholeShow]=useState(false);
 const [loop,setLoop]=useState(false);
 const [rate,setRate]=useState(1);
 const [currentCs,setCurrentCs]=useState(0);
 const [frameTick,setFrameTick]=useState(0);
 const [waveform,setWaveform]=useState(null);
 const [busy,setBusy]=useState(null); // {label, progress}
 const [serialLinks,setSerialLinks]=useState([]);
 const [controlLights,setControlLights]=useState(false);
 const [dirtyFiles,setDirtyFiles]=useState(()=>new Set());
 const [historyFlags,setHistoryFlags]=useState({canUndo:false,canRedo:false});

 const frameRef=useRef(null);
 const audioEl=useRef(null);
 const audioUrl=useRef("");
 const audioReady=useRef(false);
 const clockBase=useRef({perf:0,cs:0});
 const currentCsRef=useRef(0);
 const rafRef=useRef(0);
 const lastSerialMs=useRef(0);
 const onPaintRef=useRef(onFramePaint);
 useEffect(()=>{onPaintRef.current=onFramePaint},[onFramePaint]);

 // Per-sequence undo/redo history stacks.
 const undoMap=useRef(new Map());
 const redoMap=useRef(new Map());
 const syncHistory=useCallback(fileName=>{
  setHistoryFlags({
   canUndo:(undoMap.current.get(fileName)||[]).length>0,
   canRedo:(redoMap.current.get(fileName)||[]).length>0
  });
 },[]);

 const activeSeq=useMemo(()=>sequences.find(s=>s.fileName===activeFile)||sequences[0]||null,[sequences,activeFile]);

 // Group active LOR units by network name (for Web Serial output).
 const unitsByNetwork=useMemo(()=>{
  const map=new Map();
  if(!activeSeq?.preview?.props)return map;
  const seen=new Map();
  for(const p of activeSeq.preview.props){
   for(const r of p.channels||[]){
    const nk=r.network.toLowerCase();
    const uk=`${nk}|${r.unit}`;
    const prev=seen.get(uk)||{network:nk,unitId:parseInt(r.unit,16)||1,maxCh:0};
    prev.maxCh=Math.max(prev.maxCh,r.endCh);
    seen.set(uk,prev);
   }
  }
  for(const u of seen.values()){
   const arr=map.get(u.network)||[];
   arr.push({unitId:u.unitId,maxCh:u.maxCh});
   map.set(u.network,arr);
  }
  for(const arr of map.values())arr.sort((a,b)=>a.unitId-b.unitId);
  return map;
 },[activeSeq]);

 // Web Serial controller instance (lazily initialized outside render).
 const serialRef=useRef(null);
 const getSerial=useCallback(()=>{
  if(!serialRef.current){
   serialRef.current=createLorSerialManager(ev=>{
    if(ev.type==="change")setSerialLinks(ev.links);
   });
  }
  return serialRef.current;
 },[]);

 // Cleanup serial ports on unmount.
 useEffect(()=>()=>{serialRef.current?.disconnectAll()},[]);

 // Switch active sequence cleanly, resetting playback clock & waveform.
 const selectFile=useCallback(fileName=>{
  setPlaying(false);
  currentCsRef.current=0;
  setCurrentCs(0);
  setWaveform(null);
  setActiveFile(fileName);
  syncHistory(fileName);
 },[syncHistory]);

 // Load saved show from IndexedDB for current workspace project.
 useEffect(()=>{
  let cancelled=false;
  const key=projectId||"default";
  loadWorkspaceShow(key).then(saved=>{
   if(cancelled||!saved)return;
   setShow(saved.show);
   setSequences(saved.sequences);
   setAudioBlobs(saved.audioBlobs);
   const first=saved.show?.sections?.musical?.[0]?.name||saved.sequences[0]?.fileName||"";
   selectFile(first);
  });
  return()=>{cancelled=true};
 },[projectId,selectFile]);

 // Evaluate frame at timestamp `cs` and optionally stream to connected USB-RS485 controllers.
 const evaluateAt=useCallback((seq,cs,forceSerial=false)=>{
  if(!seq){frameRef.current=null;return}
  const evaluated=evaluateSequenceFrame(seq,cs);
  frameRef.current=evaluated;
  onPaintRef.current?.();
  if(controlLights&&serialRef.current){
   const now=performance.now();
   if(forceSerial||now-lastSerialMs.current>=28){
    lastSerialMs.current=now;
    serialRef.current.sendFrame(evaluated.channels,unitsByNetwork);
   }
  }
 },[controlLights,unitsByNetwork]);

 // Attach audio element & decode waveform whenever active sequence changes.
 const activeAudioName=activeSeq?.audioName||"";
 const activeFileName=activeSeq?.fileName||"";
 const activeSeqRef=useRef(activeSeq);
 useEffect(()=>{activeSeqRef.current=activeSeq},[activeSeq]);
 const evalAtRef=useRef(evaluateAt);
 useEffect(()=>{evalAtRef.current=evaluateAt},[evaluateAt]);

 useEffect(()=>{
  audioReady.current=false;
  if(audioEl.current){audioEl.current.pause();audioEl.current.src=""}
  if(audioUrl.current){URL.revokeObjectURL(audioUrl.current);audioUrl.current=""}
  const seqNow=activeSeqRef.current;
  if(!seqNow){frameRef.current=null;return}
  evalAtRef.current(seqNow,0,false);
  const paintRaf=requestAnimationFrame(()=>setFrameTick(v=>v+1));
  const match=activeAudioName?audioBlobs.get(activeAudioName.toLowerCase()):null;
  if(!match)return()=>{cancelAnimationFrame(paintRaf)};
  const blob=new Blob([match.bytes],{type:match.mime||"audio/mpeg"});
  const url=URL.createObjectURL(blob);
  audioUrl.current=url;
  const el=audioEl.current||new Audio();
  audioEl.current=el;
  el.src=url;
  audioReady.current=true;

  let cancelled=false;
  decodeWaveform(match.bytes).then(wf=>{if(!cancelled)setWaveform(wf)});
  return()=>{cancelled=true;cancelAnimationFrame(paintRaf)};
 },[activeFileName,activeAudioName,audioBlobs]);

 // Keep HTMLAudio playbackRate synced.
 useEffect(()=>{if(audioEl.current)audioEl.current.playbackRate=rate},[rate]);

 // Advance to next song in show playlist if Play Whole Show is enabled.
 const advancePlaylist=useCallback(()=>{
  if(!show||!activeSeq)return false;
  const list=[...(show.sections?.startup||[]),...(show.sections?.musical||[]),...(show.sections?.shutdown||[])];
  const idx=list.findIndex(x=>x.name.toLowerCase()===activeSeq.fileName.toLowerCase());
  if(idx>=0&&idx+1<list.length){
   const nextName=list[idx+1].name;
   const target=sequences.find(s=>s.fileName.toLowerCase()===nextName.toLowerCase());
   if(target){
    selectFile(target.fileName);
    setTimeout(()=>setPlaying(true),120);
    return true;
   }
  }
  return false;
 },[show,activeSeq,sequences,selectFile]);

 // Playback animation loop (~40 fps synced to AudioContext/HTMLAudio or monotonic clock).
 useEffect(()=>{
  if(!playing||!activeSeq){
   if(audioEl.current&&!audioEl.current.paused)audioEl.current.pause();
   return;
  }
  const hasAudio=audioReady.current&&audioEl.current&&audioEl.current.src;
  if(hasAudio){
   audioEl.current.currentTime=Math.max(0,currentCsRef.current/100);
   audioEl.current.playbackRate=rate;
   audioEl.current.play().catch(()=>{});
  }else{
   clockBase.current={perf:performance.now(),cs:currentCsRef.current};
  }
  let lastUi=0;
  const step=now=>{
   let cs;
   if(hasAudio&&!audioEl.current.paused){
    cs=audioEl.current.currentTime*100;
   }else{
    cs=clockBase.current.cs+((now-clockBase.current.perf)/10)*rate;
   }
   if(cs>=activeSeq.totalCentiseconds){
    if(loop){
     cs=0;
     if(hasAudio){audioEl.current.currentTime=0;audioEl.current.play().catch(()=>{})}
     else clockBase.current={perf:now,cs:0};
    }else if(playWholeShow&&advancePlaylist()){
     setPlaying(false);
     return;
    }else{
     currentCsRef.current=0;setCurrentCs(0);setPlaying(false);
     evaluateAt(activeSeq,0,true);setFrameTick(v=>v+1);
     return;
    }
   }
   currentCsRef.current=cs;
   evaluateAt(activeSeq,cs,false);
   if(now-lastUi>=25){
    lastUi=now;
    setCurrentCs(cs);
    setFrameTick(v=>v+1);
   }
   rafRef.current=requestAnimationFrame(step);
  };
  rafRef.current=requestAnimationFrame(step);
  return()=>{cancelAnimationFrame(rafRef.current)};
 },[playing,activeSeq,rate,loop,playWholeShow,advancePlaylist,evaluateAt]);

 const scrub=useCallback(cs=>{
  if(!activeSeq)return;
  const clamped=Math.max(0,Math.min(activeSeq.totalCentiseconds,cs));
  currentCsRef.current=clamped;
  setCurrentCs(clamped);
  if(audioReady.current&&audioEl.current)audioEl.current.currentTime=clamped/100;
  clockBase.current={perf:performance.now(),cs:clamped};
  evaluateAt(activeSeq,clamped,true);
  setFrameTick(v=>v+1);
 },[activeSeq,evaluateAt]);

 const stop=useCallback(()=>{
  setPlaying(false);
  scrub(0);
  if(controlLights)serialRef.current?.allOff(unitsByNetwork);
 },[scrub,controlLights,unitsByNetwork]);

 // Import a full LOR .zip backup, an uncompressed folder, OR individual .loredit/.lms/.las/.lorprev/.lss/.mp3 files.
 const importFiles=useCallback(async fileList=>{
  const files=Array.from(fileList||[]);
  if(!files.length)return null;
  const key=projectId||"default";
  const zipFile=files.find(f=>f.name.toLowerCase().endsWith(".zip"));
  if(zipFile&&files.length===1){
   setBusy({label:"Unpacking "+zipFile.name,progress:5});
   try{
    const buf=await zipFile.arrayBuffer();
    const loaded=await loadLorZip(buf,zipFile.name,p=>{
     setBusy({label:`Parsing ${p.name} (${p.index+1}/${p.total})`,progress:Math.round(((p.index+1)/Math.max(1,p.total))*90)});
    });
    setShow(loaded.show);
    setSequences(loaded.sequences);
    setAudioBlobs(loaded.audioBlobs);
    const first=loaded.show.sections?.musical?.[0]?.name||loaded.sequences[0]?.fileName||"";
    selectFile(first);
    setDirtyFiles(new Set());
    setBusy({label:"Saving to local browser storage…",progress:95});
    await saveWorkspaceShow(key,loaded).catch(()=>{});
    return {kind:"zip",show:loaded.show,count:loaded.sequences.length,audio:loaded.audioBlobs.size};
   }finally{
    setBusy(null);
   }
  }
  // Individual files or an uncompressed show folder (may also include a .zip alongside loose files).
  setBusy({label:"Scanning LOR files…",progress:5});
  try{
   let nextShow=show;
   const nextSeqs=[...sequences];
   const nextAudio=new Map(audioBlobs);
   let addedSeq=0, addedAudio=0, lastSeqName="", loadedLss=false;
   const seqFiles=[], audioFiles=[], lssFiles=[], zipFiles=[];
   for(const f of files){
    const lower=f.name.toLowerCase();
    if(lower.endsWith(".zip"))zipFiles.push(f);
    else if(lower.endsWith(".lss"))lssFiles.push(f);
    else if(lower.endsWith(".loredit")||lower.endsWith(".lms")||lower.endsWith(".las")||lower.endsWith(".lorprev")||lower==="lorpreviews.xml")seqFiles.push(f);
    else if(/\.(mp3|wav|ogg|m4a)$/.test(lower))audioFiles.push(f);
   }
   for(const zf of zipFiles){
    setBusy({label:"Unpacking "+zf.name,progress:15});
    const loaded=await loadLorZip(await zf.arrayBuffer(),zf.name);
    if(loaded.show){nextShow=loaded.show;loadedLss=true}
    for(const s of loaded.sequences){
     const idx=nextSeqs.findIndex(x=>x.fileName.toLowerCase()===s.fileName.toLowerCase());
     if(idx>=0)nextSeqs[idx]=s;else nextSeqs.push(s);
     addedSeq++;lastSeqName=s.fileName;
    }
    for(const [k,v] of loaded.audioBlobs){nextAudio.set(k,v);addedAudio++}
   }
   for(const lf of lssFiles){
    nextShow=parseLss(await lf.text(),lf.name);
    loadedLss=true;
   }
   for(let i=0;i<seqFiles.length;i++){
    const f=seqFiles[i];
    setBusy({label:`Parsing ${f.name} (${i+1}/${seqFiles.length})`,progress:Math.round(15+((i+1)/Math.max(1,seqFiles.length))*65)});
    const parsed=parseLoredit(await f.text(),f.name);
    const idx=nextSeqs.findIndex(s=>s.fileName.toLowerCase()===parsed.fileName.toLowerCase());
    if(idx>=0)nextSeqs[idx]=parsed;else nextSeqs.push(parsed);
    addedSeq++;lastSeqName=parsed.fileName;
   }
   for(let i=0;i<audioFiles.length;i++){
    const f=audioFiles[i];
    setBusy({label:`Loading audio ${f.name} (${i+1}/${audioFiles.length})`,progress:Math.round(80+((i+1)/Math.max(1,audioFiles.length))*15)});
    const lower=f.name.toLowerCase();
    const bytes=new Uint8Array(await f.arrayBuffer());
    const mime=lower.endsWith(".wav")?"audio/wav":lower.endsWith(".ogg")?"audio/ogg":"audio/mpeg";
    nextAudio.set(basename(f.name).toLowerCase(),{name:basename(f.name),bytes,mime});
    addedAudio++;
   }
   if(!addedSeq&&!addedAudio&&!loadedLss){
    throw new Error("No Light-O-Rama files found (.loredit, .lms, .las, .lorprev, .lss, .mp3, or .zip).");
   }
   if(!nextShow&&nextSeqs.length){
    nextShow={name:"Imported Show",fileName:"Show.lss",format:"s6",sections:{startup:[],background:[],musical:nextSeqs.map(s=>({path:s.fileName,name:s.fileName})),animation:[],shutdown:[]}};
   }
   setShow(nextShow);setSequences(nextSeqs);setAudioBlobs(nextAudio);
   const preferred=loadedLss&&nextShow?.sections?.musical?.[0]?.name
    ?nextSeqs.find(s=>s.fileName.toLowerCase()===nextShow.sections.musical[0].name.toLowerCase())?.fileName
    :null;
   if(preferred||lastSeqName)selectFile(preferred||lastSeqName);
   if(nextShow)await saveWorkspaceShow(key,{show:nextShow,sequences:nextSeqs,audioBlobs:nextAudio}).catch(()=>{});
   return {kind:loadedLss?"folder":"files",show:nextShow,count:addedSeq,audio:addedAudio};
  }finally{
   setBusy(null);
  }
 },[projectId,show,sequences,audioBlobs,selectFile]);

 // Mutate active sequence with Undo/Redo + IndexedDB persistence.
 const commitSequence=useCallback(updater=>{
  if(!activeSeq)return;
  const key=activeSeq.fileName;
  const next=typeof updater==="function"?updater(activeSeq):updater;
  if(!next||next===activeSeq)return;
  const past=undoMap.current.get(key)||[];
  undoMap.current.set(key,[...past.slice(-29),activeSeq]);
  redoMap.current.set(key,[]);
  syncHistory(key);
  setSequences(list=>list.map(s=>s.fileName===key?next:s));
  setDirtyFiles(prev=>new Set([...prev,key]));
  evaluateAt(next,currentCsRef.current,true);
  setFrameTick(v=>v+1);
  saveSequenceToDb(projectId||"default",next).catch(()=>{});
 },[activeSeq,projectId,evaluateAt,syncHistory]);

 const undoSeq=useCallback(()=>{
  if(!activeSeq)return;
  const key=activeSeq.fileName;
  const past=undoMap.current.get(key)||[];
  if(!past.length)return;
  const prev=past[past.length-1];
  undoMap.current.set(key,past.slice(0,-1));
  redoMap.current.set(key,[...(redoMap.current.get(key)||[]),activeSeq]);
  syncHistory(key);
  setSequences(list=>list.map(s=>s.fileName===key?prev:s));
  evaluateAt(prev,currentCsRef.current,true);
  setFrameTick(v=>v+1);
  saveSequenceToDb(projectId||"default",prev).catch(()=>{});
 },[activeSeq,projectId,evaluateAt,syncHistory]);

 const redoSeq=useCallback(()=>{
  if(!activeSeq)return;
  const key=activeSeq.fileName;
  const future=redoMap.current.get(key)||[];
  if(!future.length)return;
  const next=future[future.length-1];
  redoMap.current.set(key,future.slice(0,-1));
  undoMap.current.set(key,[...(undoMap.current.get(key)||[]),activeSeq]);
  syncHistory(key);
  setSequences(list=>list.map(s=>s.fileName===key?next:s));
  evaluateAt(next,currentCsRef.current,true);
  setFrameTick(v=>v+1);
  saveSequenceToDb(projectId||"default",next).catch(()=>{});
 },[activeSeq,projectId,evaluateAt,syncHistory]);

 const applyEditBox=useCallback((rows,{r0,r1,cs0,cs1},tool)=>{
  const targets=rows.slice(r0,r1+1).map(p=>p.id);
  if(!targets.length)return;
  commitSequence(seq=>{
   if(tool.kind==="chase")return applyChaseTool(seq,targets,cs0,cs1,{...tool,kind:"on"});
   let cur=seq;
   for(const pid of targets)cur=applyChannelTool(cur,pid,cs0,cs1,tool);
   return cur;
  });
 },[commitSequence]);

 // Tap-to-beat: append a timing mark at the current playhead to a freeform grid.
 const addTimingMark=useCallback(()=>{
  const cs=Math.round(currentCsRef.current);
  commitSequence(seq=>{
   const grids=[...(seq.timingGrids||[])];
   let idx=grids.findIndex(g=>g.kind==="free");
   if(idx<0){grids.push({name:"Tapped Beats",kind:"free",spacingCs:0,marks:[0,cs]});return {...seq,timingGrids:grids}}
   const marks=[...grids[idx].marks];
   if(!marks.includes(cs)){marks.push(cs);marks.sort((a,b)=>a-b)}
   grids[idx]={...grids[idx],marks};
   return {...seq,timingGrids:grids};
  });
 },[commitSequence]);

 const updateShow=useCallback(updater=>{
  setShow(cur=>{
   const next=typeof updater==="function"?updater(cur):updater;
   if(next)saveShowMetaToDb(projectId||"default",next).catch(()=>{});
   return next;
  });
 },[projectId]);

 const clearShow=useCallback(async()=>{
  setPlaying(false);
  setShow(null);setSequences([]);setAudioBlobs(new Map());setActiveFile("");setCurrentCs(0);frameRef.current=null;
  await clearWorkspaceShow(projectId||"default");
 },[projectId]);

 const connectSerial=useCallback(opts=>getSerial().connect(opts),[getSerial]);
 const disconnectSerial=useCallback(id=>getSerial().disconnect(id),[getSerial]);
 const updateSerial=useCallback((id,patch)=>getSerial().updateLink(id,patch),[getSerial]);
 const allLightsOff=useCallback(()=>getSerial().allOff(unitsByNetwork),[getSerial,unitsByNetwork]);
 const testUnit=useCallback(async(network,unitHex,intensity=255)=>{
  const map=new Map();
  const nk=network.toLowerCase();
  const units=unitsByNetwork.get(nk)||[];
  const target=units.find(u=>u.unitId===parseInt(unitHex,16));
  const maxCh=target?.maxCh||16;
  for(let ch=1;ch<=maxCh;ch++)map.set(`${nk}|${unitHex.toUpperCase()}|${ch}`,intensity);
  await getSerial().sendFrame(map,unitsByNetwork);
 },[getSerial,unitsByNetwork]);

 return {
  show,sequences,audioBlobs,activeSeq,activeFile,setActiveFile:selectFile,
  playing,setPlaying,playWholeShow,setPlayWholeShow,loop,setLoop,rate,setRate,
  currentCs,frameTick,frameRef,waveform,busy,dirtyFiles,
  canUndo:historyFlags.canUndo,
  canRedo:historyFlags.canRedo,
  scrub,stop,importFiles,commitSequence,undoSeq,redoSeq,applyEditBox,addTimingMark,
  updateShow,clearShow,unitsByNetwork,
  serialSupported:webSerialSupported(),serialLinks,controlLights,setControlLights,
  connectSerial,disconnectSerial,updateSerial,allLightsOff,testUnit
 };
}

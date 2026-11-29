"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {importPreviewToDesign,serializeLoredit,serializeLss} from "../lib/lor-format";
import {hasLinkedFixtures,sharedPreview,syncPreviewToDesign} from "../lib/lor-sync.js";
import {MOTION_GENERATORS,bindFixtureToProp,evaluateSequenceFrame,formatMotionSettings,resolveFixtureBindings} from "../lib/lor-engine";
import {exportFseqV2} from "../lib/lor-serial";
import {LorPreviewCanvas} from "./lor-preview-canvas";
import {TimelineCanvas} from "./timeline-canvas";
import {saveFile} from "./records";
import {Modal} from "./forms";
import {I,Tool,usePref} from "./ui-kit";
import "../app/show.css";

function fmtClock(cs){
 const s=Math.max(0,cs)/100;
 const m=Math.floor(s/60);
 const rem=(s%60).toFixed(2).padStart(5,"0");
 return `${m}:${rem}`;
}

// Recursively read files from dragged folders (via webkitGetAsEntry) or plain file drops.
async function collectDroppedFiles(dataTransfer){
 const items=Array.from(dataTransfer?.items||[]);
 const entries=items.map(i=>i.webkitGetAsEntry?.()).filter(Boolean);
 if(!entries.length)return Array.from(dataTransfer?.files||[]);
 const out=[];
 async function walk(entry){
  if(entry.isFile){
   const file=await new Promise((res,rej)=>entry.file(res,rej));
   out.push(file);
  }else if(entry.isDirectory){
   const reader=entry.createReader();
   while(true){
    const batch=await new Promise((res,rej)=>reader.readEntries(res,rej));
    if(!batch.length)break;
    for(const child of batch)await walk(child);
   }
  }
 }
 for(const entry of entries)await walk(entry);
 return out;
}

const TOOLS=[
 {id:"select",label:"Select"},
 {id:"on",label:"On"},
 {id:"off",label:"Erase"},
 {id:"fadeUp",label:"Fade ↑"},
 {id:"fadeDown",label:"Fade ↓"},
 {id:"shimmer",label:"Shimmer"},
 {id:"twinkle",label:"Twinkle"},
 {id:"color",label:"Color"},
 {id:"colorFade",label:"Color Fade"},
 {id:"motion",label:"Motion"},
 {id:"chase",label:"Chase"}
];

const shareText={loading:"Loading…",saving:"Saving…",saved:"Shared",offline:"Offline",error:"Not shared"};

export function ShowStudio({lor,design,groundAt,onImportDesign,onWatch3D,onOpenMatrix,toast,confirm}){
 const fileInput=useRef(null);
 const folderInput=useRef(null);
 const previewDockRef=useRef(null);
 const showMainRef=useRef(null);
 const [draggingFile,setDraggingFile]=useState(false);
 const [tool,setTool]=useState("on");
 const [intensity,setIntensity]=useState(100);
 const [color1,setColor1]=useState("#ffd394");
 const [color2,setColor2]=useState("#ff4d4d");
 const [motionGen,setMotionGen]=useState("lightorama_colorwash");
 const [pxPerSec,setPxPerSec]=useState(48);
 const [gridIdx,setGridIdx]=useState(0);
 const [propFilter,setPropFilter]=useState("all");
 const [propQuery,setPropQuery]=useState("");
 const [selectedPropId,setSelectedPropId]=useState("");
 const [selection,setSelection]=useState(null);
 const [hwOpen,setHwOpen]=useState(false);
 const [apply3dOpen,setApply3dOpen]=useState(false);
 const [syncRename,setSyncRename]=useState(true),[syncPlace,setSyncPlace]=useState(false);
 const [sidebarOpen,setSidebarOpen]=useState(true);
 const [previewH,setPreviewH]=usePref("showPreviewH",300);
 const [theater,setTheater]=useState(false);
 const [isFull,setIsFull]=useState(false);
 const [newNet,setNewNet]=useState("Regular");
 const [newProto,setNewProto]=useState("elor");
 const [newBaud,setNewBaud]=useState(500000);
 const [testNet,setTestNet]=useState("Regular");
 const [testUnitHex,setTestUnitHex]=useState("01");

 const seq=lor.activeSeq;
 const grids=seq?.timingGrids||[];
 const activeGrid=grids[Math.min(gridIdx,Math.max(0,grids.length-1))]||null;

 // Available LOR network names from active preview.
 const networkNames=useMemo(()=>{
  const set=new Set();
  for(const p of seq?.preview?.props||[]){
   for(const r of p.channels||[])set.add(r.network);
  }
  return [...set].sort();
 },[seq]);

 // Filtered timeline rows.
 const rows=useMemo(()=>{
  const props=seq?.preview?.props||[];
  const q=propQuery.trim().toLowerCase();
  return props.filter(p=>{
   if(propFilter==="rgb"&&p.stringType==="Traditional")return false;
   if(propFilter!=="all"&&propFilter!=="rgb"&&!p.channels.some(c=>c.network===propFilter))return false;
   if(q&&!p.name.toLowerCase().includes(q)&&!p.channelGrid.toLowerCase().includes(q))return false;
   return true;
  });
 },[seq,propFilter,propQuery]);

 // Current 3D fixture -> LOR prop binding summary for the Apply to 3D modal.
 const bindings=useMemo(()=>seq?resolveFixtureBindings(design,seq):new Map(),[design,seq]);
 const placedFixtures=useMemo(()=>(design?.fixtures||[]).filter(f=>f.points?.length>0),[design]);
 const matchedPlacedCount=useMemo(()=>placedFixtures.filter(f=>bindings.get(f.id)?.prop).length,[placedFixtures,bindings]);
 // What "Update from this show" would change, worked out only while the apply dialog is open.
 // The update follows the preview most sequences share, so an older one left in a single sequence
 // (for example a shutdown sequence) can't unpatch the rest of the show.
 const showPreview=useMemo(()=>sharedPreview(lor.sequences),[lor.sequences]);
 const syncPlan=useMemo(()=>apply3dOpen&&showPreview&&hasLinkedFixtures(design)?syncPreviewToDesign(showPreview,design,{rename:syncRename,placeNew:syncPlace,groundAt}):null,[apply3dOpen,showPreview,design,syncRename,syncPlace,groundAt]);

 // Set folder-picker attributes via DOM ref for warning-free cross-browser support.
 useEffect(()=>{
  const el=folderInput.current;
  if(el){el.webkitdirectory=true;el.directory=true}
 },[]);

 // Track fullscreen state for the visualizer dock.
 useEffect(()=>{
  const fn=()=>setIsFull(document.fullscreenElement===previewDockRef.current);
  document.addEventListener("fullscreenchange",fn);
  return()=>document.removeEventListener("fullscreenchange",fn);
 },[]);

 // Switch active sequence and reset per-sequence UI state.
 function openSequence(fileName){
  setSelection(null);
  setGridIdx(0);
  setSelectedPropId("");
  lor.setActiveFile(fileName);
 }

 // Keyboard shortcuts inside Show workspace (Space play/pause, T tap timing, Delete erase, Ctrl+Z/Y).
 useEffect(()=>{
  const onKey=e=>{
   if(hwOpen||apply3dOpen||e.target.closest?.("input,textarea,select,[contenteditable=true]"))return;
   const mod=e.ctrlKey||e.metaKey, k=e.key.toLowerCase();
   if(mod&&k==="z"){e.preventDefault();if(e.shiftKey)lor.redoSeq();else lor.undoSeq();return}
   if(mod&&k==="y"){e.preventDefault();lor.redoSeq();return}
   if(e.key===" "){e.preventDefault();lor.setPlaying(p=>!p);return}
   if(k==="t"&&seq){e.preventDefault();lor.addTimingMark();toast("Added timing mark",{id:"beat"});return}
   if((e.key==="Delete"||e.key==="Backspace")&&selection){
    e.preventDefault();
    lor.applyEditBox(rows,selection,{kind:"off"});
   }
  };
  window.addEventListener("keydown",onKey);
  return()=>window.removeEventListener("keydown",onKey);
 },[hwOpen,apply3dOpen,lor,seq,selection,rows,toast]);

 function buildToolSpec(){
  if(tool==="motion"){
   return {
    mode:"motion",kind:"motion",startIntensity:intensity,endIntensity:intensity,
    settings:formatMotionSettings({leftGen:motionGen,colors:[color1,color2]})
   };
  }
  return {kind:tool,intensity,color:color1,color2};
 }

 // Loading a different show replaces it for everyone, so ask first.
 function handleFiles(fileList){
  const files=Array.from(fileList||[]);
  const incoming=files.find(f=>/\.(zip|lss)$/i.test(f.name));
  const current=lor.show?.name||(lor.sequences.length?"the current show":"");
  if(!incoming||!current||!confirm){importFiles(files);return}
  confirm({title:`Replace “${current}” for everyone?`,
   detail:`Loading ${incoming.name} replaces the shared show (${lor.sequences.length} sequences) for everyone who opens Lampey Lights. Unsaved changes to it will be lost.`,
   label:"Replace show",icon:"upload",action:()=>importFiles(files)});
 }
 function clearShow(){
  const name=lor.show?.name||"the show";
  const run=()=>lor.clearShow().then(()=>toast("Cleared "+name,{kind:"success"}),err=>toast(err?.message||"Could not clear the show",{kind:"error"}));
  if(!confirm){run();return}
  confirm({title:`Clear “${name}” for everyone?`,detail:"The shared show is removed for everyone who opens Lampey Lights.",label:"Clear show",icon:"trash",action:run});
 }
 useEffect(()=>{if(lor.notice)toast(lor.notice.text)},[lor.notice,toast]);

 async function importFiles(fileList){
  try{
   const res=await lor.importFiles(fileList);
   if(!res)return;
   if(res.kind==="zip"||res.kind==="folder"){
    toast(`Loaded ${res.show?.name||"show"} · ${res.count} sequences · ${res.audio} audio`,{kind:"success"});
    if(res.shared===false)toast("Saved in this browser only. Sharing failed.",{kind:"error"});
   }else{
    toast(`Imported ${res.count} sequence${res.count===1?"":"s"}${res.audio?` · ${res.audio} audio`:""}`,{kind:"success"});
   }
  }catch(err){
   toast(err?.message||"Could not import LOR file",{kind:"error"});
  }
 }

 // Replacing fixtures discards every 3D placement, so it asks first when anything is placed.
 function applyPreviewTo3D(opts){
  const placed=design.fixtures.filter(f=>f.points?.length).length;
  if(!opts.replaceFixtures||!placed){runApply(opts);return}
  if(!confirm)return;
  confirm({title:`Replace all ${design.fixtures.length} lights?`,detail:`This discards the 3D placement of ${placed} lights and rebuilds them from the LOR preview. To keep placements, use Update from this show instead. Undo restores the old design.`,label:"Replace lights",icon:"trash",action:()=>runApply(opts)});
 }
 // Update linked fixtures in place from the loaded show: new channels, names and props; placements untouched.
 function syncFromShow(){
  if(!syncPlan)return;
  onImportDesign(syncPlan.design);setApply3dOpen(false);
  const c=syncPlan.counts;
  toast(`Updated from ${showPreview.name}: ${c.add} added · ${c.repatch} repatched · ${c.unpatch} unpatched${c.rename?` · ${c.rename} renamed`:""}`,{kind:"success"});
 }
 function runApply({placeIn3D,replaceFixtures,replaceControllers,targetTab}){
  if(!seq?.preview)return;
  const res=importPreviewToDesign(seq.preview,design,{placeIn3D,replaceFixtures,replaceControllers,groundAt});
  onImportDesign(res.design);
  setApply3dOpen(false);
  if(placeIn3D){
   toast(`Applied ${res.placedFixtures} LOR props to 3D & Matrix (${res.design.devices.length} boxes)`,{kind:"success"});
   if(targetTab==="Layout")onWatch3D();
  }else{
   toast(`Populated Matrix: ${res.design.networks.length} nets · ${res.design.devices.length} boxes · ${res.design.fixtures.length} fixtures`,{kind:"success"});
   if(targetTab==="Matrix")onOpenMatrix?.();
  }
 }

 function bindExistingFixture(fixtureId,propId){
  const next={
   ...design,
   fixtures:design.fixtures.map(f=>f.id===fixtureId?bindFixtureToProp(f,propId):f)
  };
  onImportDesign(next);
 }

 // Vertical splitter drag handler for resizing the visualizer dock.
 function startResize(e){
  if(e.button!==0)return;
  e.preventDefault();
  setTheater(false);
  const startY=e.clientY;
  const startH=previewDockRef.current?.getBoundingClientRect().height||previewH;
  const maxH=Math.max(260,(showMainRef.current?.clientHeight||700)-130);
  const onMove=ev=>{
   const next=Math.max(140,Math.min(maxH,Math.round(startH+(ev.clientY-startY))));
   setPreviewH(next);
  };
  const onUp=()=>{
   window.removeEventListener("pointermove",onMove);
   window.removeEventListener("pointerup",onUp);
   window.removeEventListener("pointercancel",onUp);
  };
  window.addEventListener("pointermove",onMove);
  window.addEventListener("pointerup",onUp);
  window.addEventListener("pointercancel",onUp);
 }

 function toggleVisualizerFullscreen(){
  if(document.fullscreenElement===previewDockRef.current){
   document.exitFullscreen?.();
  }else{
   previewDockRef.current?.requestFullscreen?.().catch(()=>{});
  }
 }

 function handleExportLoredit(){
  if(!seq)return;
  const xml=serializeLoredit(seq);
  saveFile(seq.fileName,xml,"application/xml;charset=utf-8");
  toast("Exported "+seq.fileName,{kind:"success"});
 }

 function handleExportLss(){
  if(!lor.show)return;
  saveFile(lor.show.fileName||"Show.lss",serializeLss(lor.show),"text/plain;charset=utf-8");
  toast("Exported "+(lor.show.fileName||"Show.lss"),{kind:"success"});
 }

 function handleExportFseq(){
  if(!seq)return;
  toast("Baking .fseq v2 for Falcon Player…",{id:"fseq"});
  setTimeout(()=>{
   try{
    const res=exportFseqV2(seq,evaluateSequenceFrame,{stepMs:50});
    const outName=seq.name+".fseq";
    saveFile(outName,res.bytes,"application/octet-stream");
    toast(`Exported ${outName} (${res.channelCount} ch · ${res.frameCount} frames)`,{kind:"success",id:"fseq"});
   }catch(err){
    toast(err?.message||"FSEQ export failed",{kind:"error",id:"fseq"});
   }
  },30);
 }

 function movePlaylistItem(section,idx,dir){
  lor.updateShow(cur=>{
   if(!cur)return cur;
   const arr=[...(cur.sections[section]||[])];
   const nextIdx=idx+dir;
   if(nextIdx<0||nextIdx>=arr.length)return cur;
   [arr[idx],arr[nextIdx]]=[arr[nextIdx],arr[idx]];
   return {...cur,sections:{...cur.sections,[section]:arr}};
  });
 }

 async function handleConnectSerial(){
  try{
   await lor.connectSerial({network:newNet,protocol:newProto,baudRate:newBaud});
   toast(`Connected USB-RS485 → ${newNet} (${newProto.toUpperCase()} @ ${newBaud/1000}k)`,{kind:"success"});
  }catch(err){
   if(err?.name!=="NotFoundError")toast(err?.message||"Could not open serial port",{kind:"error"});
  }
 }

 const playlistSections=lor.show?[
  ["musical","Musical",lor.show.sections?.musical||[]],
  ["startup","Startup",lor.show.sections?.startup||[]],
  ["background","Background",lor.show.sections?.background||[]],
  ["shutdown","Shutdown",lor.show.sections?.shutdown||[]]
 ].filter(([k,,list])=>k==="musical"||list.length>0):[];

 const onDrop=async e=>{
  e.preventDefault();
  setDraggingFile(false);
  const files=await collectDroppedFiles(e.dataTransfer);
  if(files.length)handleFiles(files);
 };

 return <div
  className={"showShell"+(draggingFile?" dropping":"")}
  onDragOver={e=>{e.preventDefault();if(!draggingFile)setDraggingFile(true)}}
  onDragLeave={e=>{if(e.currentTarget===e.target)setDraggingFile(false)}}
  onDrop={onDrop}
 >
  <input
   ref={fileInput}
   type="file"
   hidden
   multiple
   accept=".loredit,.lms,.las,.lorprev,.xml,.lss,.mp3,.wav,.ogg,.m4a,.zip"
   onChange={e=>{if(e.target.files?.length)handleFiles(e.target.files);e.target.value=""}}
  />
  <input
   ref={folderInput}
   type="file"
   hidden
   multiple
   onChange={e=>{if(e.target.files?.length)handleFiles(e.target.files);e.target.value=""}}
  />

  {lor.busy&&<div className="showBusy" role="status">
   <div className="showBusyCard">
    <strong>{lor.busy.label}</strong>
    <div className="showBar"><i style={{width:lor.busy.progress+"%"}}/></div>
   </div>
  </div>}

  {!seq?<div className="showEmpty">
   <div className="showDropCard">
    <span className="emptyMark"><I n="music" size={26}/></span>
    <h1>Light-O-Rama Show Studio</h1>
    <p>Drop a show folder, individual <code>.loredit</code> / <code>.lms</code> / <code>.lorprev</code> / <code>.lss</code> / <code>.mp3</code> files, or a <code>.zip</code> backup.</p>
    <div className="showDropActions">
     <button className="primary" onClick={()=>fileInput.current?.click()}><I n="upload" size={15}/>Load Files / .zip</button>
     <button onClick={()=>folderInput.current?.click()}><I n="folder" size={15}/>Load Folder</button>
     <button onClick={()=>setHwOpen(true)}><I n="zap" size={15}/>Hardware Output</button>
    </div>
   </div>
  </div>:<>
   {/* Top Transport & Action Header */}
   <div className="showTop">
    <div className="showGroup">
     <Tool n="sidebar" label="Toggle playlist" active={sidebarOpen} action={()=>setSidebarOpen(v=>!v)}/>
     <button className={lor.playing?"primary":""} onClick={()=>lor.setPlaying(p=>!p)} aria-label={lor.playing?"Pause":"Play"}>
      <I n={lor.playing?"pause":"play"} size={14}/><span>{lor.playing?"Pause":"Play"}</span>
     </button>
     <Tool n="stop" label="Stop" action={lor.stop}/>
     <span className="showClock mono">{fmtClock(lor.currentCs)} <small>/ {fmtClock(seq.totalCentiseconds)}</small></span>
     <select aria-label="Playback speed" value={lor.rate} onChange={e=>lor.setRate(Number(e.target.value))}>
      <option value={0.5}>0.5×</option>
      <option value={1}>1.0×</option>
      <option value={1.5}>1.5×</option>
     </select>
     <button className={"chipBtn"+(lor.loop?" on":"")} aria-pressed={lor.loop} onClick={()=>lor.setLoop(v=>!v)}>Loop</button>
     <button className={"chipBtn"+(lor.playWholeShow?" on":"")} aria-pressed={lor.playWholeShow} onClick={()=>lor.setPlayWholeShow(v=>!v)}>Whole show</button>
    </div>
    <div className="showGroup end">
     <button className="primary" onClick={()=>setApply3dOpen(true)}><I n="layout" size={15}/>Apply to 3D &amp; Matrix</button>
     <button onClick={onWatch3D}>Watch in 3D</button>
     <button className={lor.controlLights?"liveBtn":""} onClick={()=>setHwOpen(true)}>
      <I n="zap" size={15}/><span>{lor.controlLights?`Live (${lor.serialLinks.length})`:lor.serialLinks.length?`RS-485 (${lor.serialLinks.length})`:"Control Lights"}</span>
     </button>
     <button onClick={()=>fileInput.current?.click()}><I n="upload" size={14}/>Files</button>
     <button onClick={()=>folderInput.current?.click()}><I n="folder" size={14}/>Folder</button>
    </div>
   </div>

   {/* Sequencer Editing Toolbar */}
   {!theater&&<div className="showTools">
    <div className="toolStrip" role="toolbar" aria-label="Sequencer tools">
     {TOOLS.map(t=><button key={t.id} className={"chipBtn"+(tool===t.id?" on":"")} aria-pressed={tool===t.id} onClick={()=>setTool(t.id)}>{t.label}</button>)}
    </div>
    <div className="toolParams">
     {tool==="motion"&&<select aria-label="Motion effect" value={motionGen} onChange={e=>setMotionGen(e.target.value)}>
      {MOTION_GENERATORS.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
     </select>}
     {["color","colorFade","motion"].includes(tool)&&<>
      <input type="color" aria-label="Primary color" value={color1} onChange={e=>setColor1(e.target.value)}/>
      {(tool==="colorFade"||tool==="motion")&&<input type="color" aria-label="Secondary color" value={color2} onChange={e=>setColor2(e.target.value)}/>}
     </>}
     {["on","shimmer","twinkle","motion"].includes(tool)&&<label className="miniParam">
      <span>{intensity}%</span>
      <input type="range" min={5} max={100} step={5} value={intensity} onChange={e=>setIntensity(Number(e.target.value))}/>
     </label>}
     {selection&&<button className="chipBtn on" onClick={()=>lor.applyEditBox(rows,selection,buildToolSpec())}>Apply to selection</button>}
     <span className="divider"/>
     <Tool n="undo" label="Undo sequence edit" disabled={!lor.canUndo} action={lor.undoSeq}/>
     <Tool n="redo" label="Redo sequence edit" disabled={!lor.canRedo} action={lor.redoSeq}/>
     <button className="chipBtn" title="Add timing mark at playhead (T)" onClick={()=>{lor.addTimingMark();toast("Added timing mark",{id:"beat"})}}>+ Beat (T)</button>
     {grids.length>0&&<select aria-label="Timing grid" value={gridIdx} onChange={e=>setGridIdx(Number(e.target.value))}>
      {grids.map((g,i)=><option key={i} value={i}>{g.name}</option>)}
     </select>}
     <span className="divider"/>
     <Tool n="zoomOut" label="Zoom out timeline" action={()=>setPxPerSec(v=>Math.max(12,Math.round(v/1.3)))}/>
     <Tool n="zoomIn" label="Zoom in timeline" action={()=>setPxPerSec(v=>Math.min(260,Math.round(v*1.3)))}/>
    </div>
   </div>}

   {/* Main Split Workspace */}
   <div className={"showBody"+(sidebarOpen?"":" noSide")}>
    {sidebarOpen&&<aside className="showSide">
     <div className="sideHead">
      <div><strong>{lor.show?.name||"Show"}</strong><small>{lor.sequences.length} sequences · {lor.audioBlobs.size} audio · <span className={"shareState "+lor.shareState}>{shareText[lor.shareState]}</span></small></div>
      <Tool n="trash" label="Clear show for everyone" className="dangerTool" action={clearShow}/>
     </div>
     <div className="playlistWrap">
      {playlistSections.map(([secKey,label,list])=><div key={secKey} className="playSec">
       <h4>{label} <small>{list.length}</small></h4>
       {list.map((item,idx)=>{
        const match=lor.sequences.find(s=>s.fileName.toLowerCase()===item.name.toLowerCase());
        const active=match?.fileName===seq.fileName;
        const dirty=match&&lor.dirtyFiles.has(match.fileName);
        return <div key={secKey+idx+item.name} className={"playRow"+(active?" active":"")}>
         <button className="playPick" disabled={!match} onClick={()=>match&&openSequence(match.fileName)}>
          <I n="music" size={13}/>
          <span title={item.name}>{item.name.replace(/\.loredit$/i,"")}{dirty?" *":""}</span>
         </button>
         <div className="playMove">
          <button type="button" aria-label="Move up" disabled={idx===0} onClick={()=>movePlaylistItem(secKey,idx,-1)}><I n="up" size={12}/></button>
          <button type="button" aria-label="Move down" disabled={idx===list.length-1} onClick={()=>movePlaylistItem(secKey,idx,1)}><I n="down" size={12}/></button>
         </div>
        </div>;
       })}
      </div>)}
      {lor.sequences.filter(s=>!playlistSections.some(([,,l])=>l.some(x=>x.name.toLowerCase()===s.fileName.toLowerCase()))).length>0&&<div className="playSec">
       <h4>Other sequences</h4>
       {lor.sequences.filter(s=>!playlistSections.some(([,,l])=>l.some(x=>x.name.toLowerCase()===s.fileName.toLowerCase()))).map(s=><div key={s.fileName} className={"playRow"+(s.fileName===seq.fileName?" active":"")}>
        <button className="playPick" onClick={()=>openSequence(s.fileName)}><I n="music" size={13}/><span>{s.name}</span></button>
       </div>)}
      </div>}
     </div>
     <div className="sideExport">
      <button onClick={handleExportLoredit}><I n="download" size={14}/>Save .loredit</button>
      <button onClick={handleExportLss}><I n="download" size={14}/>Save .lss</button>
      <button onClick={handleExportFseq}><I n="download" size={14}/>Export .fseq (FPP)</button>
     </div>
    </aside>}

    <div ref={showMainRef} className="showMain">
     {/* Resizable / Expandable Live 2D LOR Preview */}
     <div
      ref={previewDockRef}
      className={"previewDock"+(theater?" theater":"")}
      style={theater?undefined:{height:previewH+"px"}}
     >
      <LorPreviewCanvas seq={seq} frameRef={lor.frameRef} frameTick={lor.frameTick} selectedPropId={selectedPropId} onSelectProp={setSelectedPropId}/>
      <div className="previewOverlay">
       <span className="chip">{seq.preview?.name||"Preview"} · {seq.preview?.props?.length||0} props</span>
       {seq.audioName&&<span className="chip">{lor.audioBlobs.has(seq.audioName.toLowerCase())?"♪ "+seq.audioName:"Missing audio: "+seq.audioName}</span>}
      </div>
      <div className="previewControls">
       <button className={"chipBtn"+(!theater&&previewH<=340?" on":"")} onClick={()=>{setTheater(false);setPreviewH(280)}}>Split</button>
       <button className={"chipBtn"+(!theater&&previewH>340?" on":"")} onClick={()=>{setTheater(false);setPreviewH(Math.max(460,Math.round((showMainRef.current?.clientHeight||720)*0.62)))}}>Large</button>
       <button className={"chipBtn"+(theater?" on":"")} onClick={()=>setTheater(v=>!v)}>{theater?"Show Timeline":"Theater"}</button>
       <Tool n={isFull?"shrink":"expand"} label={isFull?"Exit fullscreen":"Fullscreen visualizer"} action={toggleVisualizerFullscreen}/>
      </div>
     </div>

     {/* Draggable Splitter Handle */}
     {!theater&&<div
      className="previewResizer"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize visualizer height"
      onPointerDown={startResize}
      onDoubleClick={()=>setPreviewH(h=>h>380?280:Math.max(460,Math.round((showMainRef.current?.clientHeight||720)*0.62)))}
     ><i/></div>}

     {!theater&&<>
      {/* Prop Filter Bar */}
      <div className="propFilterBar">
       <label className="search">
        <I n="search" size={14}/>
        <input placeholder="Filter props or unit ID…" value={propQuery} onChange={e=>setPropQuery(e.target.value)}/>
       </label>
       <div className="filterChips">
        <button className={"chipBtn"+(propFilter==="all"?" on":"")} onClick={()=>setPropFilter("all")}>All ({seq.preview?.props?.length||0})</button>
        <button className={"chipBtn"+(propFilter==="rgb"?" on":"")} onClick={()=>setPropFilter("rgb")}>RGB / Pixels</button>
        {networkNames.map(n=><button key={n} className={"chipBtn"+(propFilter===n?" on":"")} onClick={()=>setPropFilter(n)}>{n}</button>)}
       </div>
      </div>

      {/* Virtualized High-DPI Canvas Timeline */}
      <TimelineCanvas
       key={seq.fileName}
       seq={seq}
       rows={rows}
       timingGrid={activeGrid}
       pxPerSec={pxPerSec}
       currentCs={lor.currentCs}
       waveform={lor.waveform}
       selectedPropId={selectedPropId}
       selection={selection}
       activeTool={tool}
       onSelectProp={setSelectedPropId}
       onSelectionChange={setSelection}
       onScrub={lor.scrub}
       onApplyEdit={box=>lor.applyEditBox(rows,box,buildToolSpec())}
       onZoom={factor=>setPxPerSec(v=>Math.max(12,Math.min(260,Math.round(v*factor))))}
      />
     </>}
    </div>
   </div>
  </>}

  {/* Apply Loaded Show Preview to 3D Scene & Channel Matrix Modal */}
  {apply3dOpen&&seq&&<Modal title="Apply Show Preview to 3D Scene & Matrix" close={()=>setApply3dOpen(false)} className="wide">
   <div className="apply3dPanel">
    <div className="hwBanner">
     <div>
      <strong>{seq.preview?.name||"LOR Preview"} ({seq.preview?.props?.length||0} props)</strong>
      <small>{matchedPlacedCount} of {placedFixtures.length} placed 3D fixtures currently linked to this show.</small>
     </div>
    </div>

    {syncPlan&&<div className="syncCard">
     <strong>Update from this show <small>· {showPreview.name} rev {showPreview.revision}</small></strong>
     <div className="syncCounts">{[["add","added"],["repatch","repatched"],["unpatch","unpatched"],["rename","renamed"],["orphan","not in show"]].filter(([k])=>syncPlan.counts[k]).map(([k,label])=><span key={k} className={"syncChip "+k}><b>{syncPlan.counts[k]}</b> {label}</span>)}{!syncPlan.changes.length&&<span className="syncChip">Already up to date</span>}</div>
     {syncPlan.changes.length>0&&<details className="syncList"><summary>Show changes</summary><ul>{syncPlan.changes.map((c,i)=><li key={i}><span className={"syncChip "+c.kind}>{c.kind}</span>{c.name} <small>{c.detail}</small></li>)}</ul></details>}
     <div className="syncOpts">
      <label><input type="checkbox" checked={syncRename} onChange={e=>setSyncRename(e.target.checked)}/>Use LOR names</label>
      <label><input type="checkbox" checked={syncPlace} onChange={e=>setSyncPlace(e.target.checked)}/>Place new props on the house</label>
     </div>
     <button className="primary" disabled={!syncPlan.changes.length} onClick={syncFromShow}><I n="check" size={14}/>Update lights</button>
    </div>}

    <div className="apply3dGrid">
     <div className="apply3dCard">
      <strong>Replace 3D &amp; Matrix with LOR show</strong>
      <small>Replaces sample boxes &amp; fixtures with the exact LOR networks, controllers, output labels, and projected 3D props.</small>
      <button className={syncPlan?"":"primary"} onClick={()=>applyPreviewTo3D({placeIn3D:true,replaceFixtures:true,replaceControllers:true,targetTab:"Layout"})}><I n="sparkles" size={14}/>Apply Full Show to 3D</button>
     </div>
     <div className="apply3dCard">
      <strong>Merge missing LOR props into 3D</strong>
      <small>Keeps your existing 3D fixtures &amp; controllers, and projects any remaining LOR props onto the front house &amp; yard.</small>
      <button onClick={()=>applyPreviewTo3D({placeIn3D:true,replaceFixtures:false,replaceControllers:false,targetTab:"Layout"})}><I n="layout" size={14}/>Merge into 3D &amp; Watch</button>
     </div>
     <div className="apply3dCard">
      <strong>Populate Channel Matrix only</strong>
      <small>Builds all LOR networks, controllers, ports, pixel strands, and channel labels in the Matrix without changing 3D placement.</small>
      <div className="apply3dBtns">
       <button onClick={()=>applyPreviewTo3D({placeIn3D:false,replaceFixtures:true,replaceControllers:true,targetTab:"Matrix"})}><I n="matrix" size={14}/>Replace Matrix</button>
       <button onClick={()=>applyPreviewTo3D({placeIn3D:false,replaceFixtures:false,replaceControllers:false,targetTab:"Matrix"})}>Merge Matrix</button>
      </div>
     </div>
    </div>

    {placedFixtures.length>0&&<div className="bindSection">
     <div className="bindHead">
      <strong>Link existing 3D fixtures ({matchedPlacedCount}/{placedFixtures.length})</strong>
      <small>Map any placed 3D strand, tree, arch, or flood directly to an LOR prop.</small>
     </div>
     <div className="bindList">
      {placedFixtures.map(f=>{
       const b=bindings.get(f.id);
       return <div key={f.id} className="bindRow">
        <span className="lamp" style={{"--c":f.color}}/>
        <div className="bindName"><strong>{f.name}</strong><small>{f.zone} · {f.shape}</small></div>
        <select
         aria-label={"LOR prop for "+f.name}
         value={b?.prop?.id||""}
         onChange={e=>bindExistingFixture(f.id,e.target.value)}
        >
         <option value="">Unlinked</option>
         {(seq.preview?.props||[]).map(p=><option key={p.id} value={p.id}>{p.name} ({p.channels?.[0]?.network||"LOR"} {p.channels?.[0]?.unit||""})</option>)}
        </select>
        {b?.source&&<span className="chip">{b.source}</span>}
       </div>;
      })}
     </div>
    </div>}
   </div>
  </Modal>}

  {/* Hardware Output Modal (Web Serial RS-485 LOR Regular + Enhanced ELOR) */}
  {hwOpen&&<Modal title="Light-O-Rama Hardware Output" close={()=>setHwOpen(false)} className="wide">
   <div className="hwPanel">
    <div className="hwBanner">
     <div>
      <strong>Direct USB-RS485 Control (LOR Regular &amp; Enhanced ELOR)</strong>
      <small>{lor.serialSupported?"Connect one or more LOR USB485 / USB485-HS adapters directly from Chrome/Edge. Heartbeat (00 FF 81 56 00) runs automatically.":"Web Serial requires desktop Chrome or Edge. You can still export .fseq v2 for Falcon Player (FPP)."}</small>
     </div>
     <label className="hwArm">
      <input type="checkbox" checked={lor.controlLights} disabled={!lor.serialLinks.length} onChange={e=>lor.setControlLights(e.target.checked)}/>
      <span>Control Lights</span>
     </label>
    </div>

    <div className="hwConnect">
     <select aria-label="Target LOR network" value={newNet} onChange={e=>setNewNet(e.target.value)}>
      {(networkNames.length?networkNames:["Regular","Aux A","Aux B"]).map(n=><option key={n} value={n}>{n}</option>)}
     </select>
     <select aria-label="LOR protocol" value={newProto} onChange={e=>{const p=e.target.value;setNewProto(p);setNewBaud(p==="elor"?500000:115200)}}>
      <option value="elor">Enhanced LOR (ELOR)</option>
      <option value="lor">LOR Regular</option>
     </select>
     <select aria-label="Baud rate" value={newBaud} onChange={e=>setNewBaud(Number(e.target.value))}>
      <option value={57600}>57.6k baud</option>
      <option value={115200}>115.2k baud</option>
      <option value={500000}>500k baud (ELOR)</option>
      <option value={1000000}>1000k baud (ELOR)</option>
     </select>
     <button className="primary" disabled={!lor.serialSupported} onClick={handleConnectSerial}><I n="zap" size={14}/>Connect USB-RS485</button>
    </div>

    {lor.serialLinks.length>0?<div className="hwList">
     {lor.serialLinks.map(l=><div key={l.id} className="hwRow">
      <span className="hwDot"/>
      <div><strong>{l.network}</strong><small className="mono">{l.label} · {l.protocol.toUpperCase()} · {l.baudRate/1000}k · {l.framesSent} frames</small></div>
      <button className="danger" onClick={()=>lor.disconnectSerial(l.id)}>Disconnect</button>
     </div>)}
    </div>:<p className="dim">No USB-RS485 adapters connected yet.</p>}

    {lor.serialLinks.length>0&&<div className="hwTest">
     <strong>Hardware Test</strong>
     <select value={testNet} onChange={e=>setTestNet(e.target.value)}>
      {(networkNames.length?networkNames:["Regular","Aux A"]).map(n=><option key={n} value={n}>{n}</option>)}
     </select>
     <input className="mono" style={{width:72}} maxLength={2} value={testUnitHex} onChange={e=>setTestUnitHex(e.target.value.toUpperCase())} placeholder="01"/>
     <button onClick={()=>lor.testUnit(testNet,testUnitHex,255)}>Unit On (100%)</button>
     <button onClick={()=>lor.testUnit(testNet,testUnitHex,0)}>Unit Off</button>
     <button className="danger" onClick={lor.allLightsOff}>All Lights Off</button>
    </div>}

    {seq&&<div className="hwFooter">
     <small>Detected in {seq.name}: {[...lor.unitsByNetwork.entries()].map(([n,u])=>`${n} (${u.length} units)`).join(" · ")||"none"}</small>
     <button onClick={handleExportFseq}><I n="download" size={14}/>Export .fseq for FPP / Raspberry Pi</button>
    </div>}
   </div>
  </Modal>}
 </div>;
}

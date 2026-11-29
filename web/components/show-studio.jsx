"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {importPreviewToDesign,serializeLoredit,serializeLss} from "../lib/lor-format";
import {MOTION_GENERATORS,evaluateSequenceFrame,formatMotionSettings} from "../lib/lor-engine";
import {exportFseqV2} from "../lib/lor-serial";
import {LorPreviewCanvas} from "./lor-preview-canvas";
import {TimelineCanvas} from "./timeline-canvas";
import {saveFile} from "./records";
import {Modal} from "./forms";
import {I,Tool} from "./ui-kit";
import "../app/show.css";

function fmtClock(cs){
 const s=Math.max(0,cs)/100;
 const m=Math.floor(s/60);
 const rem=(s%60).toFixed(2).padStart(5,"0");
 return `${m}:${rem}`;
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

export function ShowStudio({lor,design,onImportDesign,onWatch3D,toast}){
 const fileInput=useRef(null);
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
 const [sidebarOpen,setSidebarOpen]=useState(true);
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
   if(hwOpen||e.target.closest?.("input,textarea,select,[contenteditable=true]"))return;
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
 },[hwOpen,lor,seq,selection,rows,toast]);

 function buildToolSpec(){
  if(tool==="motion"){
   return {
    mode:"motion",kind:"motion",startIntensity:intensity,endIntensity:intensity,
    settings:formatMotionSettings({leftGen:motionGen,colors:[color1,color2]})
   };
  }
  return {kind:tool,intensity,color:color1,color2};
 }

 async function handleFiles(fileList){
  try{
   const res=await lor.importFiles(fileList);
   if(!res)return;
   if(res.kind==="zip")toast(`Loaded ${res.show.name} · ${res.count} sequences · ${res.audio} audio tracks`,{kind:"success"});
   else toast(`Imported ${res.count} sequence${res.count===1?"":"s"}${res.audio?` · ${res.audio} audio`:""}`,{kind:"success"});
  }catch(err){
   toast(err?.message||"Could not import LOR file",{kind:"error"});
  }
 }

 function handleSyncPreview(){
  if(!seq?.preview)return;
  const res=importPreviewToDesign(seq.preview,design);
  onImportDesign(res.design);
  toast(`Synced preview: +${res.addedNets} net, +${res.addedDevices} boxes, +${res.addedFixtures} fixtures`,{kind:"success"});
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

 const onDrop=e=>{e.preventDefault();setDraggingFile(false);if(e.dataTransfer?.files?.length)handleFiles(e.dataTransfer.files)};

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
   accept=".zip,.loredit,.lms,.las,.lss,.mp3,.wav,.ogg"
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
    <p>Drop an LOR show backup <code>.zip</code>, or load <code>.loredit</code>, <code>.lms</code>, <code>.lss</code>, and <code>.mp3</code> files to preview, edit, and run your show.</p>
    <div className="showDropActions">
     <button className="primary" onClick={()=>fileInput.current?.click()}><I n="upload" size={15}/>Load Show Backup (.zip) or Sequences</button>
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
     <button onClick={onWatch3D}><I n="layout" size={15}/>Watch in 3D</button>
     <button onClick={handleSyncPreview}><I n="network" size={15}/>Sync to Patch</button>
     <button className={lor.controlLights?"liveBtn":""} onClick={()=>setHwOpen(true)}>
      <I n="zap" size={15}/><span>{lor.controlLights?`Live (${lor.serialLinks.length})`:lor.serialLinks.length?`RS-485 (${lor.serialLinks.length})`:"Control Lights"}</span>
     </button>
     <button onClick={()=>fileInput.current?.click()}><I n="upload" size={14}/>Add files</button>
    </div>
   </div>

   {/* Sequencer Editing Toolbar */}
   <div className="showTools">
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
   </div>

   {/* Main Split Workspace */}
   <div className={"showBody"+(sidebarOpen?"":" noSide")}>
    {sidebarOpen&&<aside className="showSide">
     <div className="sideHead">
      <div><strong>{lor.show?.name||"Show"}</strong><small>{lor.sequences.length} sequences · {lor.audioBlobs.size} audio</small></div>
      <Tool n="trash" label="Clear loaded show" className="dangerTool" action={lor.clearShow}/>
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
      {/* Show any loaded sequences not currently in the .lss sections */}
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

    <div className="showMain">
     {/* Docked Live 2D LOR Preview + Filter Strip */}
     <div className="previewDock">
      <LorPreviewCanvas seq={seq} frameRef={lor.frameRef} frameTick={lor.frameTick} selectedPropId={selectedPropId} onSelectProp={setSelectedPropId}/>
      <div className="previewOverlay">
       <span className="chip">{seq.preview?.name||"Preview"} · {seq.preview?.props?.length||0} props</span>
       {seq.audioName&&<span className="chip">{lor.audioBlobs.has(seq.audioName.toLowerCase())?"♪ "+seq.audioName:"Missing audio: "+seq.audioName}</span>}
      </div>
     </div>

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
    </div>
   </div>
  </>}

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

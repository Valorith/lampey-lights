"use client";
import "../app/stage.css";
import {useEffect,useMemo,useRef,useState} from "react";
import {useProjects} from "../hooks/use-projects";
import {id,sample,showSchema,defaultNet,defaultDevice,defaultFixture,fixtures,hardware,feet} from "../lib/show";
import {review,patchText} from "../lib/patch";
import {Modal,Field,FixtureForm,FmSignForm,RectangleSideForm,BushFitForm,NetworkForm,DeviceForm} from "./forms";
import {Toolbox,PlantForm,DressForm,CableForm} from "./toolbox";
import {editRoutePoint,finishCableRoute} from "../lib/route-edit.js";
import {sceneProp,updateProp} from "../lib/prop-transform";
import {BoxBar,RoutingBar} from "./routing-bar";
import {Controller} from "./controller";
import {ChannelMatrix} from "./channel-matrix";
import {ShowStudio} from "./show-studio";
import {useLorShow} from "../hooks/use-lor-show";
import {createSceneFrameSampler} from "../lib/lor-engine";
import {applyPatch,planPatch} from "../lib/matrix";
import {newPlant,mountedFixture,species} from "../lib/garden";
import {defaultCable,sceneCables,cablePoints,cableKinds,cableGroup,dataCableKind,measuredLength,routeLength,cordLabel,endpoints,aimAt,detachCables} from "../lib/stage";
import {tidyWaypoints} from "../lib/line-handles.js";
import {Network,Patch,saveFile,exportPatch} from "./records";
import {I,Tool,Kbd,Toaster,useToasts,usePref} from "./ui-kit";
import {TransformMenu,TransformAction,TransformSection,DropLengths,SizeAndRotation} from "./transform-menu";
import {SceneList} from "./scene-list";
import {CommandPalette,Shortcuts} from "./command-palette";
import {DrawBar,PropBar,strandPresets,presetSpacing,toolKeys} from "./draw-bar";
import {drawTools,toolDefaults,lightCount,seriesName,wallYaw,starFromCircle} from "../lib/draw-tools";
import {applyRows,copyRows,findRow,pasteRows,removeRows,selectionCentre,setIcicleDrop,transformRows,translateRow} from "../lib/selection.js";
import {convertToRectangle,fixtureRectangle,nearestWindowMount,rectangleSideOrder,removeRectangleSide} from "../lib/strand-rect.js";
import {bushChoices,fitBushNet,strandToBush} from "../lib/bush-net.js";
import {fmMessage} from "../lib/fm-sign.js";
import {isIcicle,toIcicle,icicleDrops,defaultDrop} from "../lib/icicle.js";
import {agentTools} from "../lib/agent-tools.js";
import {useAuth} from "../hooks/use-auth";
import {AccountButton,AccountDialog} from "./account";
import {registerTools} from "../lib/webmcp.js";
import {findOverlappingFixture,mergeFixturesVisually,syncVisualGroupGeometry,unmergeFixturesVisually,visualGroupMembers} from "../lib/visual-merge.js";

const tabs=[["Layout","layout"],["Network","network"],["Patch","patch"],["Matrix","matrix"],["Show","music"]];
const views=["Street","Street trees","Front","Driveway","Back stairs","Pool","Rear elevation","Overhead"];
const saveKind=s=>s==="Saved"?"ok":/Saving|Opening/.test(s)?"busy":s==="Saved on device"?"local":"warn";
const Bulbs=()=><span className="bulbs" aria-hidden="true"><i/><i/><i/><i/><i/></span>;

function Viewport({state,events,engine}){const host=useRef(null),handlers=useRef(events),latest=useRef(state);handlers.current=events;latest.current=state;
 useEffect(()=>{let cancel=false,instance;import("./scene-engine").then(({createScene})=>{if(cancel)return;instance=createScene(host.current,Object.fromEntries(["pick","editPoint","editLine","editRect","selectPoint","selectMany","place","ready","fail","propPreview","propDrop","propTransform","shape","finish"].map(k=>[k,(...args)=>handlers.current[k](...args)])));engine.current=instance;instance.update(latest.current)}).catch(()=>handlers.current.fail("Could not start 3D view."));return()=>{cancel=true;instance?.dispose();engine.current=null}},[]);
 useEffect(()=>{engine.current?.update(state)},[state,engine]);return <div className="sceneHost" ref={host}/>
}

export default function Studio(){
 const {toasts,toast,dismiss,settle}=useToasts();
 // Roles: signed-out visitors and viewers see the design but can't change it once sign-in is configured.
 const auth=useAuth(),canEdit=auth.can("design:write");
 const askToSignIn=useMemo(()=>()=>toast(auth.user?"Your role is view only. Ask an admin for edit access.":"Sign in to edit.",{id:"readonly",action:auth.user?null:{label:"Sign in",run:()=>dlg({kind:"account",view:"signin"})}}),[auth.user,toast]);
 const store=useProjects({readOnly:!canEdit,onBlocked:askToSignIn}),design=store.design;
 const [tab,setTab]=useState("Layout"),[dialog,dlg]=useState(null),[sel,setSel]=useState(""),[group,setGroup]=useState([]),[boxTool,setBoxTool]=useState(false),[hover,setHover]=useState(""),[search,filter]=useState(""),[play,setPlay]=useState(false),[view,setView]=useState("Street"),[mode,setMode]=useState("select"),[draft,setDraft]=useState([]),[pending,setPending]=useState(null),[ready,setReady]=useState(false),[mobile,setMobile]=useState(false),[projectName,setProjectName]=useState(""),[full,setFull]=useState(false);
 const [night,setNight]=usePref("night",true),[labels,setLabels]=usePref("labels",false),[wiring,setWiring]=usePref("wiring",false),[panel,setPanel]=usePref("panel",true),[axes,setAxes]=usePref("axes",true),[allOn,setAllOn]=usePref("allOn",false);
 const [wiringFilter,setWiringFilter]=useState("all"),[activePt,setActivePt]=useState(null);
 const [dragPreview,setDragPreview]=useState(null);
 const [routes,setRoutes]=useState(null);
 const sceneDesign=useMemo(()=>dragPreview&&dragPreview.base===design?applyRows(design,dragPreview.rows):design,[design,dragPreview]);
 // The selection set. `sel` stays the primary item; `group` holds every item once two or more are picked.
 const selection=useMemo(()=>group.length>1?group:sel?[sel]:[],[group,sel]),many=selection.length>1;
 const clip=useRef(null),pasteCount=useRef(0);
 // Strand drawing: the active tool and its options persist; series keeps the tool live for one strand after another.
 const [tool,setTool]=usePref("tool","path"),[toolOpts,setToolOpts]=usePref("toolOpts",toolDefaults),[spacing,setSpacing]=usePref("spacing",3),[preset,setPresetName]=usePref("preset","Pixel strand");
 const [series,setSeries]=useState(false),[turn,setTurn]=useState(null),[repeat,setRepeat]=useState(false);
 const [lift,setLift]=useState(0);const draftNormals=useRef([]);const returnSelection=useRef(""),searchBox=useRef(null),keys=useRef(null);
 const engine=useRef(null),file=useRef(null);const issues=useMemo(()=>design?review(design):[],[design]);
 const lor=useLorShow(store.id,()=>engine.current?.invalidate?.(),{canEdit:auth.can("show:write")});
 const frameSampler=useMemo(()=>lor.activeSeq&&sceneDesign?createSceneFrameSampler(sceneDesign,lor.activeSeq,lor.frameRef):null,[sceneDesign,lor.activeSeq,lor.frameRef]);
 const showDriving=!!lor.activeSeq&&(lor.playing||lor.currentCs>0);
 const f=design?.fixtures.find(v=>v.id===sel);
 const d=design?.devices.find(row=>row.id===sel),p=design?.plants?.find(row=>row.id===sel),c=useMemo(()=>design?(routes?.cables(design)??sceneCables(design)).find(row=>row.id===sel):null,[design,sel,routes]);
 const cableMeta=useMemo(()=>{if(mode!=="cable"||!pending||!design)return {};const posed=routes?.placeBodies(design)??design,ends=endpoints(posed);
  const sockets=cablePoints({...pending,points:[[0,0,0],[0,0,0]]},posed);
  const start=ends.some(e=>e.id===pending.from)?sockets[0]:null,end=ends.some(e=>e.id===pending.to)?sockets[1]:null;
  return {ends,cableStart:start,cableMid:draft,cableEnd:end,cablePrev:draft.at(-1)||start,cableFrom:pending.from||"",cableTo:pending.to||"",cableId:pending.id,cableWidth:pending.width,cableAttachment:pending.attachment||"surface",cablePending:pending,cableNormals:[...draftNormals.current]}},[mode,pending,design,draft,routes]);
 const cableDraft=useMemo(()=>{if(mode!=="cable"||!pending||!design)return draft;return [cableMeta.cableStart,...draft,cableMeta.cableEnd].filter(Boolean)},[mode,pending,design,draft,cableMeta]);
 const ghost=useMemo(()=>!pending?null:mode==="draw"?{color:pending.color,count:pending.count,spacing:series?spacing:0}:mode==="prop"?{...pending,yaw:turn??pending.yaw,autoYaw:turn===null&&pending.shape!=="flood"}:mode==="plant"||mode==="box"?pending:null,[pending,mode,series,spacing,turn]);
 const sceneState=useMemo(()=>({active:tab==="Layout",lift,design:sceneDesign,savedDesign:design,sel,multi:selection,boxSelect:boxTool,gizmo:axes,hover,night,allOn,play:play||lor.playing,frameSampler:showDriving?frameSampler:null,labels,wiring,wiringFilter,mode,tool:drawTools[tool]?tool:"path",toolOpts,ghost,draft:cableDraft,routeStyle:mode==="cable"?pending?.style:null,routeSag:pending?.sag,routeColor:pending?.color,...cableMeta}),[tab,lift,sceneDesign,design,sel,selection,boxTool,axes,hover,night,allOn,play,lor.playing,showDriving,frameSampler,labels,wiring,wiringFilter,mode,tool,toolOpts,ghost,cableDraft,pending,cableMeta]);
 const reset=()=>{setDragPreview(null);setMode("select");setDraft([]);setPending(null);setSeries(false);setRepeat(false);setTurn(null)};
 useEffect(()=>{pick("");reset();dlg(null);setPlay(false);filter("")},[store.id]);
 useEffect(()=>{if(tab!=="Layout"){setPlay(false);reset()}},[tab]);
 useEffect(()=>{const fn=e=>keys.current?.(e);window.addEventListener("keydown",fn);return()=>window.removeEventListener("keydown",fn)},[]);
 useEffect(()=>{const fn=()=>setFull(!!document.fullscreenElement);document.addEventListener("fullscreenchange",fn);return()=>document.removeEventListener("fullscreenchange",fn)},[]);
 // WebMCP: AI agents in the browser call the planner's tools against the latest render.
 const agent=useRef(null);
 useEffect(()=>{agent.current=agentApi});
 useEffect(()=>registerTools(agentTools,()=>agent.current?.()),[]);
 if(!design)return <main className="opening"><img src="/favicon.svg" width="52" height="52" alt=""/><Bulbs/><span>{store.status==="Could not open project"?store.status:"Opening Lampey Lights"}</span></main>;
 const setError=message=>toast(message,{kind:"error"});
 function pick(v){setSel(v);setGroup([])}
 function choose(ids){setGroup(ids.length>1?ids:[]);setSel(ids.at(-1)||"")}
 function togglePick(key){const has=selection.includes(key),next=has?selection.filter(x=>x!==key):[...selection,key];setGroup(next.length>1?next:[]);setSel(has?next.at(-1)||"":key)}
 function selectMany(ids,add){choose(add?[...new Set([...selection,...ids])]:ids);if(ids.length)setBoxTool(false)}
 const allCables=()=>routes?.cables(design)??sceneCables(design);
 function rowsFor(ids){const cords=allCables();return ids.map(key=>{const hit=findRow(design,key);if(hit)return hit;const cord=cords.find(x=>x.id===key);return cord&&{group:"cables",row:cord}}).filter(Boolean)}
 const plural=(n,word)=>n+" "+word+(n===1?"":"s");
 function describeRows(rows){const n=g=>rows.filter(r=>r.group===g).length;return [[n("fixtures"),"light"],[n("plants"),"plant"],[n("devices"),"box"],[n("cables"),"cable"]].filter(([k])=>k).map(([k,w])=>w==="box"?k+(k===1?" box":" boxes"):plural(k,w)).join(" · ")}
 const removed=v=>toast("Removed "+v.name,{action:{label:"Undo",run:()=>store.undo()}});
 const close=()=>dlg(null);
 function upsert(group,row){
  if(group==="cables"&&row.inferred){const {inferred,...custom}=row;row=custom}
  const old=group==="fixtures"&&design.fixtures.find(f=>f.id===row.id);
  const base=old?.visualGroup&&old.shape!==row.shape?unmergeFixturesVisually(design,[old.id]):design;
  if(base!==design)row={...row,visualGroup:undefined};
  let next=old&&(old.port!==row.port||old.device!==row.device)?applyPatch(base,row):updateProp(base,group,row);
  if(group==="fixtures"&&row.visualGroup&&(!old||old.points!==row.points||old.size!==row.size||old.yaw!==row.yaw||old.rotation!==row.rotation||old.icicle!==row.icicle)){
   next=syncVisualGroupGeometry(next,row);
  }
  store.change(next);
  return next;
 }
 function mergeVisually(ids,targetId){
  let merged=null;
  store.change(current=>{
   const res=mergeFixturesVisually(current,ids,targetId);
   if(!res)return current;
   merged=res;
   return res.design;
  });
  if(merged){
   toast(`Merged ${merged.count} sets visually · channels stay independent`,{kind:"success",id:"visual-merge",action:{label:"Undo",run:()=>{store.undo();settle()}}});
  }
 }
 function unmergeVisually(ids){
  store.change(current=>unmergeFixturesVisually(current,ids));
  toast("Separated visual merge",{id:"visual-merge",action:{label:"Undo",run:()=>{store.undo();settle()}}});
 }
 function offerMerge(nextDesign,fixtureId){
  if(!nextDesign||!fixtureId)return;
  const other=findOverlappingFixture(nextDesign,fixtureId);
  if(!other)return;
  toast(`Overlaps ${other.name} — combine visually?`,{id:"overlap-merge",action:{label:"Merge visually",run:()=>mergeVisually([fixtureId,other.id],other.id)}});
 }
 const activeProp=sceneProp(design,sel);
 function toggleLock(){if(activeProp)upsert(activeProp.group,{...activeProp.row,locked:!activeProp.row.locked})}
 // Scaling or turning one prop of a multi-selection applies the same change to every selected prop.
 function propTransform(prop,operation,amount){
  const ids=many&&selection.includes(prop.row.id)?selection:[prop.row.id];
  store.change(current=>transformRows(current,ids,operation,amount),operation+"/"+ids.join(","));
 }
 function propDrop(prop,rows){
  // Skip any item that changed underneath the drag; the rest still land.
  let nextDesign=null;
  store.change(current=>{
   const live=rows.filter(r=>current[r.group]?.includes(r.from));
   if(!live.length)return current;
   nextDesign=applyRows(current,live);
   return nextDesign;
  });
  if(nextDesign&&rows.length===1&&rows[0].group==="fixtures")offerMerge(nextDesign,rows[0].row.id);
 }
 // Reshape a wire or strand from a grab dot dragged in the scene.
 // Both cables and light strands always accept edits so nothing blocks mid-drag.
 function editLine({id:key,group:kind,action,index,point,normal}){
  const cord=kind==="cables"&&allCables().find(x=>x.id===key);
  const target=kind==="cables"?cord&&routes?.editableCable(cord,design):design.fixtures.find(x=>x.id===key);
  if(!target||target.fmFrequency)return;
  const row=editRoutePoint(target,action,index,point,normal,0);
  if(!row){if(action==="remove")setError("Keep at least two points.");return}
  const next=upsert(kind,row);
  if(kind==="fixtures")offerMerge(next,row.id);
 }
 function editRect({id:key,points,normals}){
  const target=design.fixtures.find(x=>x.id===key);
  if(!target||target.locked)return;
  const next=upsert("fixtures",{...target,points,normals,mount:""});
  offerMerge(next,target.id);
 }
 function makeRectangle(fx){
  if(!fx||fx.locked)return;
  const rect=convertToRectangle(fx.points,fx.normals,fx.normal);
  if(!rect)return;
  const next=upsert("fixtures",{...fx,openPath:undefined,points:rect.points,normals:rect.normals,mount:""});
  toast("Converted to rectangle · drag any side to adjust",{kind:"success",id:"rect",action:{label:"Undo",run:()=>{store.undo();settle()}}});
  offerMerge(next,fx.id);
 }
 function makeIcicle(fx){
  if(!fx||fx.locked)return;
  if(!fx.points.length){upsert("fixtures",{...fx,icicle:defaultDrop});return}
  const flat=toIcicle(fx.points,fx.normals);if(!flat)return;
  const next=upsert("fixtures",{...fx,points:flat.points,normals:flat.normals,mount:"",icicle:defaultDrop});
  toast("Converted to icicles · drag either end",{kind:"success",id:"icicle",action:{label:"Undo",run:()=>{store.undo();settle()}}});
  offerMerge(next,fx.id);
 }
 function makeStrand(fx){if(fx&&!fx.locked){const {icicle,...row}=fx;void icicle;upsert("fixtures",row)}}
 // Strand conversions for agents; `drop` is the longest icicle in inches.
 function convertStrand(key,to,drop){
  const fx=design.fixtures.find(x=>x.id===key);if(!fx||fx.locked)return;
  if(to==="strand"){makeStrand({...fx,fmFrequency:undefined});return}
  if(to==="rectangle"){const {icicle,...plain}=fx;void icicle;makeRectangle({...plain,fmFrequency:undefined});return}
  const dropM={6:icicleDrops[0],12:icicleDrops[1],18:icicleDrops[2]}[drop];
  if(isIcicle(fx)){if(dropM)upsert("fixtures",{...fx,icicle:dropM});return}
  const flat=toIcicle(fx.points,fx.normals);if(!flat)return;
  upsert("fixtures",{...fx,points:flat.points,normals:flat.normals,mount:"",fmFrequency:undefined,icicle:dropM||defaultDrop});
 }
 // The planner's state and actions, as the WebMCP tools in lib/agent-tools.js see them.
 function agentApi(){
  return {canEdit,addFixture:row=>{upsert("fixtures",row);reset();pick(row.id);setTab("Layout")},design,tab,tabs:tabs.map(t=>t[0]),view,views,selection,issues,patchText,show:lor,canUndo:store.canUndo,canRedo:store.canRedo,
   toggles:{night,allLightsOn:allOn,labels,wiring},
   select:list=>{reset();choose(list);if(list.length)setTab("Layout")},frame:key=>setTimeout(()=>frame(key),30),
   setVisible:setVisibleIds,setLocked:lockIds,updateLight:row=>upsert("fixtures",row),convert:convertStrand,remove:list=>{reset();choose(list);removeIds(list)},
   setTab,goView,setToggle:(k,v)=>({night:setNight,allLightsOn:setAllOn,labels:setLabels,wiring:setWiring})[k](v),
   undo:()=>store.undo(),redo:()=>store.redo()};
 }
 function fitToWindow(fx,win){
  if(!fx||!win||fx.locked)return;
  const next=upsert("fixtures",{...fx,openPath:undefined,points:win.points,normals:win.normals,mount:win.id});
  toast("Fitted to "+win.name,{kind:"success",id:"fit-win",action:{label:"Undo",run:()=>{store.undo();settle()}}});
  offerMerge(next,fx.id);
 }
 function tidyCable(cord){
  const editable=routes?.editableCable(cord,design)??cord;
  const {points,normals}=tidyWaypoints(cablePoints(editable,design),editable.normals);
  if(points.length>=editable.points.length){toast("Route is already clean",{id:"tidy"});return}
  upsert("cables",{...editable,points,normals});
  toast("Removed "+(editable.points.length-points.length)+" extra "+(editable.points.length-points.length===1?"bend":"bends"),{kind:"success",id:"tidy",action:{label:"Undo",run:()=>store.undo()}});
 }
 function copySelection(cut){
  const data=copyRows(design,selection);
  if(!data){setError("Select a light, plant or box to copy.");return}
  clip.current=data;pasteCount.current=0;
  const what=data.items.length===1?data.items[0].row.name:plural(data.items.length,"item");
  if(!cut){toast("Copied "+what,{kind:"success",id:"clipboard"});return}
  store.change(removeRows(design,data.items.map(i=>findRow(design,i.row.id)).filter(Boolean)));pick("");
  toast("Cut "+what,{id:"clipboard",action:{label:"Undo",run:()=>{store.undo();settle()}}});
 }
 // Paste at the pointer when it rests on a fresh spot, otherwise cleanly offset beside the originals.
 function paste(data=clip.current){
  if(!data)return;
  const hasGroundTree=data.items.some(i=>i.group==="plants"||(i.group==="fixtures"&&i.row.shape==="tree"));
  const at=data===clip.current?engine.current?.pointerPoint(hasGroundTree?{ignorePlants:true}:undefined):null;
  const tooClose=at&&Math.hypot(at.point[0]-data.anchor[0],at.point[2]-data.anchor[2])<.45;
  let place;
  if(at&&!tooClose){
   const targetPt=hasGroundTree?engine.current?.groundAt?.(at.point)||at.point:at.point;
   place={to:targetPt,normal:hasGroundTree?[0,1,0]:at.normal};
  }else{
   const step=data===clip.current?++pasteCount.current:1;
   const right=engine.current?.camAxes().right||[1,0,0];
   const spacing=hasGroundTree?1.5:.75;
   place={offset:right.map(v=>v*spacing*step)};
  }
  const result=pasteRows(design,data,{...place,ground:engine.current?.groundAt});
  if(result.error){setError(result.error);return}
  store.change(result.design);choose(result.ids);
  toast("Pasted "+(result.ids.length===1?result.design.fixtures.concat(result.design.plants||[],result.design.devices).find(r=>r.id===result.ids[0])?.name:plural(result.ids.length,"item")),{kind:"success",id:"clipboard",action:{label:"Undo",run:()=>{store.undo();settle()}}});
 }
 function duplicateMany(){const data=copyRows(design,selection);if(data)paste(data);else setError("Select a light, plant or box to duplicate.")}
 function selectAll(){choose([...design.fixtures.filter(x=>x.visible&&x.points.length).map(x=>x.id),...(design.plants||[]).filter(x=>x.visible).map(x=>x.id),...design.devices.filter(x=>x.point&&x.visible!==false).map(x=>x.id)])}
 // Arrow keys slide the selection across its surface: along a wall, or across the ground.
 function nudge(key,big){
  const axes=engine.current?.camAxes();if(!axes||!selection.length)return;
  const step=big?.25:.05,side=key==="ArrowLeft"||key==="ArrowRight",sign=key==="ArrowLeft"||key==="ArrowDown"?-1:1;
  store.change(current=>{
   const rows=selection.map(key=>findRow(current,key)).filter(hit=>hit&&!hit.row.locked).map(({group:kind,row})=>{
    const n=kind==="fixtures"&&row.shape==="run"?[0,0,1]:row.normal,wall=!!n&&Math.abs(n[1])<.55;
    let dir=side?axes.right:wall?[0,1,0]:axes.forward;
    if(side&&wall){const d=dir.reduce((t,v,i)=>t+v*n[i],0),flat=dir.map((v,i)=>v-n[i]*d),len=Math.hypot(...flat)||1;dir=flat.map(v=>v/len)}
    return {group:kind,row:translateRow(kind,row,dir.map(v=>v*step*sign),kind==="plants"?engine.current?.groundAt:null)};
   });
   return rows.length?applyRows(current,rows):current;
  },"nudge");
 }
 const lockButton=activeProp&&<button type="button" className="propLock" aria-label={activeProp.row.locked?"Unlock prop":"Lock prop"} title={activeProp.row.locked?"Unlock prop transforms":"Lock prop transforms"} onClick={toggleLock}><I n={activeProp.row.locked?"lock":"unlock"} size={15}/>{activeProp.row.locked?"Unlock":"Lock"}</button>;
 function edit(row,over={}){dlg({kind:"fixture",v:row||{...defaultFixture(),name:"New strand",state:"Planned",...over},existing:!!row})}
 function net(n){dlg({kind:"network",v:n||defaultNet(),existing:!!n})}
 function box(d,netId){dlg({kind:"device",v:d||defaultDevice(netId||design.networks[0]?.id),existing:!!d})}
 function openRecord(v){const fx=design.fixtures.find(x=>x.id===v),d=design.devices.find(x=>x.id===v),n=design.networks.find(x=>x.id===v);if(fx)edit(fx);else if(d)box(d);else if(n)net(n)}
 function cableForm(v,existing=false){dlg({kind:"cable",v:routes?.editableCable(v,design)??v,existing})}
 function plantLights(plant,fixture){dlg({kind:"dress",v:fixture||{...defaultFixture(),name:plant.name+" lights",zone:"Front yard",plant:plant.id,endPlant:plant.id,dressing:["deciduous","birch","winterberry"].includes(plant.kind)?"pendant":"wrap",branchA:0,branchB:4,drop:.8,turns:5,count:60,mount:"",points:[]}})}
 function placeEquipment(model){
  const m=hardware[model],protocol=m.net.includes("sacn")&&(!m.ports||m.net.length===1)?"sacn":m.net.includes("elor")?"elor":m.net[0];
  const n=design.networks.find(n=>n.protocol===protocol)||{...defaultNet(),protocol,name:protocol==="sacn"?"Show LAN":protocol==="lor"?"Regular":"Enhanced LOR",speed:protocol==="sacn"?0:protocol==="lor"?57600:500000,source:protocol==="sacn"?"Ethernet interface":"USB485-HS"};
  begin({...defaultDevice(n.id),model,name:m.name,newNetwork:n},"box")
 }
 function routeOutput(fx){const kind=fx.type==="ac"||fx.type==="relay"?"power":fx.type==="pixel"||fx.type==="rgbw"?"pixel":"dc";const cable={...defaultCable(kind),name:(d.name+" · "+fx.name).slice(0,160),from:"d/"+d.id,to:"f/"+fx.id,output:fx.port};begin(cable,"cable")}
 function routeDataLink(box,parentBox){
  const existing=design.cables.find(x=>cableGroup(x.kind)==="data"&&[x.from,x.to].includes("d/"+box.id)&&[x.from,x.to].includes("d/"+parentBox.id));
  if(existing){pick(existing.id);close();return}
  const network=design.networks.find(n=>n.id===box.net);
  const kind=dataCableKind(box,network);
  const cable={...defaultCable(kind),name:(parentBox.name+" → "+box.name).slice(0,160),from:"d/"+parentBox.id,to:"d/"+box.id};
  begin(cable,"cable");
 }
 function routeBoxCable(box,category){
  const network=design.networks.find(n=>n.id===box.net);
  const kind=category==="power"?(/^cmb/.test(box.model)?"dc":"power"):dataCableKind(box,network);
  const label=category==="power"?box.name+" power":box.name+" data";
  const cable={...defaultCable(kind),name:label.slice(0,160),from:"d/"+box.id,to:""};
  begin(cable,"cable");
 }
 function focusCable(cord){close();pick(cord.id)}
 function cancelPlacement(){reset();pick(returnSelection.current||"")}
 function placePlant(plant,point,repeatPlant=false){
  if(design.plants.length>=150&&!design.plants.some(row=>row.id===plant.id)){setError("This show already has 150 plantings.");return}
  upsert("plants",{...plant,point});pick(plant.id);setMobile(false);close();
  if(repeatPlant)setPending({...plant,id:id(),name:seriesName(plant.name,[...design.plants.map(p=>p.name),plant.name])});else reset()
 }
 function place(v,normal,meta={}){if(mode==="aim"){upsert("fixtures",aimAt(pending,v));reset();return}
 if(mode==="plant"){placePlant(pending,v,meta.shift);return}
 if(mode==="cable"){
  if(meta.plugId){
   if(!pending.from&&!draft.length){setPending(p=>({...p,from:meta.plugId}));return}
   if(!pending.to&&meta.plugId!==pending.from){
    const rawPts=[...(cableMeta.cableStart?[cableMeta.cableStart]:[]),...draft,v];
    const rawNorms=[...(pending.from?[null]:[]),...draftNormals.current,null];
    commitRoute({...pending,to:meta.plugId},rawPts,rawNorms);return;
   }
  }
  if(cableDraft.length<(pending.to?160:159)){draftNormals.current.push(lift?null:normal);setDraft(a=>[...a,[v[0],v[1]+lift,v[2]]])}
  return;
 }
 if(mode==="draw"){if(meta.close){addStrand([...draft,draft[0]],[...draftNormals.current,draftNormals.current[0]]);return}if(draft.length<160){draftNormals.current.push(normal);setDraft(a=>[...a,v])}return}
 if(mode==="prop"&&pending){
  // Flat props turn to face out of the wall they land on unless the turn was set by hand.
  const yaw=pending.shape==="flood"?pending.yaw:turn??wallYaw(normal)??pending.yaw??0,row={...pending,mount:"",normal,points:[v],yaw};
  const next=upsert("fixtures",row);pick(row.id);
  offerMerge(next,row.id);
  if(repeat||meta.shift)setPending({...pending,id:id(),name:seriesName(pending.name,design.fixtures.map(f=>f.name).concat(row.name))});else reset();return}
 if(mode==="box"){const {newNetwork,...row}=pending;if(newNetwork&&!design.networks.some(n=>n.id===newNetwork.id))store.change({...design,networks:[...design.networks,newNetwork],devices:[...design.devices,{...row,point:v,normal}]});else upsert("devices",{...row,point:v,normal})}else if(pending){const next=upsert("fixtures",{...pending,mount:"",normal,points:[v]});pick(pending.id);offerMerge(next,pending.id)}reset()}
 function begin(row,method){if(sceneProp(design,row.id)?.row.locked){setError("Unlock this prop to move it.");return}returnSelection.current=sel;close();setTab("Layout");setMobile(false);setSeries(false);setRepeat(false);setTurn(null);setPending(row);setDraft([]);setLift(0);draftNormals.current=[];setMode(method);setPlay(false);pick(row.id)}
 // Save a drawn strand. In a series the tool stays live with a fresh strand ready for the next one.
 function addStrand(points,normals,mount){
  if(!pending)return;
  if(design.fixtures.length>=300&&!design.fixtures.some(f=>f.id===pending.id)){setError("This show already has 300 fixtures.");return}
  // A double-click lands two clicks on one spot; keep one of them.
  const keep=points.map((p,i)=>!i||Math.hypot(...p.map((n,k)=>n-points[i-1][k]))>.01),pts=points.filter((_,i)=>keep[i]);
  if(pts.length<2)return;
  if(pts.length>160){setError("A strand can have up to 160 points. Remove a point before closing the loop.");return}
  const row={...pending,mount:mount||"",points:pts,normal:undefined,normals:mount?undefined:normals?.filter((_,i)=>keep[i]),plant:undefined,endPlant:undefined,dressing:undefined};
  const path=routes?routes.fixture(row):row.points;
  if(series&&spacing)row.count=lightCount(measuredLength(path)??routeLength(row.points),spacing);
  const next=upsert("fixtures",row);pick(row.id);setDraft([]);draftNormals.current=[];
  if(!series){reset();offerMerge(next,row.id);return}
  toast("Added "+row.name+" · "+row.count+" lights",{kind:"success",id:"strand",action:{label:"Undo",run:()=>store.undo()}});
  setPending({...pending,id:id(),name:seriesName(preset,[...design.fixtures.map(f=>f.name),row.name])});
 }
 function finish(){
  if(mode==="draw"){addStrand(draft,[...draftNormals.current]);return}
  if(!pending||cableDraft.length<2)return;
  const rawNormals=[...(pending.from?[null]:[]),...draftNormals.current,...(pending.to?[null]:[])];
  commitRoute(pending,cableDraft,rawNormals);
 }
 function commitRoute(cable,points,normals){
  const row=finishCableRoute(cable,points,normals);
  if(!row){toast("Choose two distinct cable endpoints.");return}
  upsert("cables",row);pick(row.id);reset();
  if(routes?.cable(row,design)?.obstructed)toast("Drag the red span around the corner to clear it",{id:"cord-blocked"});
 }
 function strandFor(name){const p=strandPresets.find(v=>v[0]===name)||strandPresets[0];return {name:seriesName(p[0],design.fixtures.map(f=>f.name)),type:p[2],count:p[3],color:p[4]}}
 function choosePreset(name){setPresetName(name);setSpacing(presetSpacing[name]??spacing);if(pending)setPending({...pending,...strandFor(name)})}
 function editPoint(action,index,point,normal){
  const cable=mode==="cableEdit",target=cable&&c?routes?.editableCable(c,design):f;
  if(!target)return;
  const row=editRoutePoint(target,action,index,point,normal,lift);
  const group=cable?"cables":"fixtures";
  if(row){const next=upsert(group,row);if(group==="fixtures")offerMerge(next,row.id)}
 }
 function saveCable(row,redraw){
  if(redraw){begin(row,"cable");return}
  const {inferred,...saved}=row;
  upsert("cables",saved);pick(saved.id);close();
 }
 function saveFixture(row,method){
  if(method){begin(row,method);return}
  upsert("fixtures",row);pick(row.id);close();
 }
 const strandMeters=f?.shape==="run"?(measuredLength(routes?.fixture(f))??routeLength(f.points)):null;
 function remove(group,v){dlg({kind:"confirm",title:"Remove "+v.name+"?",detail:group==="networks"?"Boxes on this network will also be removed. Their fixtures will be kept as unpatched.":group==="devices"?"Fixtures assigned to this box will be kept as unpatched.":group==="plants"?"Mounted lights will stay at their current positions.":"Remove this item from the design?",action:()=>{
 if(group==="cables"&&v.inferred){const fx=design.fixtures.find(f=>"f/"+f.id===v.to);if(fx)upsert("fixtures",{...fx,autoCord:false});pick("");close();removed(v);return}
 let updated={...design,[group]:design[group].filter(x=>x.id!==v.id)};
 if(group==="devices"||group==="networks"){const removed=new Set(group==="networks"?design.devices.filter(d=>d.net===v.id).map(d=>d.id):[v.id]);
 updated.devices=updated.devices.filter(d=>!removed.has(d.id)).map(d=>removed.has(d.parent)?{...d,parent:""}:d);updated.networks=updated.networks.map(n=>removed.has(n.bridge)?{...n,bridge:""}:n);updated.fixtures=updated.fixtures.map(f=>removed.has(f.device)?{...f,device:""}:f)}
 if(group==="plants")updated.fixtures=updated.fixtures.map(f=>f.plant===v.id||f.endPlant===v.id?{...f,plant:undefined,endPlant:undefined,dressing:undefined}:f);if(group==="cables")updated.fixtures=updated.fixtures.map(f=>[v.from,v.to].includes("f/"+f.id)&&[v.from,v.to].includes("d/"+f.device)?{...f,autoCord:false}:f);if(group==="fixtures"&&v.visualGroup){const left=updated.fixtures.filter(f=>f.visualGroup===v.visualGroup);if(left.length<=1)updated.fixtures=updated.fixtures.map(f=>f.visualGroup===v.visualGroup?{...f,visualGroup:undefined}:f)}updated.cables=detachCables(design,updated);
 store.change(updated);pick("");close();removed(v)}})}
 function chooseProject(){setProjectName(design.name);dlg({kind:"project"})}
 function importFile(e){const item=e.target.files[0];e.target.value="";if(!item)return;if(item.size>900000){setError("Project exceeds 900 KB.");return}item.text().then(t=>{const data=showSchema.parse(JSON.parse(t));store.create({...data,name:data.name.slice(0,145)+" (imported)"});close();toast("Imported "+data.name,{kind:"success"})}).catch(()=>setError("Could not import this file. Choose a Lampey Lights project JSON."))}
 // Centre of an item in model space, used to frame it with the camera.
 function centre(key){
  const fx=design.fixtures.find(x=>x.id===key),box=design.devices.find(x=>x.id===key),plant=design.plants?.find(x=>x.id===key),cord=sceneCables(design).find(x=>x.id===key);
  const pts=fx?fx.points:box?.point?[box.point]:plant?[[plant.point[0],plant.point[1]+plant.height/2,plant.point[2]]]:cord?cablePoints(cord,design):[];
  return pts.length?[0,1,2].map(k=>pts.reduce((n,q)=>n+q[k],0)/pts.length):null;
 }
 function frame(key){const point=key?centre(key):many?selectionCentre(design,selection):sel&&centre(sel);if(point)engine.current?.focus(point)}
 function select(key){reset();pick(key);setMobile(false)}
 function setVisible(group,rows,on){
  const ids=new Set(rows.map(r=>r.id));
  store.change({...design,[group]:design[group].map(v=>ids.has(v.id)?{...v,visible:on}:v)});
 }
 function duplicate(){
  const data=copyRows(design,selection);
  if(data){paste(data);return}
  if(f&&!f.plant){const copy={...f,locked:false,id:id(),name:(f.name+" copy").slice(0,160),device:"",autoCord:undefined};
   edit(null,{...copy,points:[],mount:f.mount||"porch.fascia",normal:undefined,normals:undefined})}
  else if(p)begin({...p,locked:false,id:id(),name:(p.name+" copy").slice(0,160)},"plant");
 }
 function editSelection(){if(f)edit(f);else if(d)box(d);else if(p)dlg({kind:"plant",v:p});else if(c)cableForm(c,true)}
 function removeMany(){removeIds(selection)}
 function removeIds(list){const rows=rowsFor(list),what=plural(rows.length,"item");dlg({kind:"confirm",title:"Remove "+what+"?",detail:"Mounted and patched lights stay in the show.",action:()=>{store.change(removeRows(design,rows));pick("");close();toast("Removed "+what,{action:{label:"Undo",run:()=>store.undo()}})}})}
 function lockMany(on){lockIds(selection,on)}
 function lockIds(list,on){store.change(current=>applyRows(current,list.map(key=>findRow(current,key)).filter(Boolean).map(({group:kind,row})=>({group:kind,row:{...row,locked:on}}))))}
 // Show or hide any mix of lights, plants, boxes and cables by id.
 function setVisibleIds(ids,on){
  const want=new Set(ids),flip=rows=>rows&&rows.map(v=>want.has(v.id)&&(v.visible!==false)!==on?{...v,visible:on}:v);
  store.change(current=>({...current,fixtures:flip(current.fixtures),plants:flip(current.plants),devices:flip(current.devices),cables:flip(current.cables)}));
  if(!on)toast("Hid "+plural(ids.length,"item"),{id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}});
 }
 function showMany(on){setVisibleIds(selection,on)}
 function unhideAll(){
  const next={
   ...design,
   fixtures:design.fixtures.map(v=>v.visible===false?{...v,visible:true}:v),
   plants:(design.plants||[]).map(v=>v.visible===false?{...v,visible:true}:v),
   devices:design.devices.map(v=>v.visible===false?{...v,visible:true}:v),
   cables:(design.cables||[]).map(v=>v.visible===false?{...v,visible:true}:v)
  };
  store.change(next);
  toast("Unhid all items",{kind:"success",id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}});
 }
 function hideUnpatched(){
  const unused=design.fixtures.filter(x=>x.visible!==false&&!x.device);
  if(!unused.length){toast("All visible lights are patched",{id:"visibility"});return}
  setVisible("fixtures",unused,false);
  toast("Hid "+plural(unused.length,"unpatched light"),{id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}});
 }
 function removeSelection(){if(many){removeMany();return}if(f)remove("fixtures",f);else if(d)remove("devices",d);else if(p)remove("plants",p);else if(c)remove("cables",c)}
 function toggleSelection(){
  if(many){showMany(!rowsFor(selection).some(r=>r.row.visible!==false));return}
  if(f){const next=!f.visible;setVisible("fixtures",[f],next);if(!next)toast("Hid "+f.name,{id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}})}
  else if(d){const next=d.visible===false;setVisible("devices",[d],next);if(!next)toast("Hid "+d.name,{id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}})}
  else if(p){const next=!p.visible;setVisible("plants",[p],next);if(!next)toast("Hid "+p.name,{id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}})}
  else if(c&&!c.inferred){const next=!c.visible;setVisible("cables",[c],next);if(!next)toast("Hid "+c.name,{id:"visibility",action:{label:"Undo",run:()=>{store.undo();settle()}}})}
 }
 function goView(name){setView(name);engine.current?.preset(name)}
 function back(){if(!draft.length)return;draftNormals.current.pop();setDraft(a=>a.slice(0,-1))}
 function chooseTool(next){if(next!==tool){setTool(next);setDraft([]);draftNormals.current=[]}}
 function drawStrand(name=preset){
  if(name!==preset){setPresetName(name);setSpacing(presetSpacing[name]??spacing)}
  begin({...defaultFixture(),zone:"Front yard",mount:"",points:[],...strandFor(name)},"draw");setSeries(true);
 }
 function toggleFull(){if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>{})}
 function openPanel(){if(window.matchMedia("(max-width:720px),(max-height:520px)").matches)setMobile(true);else setPanel(true)}
 function findInScene(){openPanel();setTimeout(()=>searchBox.current?.focus(),60)}
 const undo=()=>{if(store.canUndo){store.undo();settle()}},redo=()=>{if(store.canRedo)store.redo()};
 const exportProject=()=>{saveFile(design.name+".json",JSON.stringify(design,null,2),"application/json");toast("Exported "+design.name,{kind:"success"})};

 keys.current=e=>{
  if(e.defaultPrevented||e.target.closest?.('[role="menu"]'))return;
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
  if(mod&&k==="k"){e.preventDefault();if(dialog?.kind==="palette")close();else if(!dialog)dlg({kind:"palette"});return}
  if(dialog||e.target.closest?.("input,textarea,select,[contenteditable=true]"))return;
  if(e.key==="Escape"){if(mode==="cable"||mode==="box"){cancelPlacement();return}if(engine.current?.selectedWaypoint()){engine.current.clearWaypoint();if(!c)return}if(!selection.length)setBoxTool(false);reset();pick("");setMobile(false);return}
  if(mod){
   if(tab==="Show")return;
   const editing=tab==="Layout"&&mode==="select",text=!!window.getSelection?.()?.toString();
   if(k==="z"){e.preventDefault();e.shiftKey?redo():undo()}else if(k==="y"){e.preventDefault();redo()}
   else if(!editing)return;
   else if(k==="d"&&(many||f||p||d)){e.preventDefault();many?duplicateMany():duplicate()}
   else if((k==="c"||k==="x")&&selection.length&&!text){e.preventDefault();copySelection(k==="x")}
   else if(k==="v"&&clip.current){e.preventDefault();paste()}
   else if(k==="a"){e.preventDefault();selectAll()}
   return}
  // Arrow keys + Alt ↑↓ nudge a selected cable/strand waypoint with fine control.
  if(tab==="Layout"&&(mode==="select"||mode==="edit")&&e.key.startsWith("Arrow")&&engine.current?.selectedWaypoint()){
   e.preventDefault();engine.current.nudgeWaypoint(e.key,e.shiftKey,e.altKey);return;
  }
  if(e.altKey)return;
  if(["1","2","3","4","5"].includes(e.key)&&!(tab==="Layout"&&mode==="draw")){setTab(tabs[e.key-1][0]);return}
  if(e.key==="?"){dlg({kind:"shortcuts"});return}
  if(tab!=="Layout")return;
  const onControl=e.target.closest?.("button,a,summary");
  if(mode==="draw"&&/^[1-8]$/.test(e.key)){chooseTool(toolKeys[e.key-1]);return}
  if(mode==="prop"&&pending&&pending.shape!=="flood"&&"[],.".includes(e.key)){e.preventDefault();
   if(e.key==="["||e.key==="]")setPending({...pending,size:Number(Math.max(.1,Math.min(20,pending.size*(e.key==="]"?1.1:1/1.1))).toFixed(2))});
   else setTurn(t=>{const next=(t??pending.yaw??0)+(e.key==="."?15:-15);return next>180?next-360:next< -180?next+360:next});return}
  if(mode==="draw"||mode==="cable"){if(e.key==="Enter"&&!onControl){e.preventDefault();finish()}else if(e.key==="Backspace"){e.preventDefault();back()}return}
  if(mode==="edit"){if((e.key==="Delete"||e.key==="Backspace")&&engine.current?.selectedWaypoint()){e.preventDefault();engine.current.removeSelectedWaypoint()}return}
  if(mode!=="select")return;
  if(e.key===" "){if(!onControl){e.preventDefault();if(lor.activeSeq)lor.setPlaying(v=>!v);else setPlay(v=>!v)}return}
  if(e.key==="Enter"){if(!onControl&&sel&&!many)editSelection();return}
  if(e.key.startsWith("Arrow")&&selection.length){e.preventDefault();nudge(e.key,e.shiftKey);return}
  if(e.key==="Delete"||e.key==="Backspace"){if(engine.current?.selectedWaypoint()){e.preventDefault();engine.current.removeSelectedWaypoint();return}if(sel){e.preventDefault();removeSelection()}return}
  const run={n:()=>setNight(v=>!v),o:()=>setAllOn(v=>!v),l:()=>setLabels(v=>!v),w:()=>setWiring(v=>!v),t:()=>dlg({kind:"tools",tab:"Lights"}),d:()=>drawStrand(),f:()=>frame(),r:()=>goView("Street"),e:()=>{if(!many)editSelection()},b:()=>setBoxTool(v=>!v),g:()=>setAxes(v=>!v),h:toggleSelection,"[":()=>setPanel(v=>!v),"/":findInScene,"+":()=>engine.current?.zoom(.8),"=":()=>engine.current?.zoom(.8),"-":()=>engine.current?.zoom(1.25)}[k];
  if(run){e.preventDefault();run()}
 };

 const sizeAndRotation=activeProp&&<SizeAndRotation onTransform={(op,amount)=>propTransform(activeProp,op,amount)}/>;
 const controllerProps=d&&{box:d,canEdit,transform:<TransformMenu disabled={d.locked||!canEdit}>
  <TransformAction icon="pin" onSelect={()=>begin(d,"box")}>{d.point?"Move":"Place"}</TransformAction>
  {sizeAndRotation}
 </TransformMenu>,routes,design,issues,lockButton,toggleVisible:toggleSelection,save:v=>upsert("devices",{...d,name:v.name,model:v.model,unit:v.unit,net:v.net,ip:v.ip,portCount:v.portCount}),close:()=>{close();pick("")},edit:()=>box(d),details:()=>dlg({kind:"controller"}),route:routeOutput,routeData:parent=>routeDataLink(d,parent),routePower:()=>routeBoxCable(d,"power"),routeDataNew:()=>routeBoxCable(d,"data"),selectCable:focusCable,editCable:c=>cableForm(c,true),assign:(id,port)=>{const result=planPatch(design,id,d.id,port);if(result.error)setError(result.error);else store.change(applyPatch(design,result.fixture))},toggle:port=>{const ports=d.offPorts||[];upsert("devices",{...d,offPorts:ports.includes(port)?ports.filter(n=>n!==port):[...ports,port]})}};
 const historyAdd=r=>edit(null,{name:r[1]||r[0],reference:r[0],zone:/porch|driveway/i.test(r[2])?r[2]:"Unsorted",notes:r[2],state:/bad|unknown|something plugged/i.test(r.join(" "))?"Needs check":"Planned",type:/pixie/i.test(r.join(" "))?"pixel":/floo[d t]|Box 28/i.test(r.join(" "))?"dc":"ac",shape:/floo[d t]|Box 28/i.test(r.join(" "))?"flood":/pixie arch/i.test(r.join(" "))?"arch":"run",points:[],color:/blue/i.test(r[1])?"#88bbff":/red/i.test(r[1])?"#ff7773":"#ffd394"});
 const modeText={draw:"Click along the surface to draw the strand",plant:"Click the ground to place the planting",aim:"Click where the beam should land",edit:"Drag dots to reshape · Hover line to add bend · Double-click dot to remove",prop:"Click a surface to place the fixture"}[mode]||"Click a surface";
 const points=mode==="draw"?draft.length:null;
 const status=saveKind(store.status);
 // Shared trailing tools for the selection bar.
 const tail=(row,group,canCopy)=><><span className="divider"/>{lockButton}<Tool n="target" label="Frame in view" tip="Frame · F" action={()=>frame()}/>{canCopy&&<Tool n="copy" label="Duplicate" tip="Duplicate · Ctrl D" action={duplicate}/>}{group&&<Tool n={row.visible?"eye":"eyeOff"} label={row.visible?"Hide":"Show"} tip={(row.visible?"Hide":"Show")+" · H"} action={toggleSelection}/>}<Tool n="trash" label="Remove" tip="Remove · Del" className="dangerTool" action={removeSelection}/><Tool n="x" label="Deselect" tip="Deselect · Esc" action={()=>pick("")}/></>;

 const palette=()=>{
  const layout=fn=>()=>{setTab("Layout");fn()};
  return [
   {group:"Actions",label:"Open toolbox",icon:"plus",keys:"T",run:()=>dlg({kind:"tools",tab:"Lights"})},
   {group:"Actions",label:"Draw strand",icon:"draw",keys:"D",run:()=>drawStrand()},
   {group:"Actions",label:"Add planting",icon:"tree",run:layout(()=>dlg({kind:"tools",tab:"Garden"}))},
   {group:"Actions",label:"Route cable",icon:"cable",run:()=>dlg({kind:"tools",tab:"Cables"})},
   {group:"Actions",label:"Add equipment",icon:"box",run:()=>dlg({kind:"tools",tab:"Equipment"})},
   {group:"Actions",label:play?"Stop preview":"Preview show",icon:play?"pause":"play",keys:"Space",run:layout(()=>setPlay(v=>!v))},
   {group:"Actions",label:"Undo",icon:"undo",keys:"Ctrl Z",run:undo},{group:"Actions",label:"Redo",icon:"redo",keys:"Ctrl Shift Z",run:redo},
   {group:"Actions",label:"Projects",icon:"folder",run:chooseProject},
   {group:"Actions",label:"Export project",icon:"download",run:exportProject},
   {group:"Actions",label:"Import project",icon:"upload",run:()=>file.current.click()},
   {group:"Actions",label:"Export patch CSV",icon:"download",run:()=>routes?exportPatch(design,routes):setError("The property is still loading.")},
   {group:"Actions",label:"Print labels",icon:"printer",run:()=>window.print()},
   {group:"Actions",label:"Keyboard shortcuts",icon:"keyboard",keys:"?",run:()=>dlg({kind:"shortcuts"})},
   ...tabs.map(([t,icon],i)=>({group:"Go to",label:t,icon,keys:String(i+1),run:()=>setTab(t)})),
   {group:"View",label:night?"Switch to daylight":"Switch to night",icon:night?"sun":"moon",keys:"N",run:layout(()=>setNight(v=>!v))},
   {group:"View",label:allOn?"Return lights to show":"Turn all lights on",icon:"bulb",keys:"O",run:layout(()=>setAllOn(v=>!v))},
   {group:"View",label:labels?"Hide labels":"Show labels",icon:"tag",keys:"L",run:layout(()=>setLabels(v=>!v))},
   {group:"View",label:wiring?"Hide wiring":"Show wiring",icon:"network",keys:"W",run:layout(()=>setWiring(v=>!v))},
   {group:"View",label:full?"Exit full screen":"Full screen",icon:full?"shrink":"expand",run:toggleFull},
   ...(tab==="Layout"?views.map(v=>({group:"Camera",label:v+" view",icon:"camera",run:()=>goView(v)})):[]),
   ...design.fixtures.map(x=>({group:"Scene",label:x.name,hint:x.zone,color:x.color,run:layout(()=>{select(x.id,"fixtures");setTimeout(()=>frame(x.id),60)})})),
   ...design.devices.map(x=>({group:"Scene",label:x.name,hint:hardware[x.model].name,icon:"box",run:layout(()=>{select(x.id,"devices");setTimeout(()=>frame(x.id),60)})})),
   ...(design.plants||[]).map(x=>({group:"Scene",label:x.name,hint:species[x.kind],icon:"tree",run:layout(()=>{select(x.id,"plants");setTimeout(()=>frame(x.id),60)})})),
   ...(design.cables||[]).map(x=>({group:"Scene",label:x.name,hint:cableKinds[x.kind].name,icon:"cable",run:layout(()=>{select(x.id,"cables");setTimeout(()=>frame(x.id),60)})})),
   ...design.networks.map(x=>({group:"Scene",label:x.name,hint:"Network",icon:"network",run:()=>{setTab("Network");net(x)}}))
  ];
 };

 return <><div className="appShell" data-tab={tab}>
 <header className="top">
  <div className="brand"><img src="/favicon.svg" alt=""/><b>Lampey Lights</b></div>
  <nav aria-label="Workspace" style={{"--i":tabs.findIndex(t=>t[0]===tab)}}>{tabs.map(([t,n])=><button key={t} className={t===tab?"active":""} aria-current={t===tab?"page":undefined} onClick={()=>setTab(t)}><I n={n}/><span>{t}</span></button>)}</nav>
  <div className="rightTop">
   <button className="paletteBtn" aria-label="Open command palette" onClick={()=>dlg({kind:"palette"})}><I n="search" size={15}/><span>Search</span><Kbd>Ctrl K</Kbd></button>
   <div className="history"><Tool n="undo" label="Undo" tip="Undo · Ctrl Z" pos="down" action={undo} disabled={!store.canUndo}/><Tool n="redo" label="Redo" tip="Redo · Ctrl Shift Z" pos="down" action={redo} disabled={!store.canRedo}/></div>
   {canEdit?<button className={"saveStatus "+status} onClick={store.conflict?chooseProject:store.retry}><i/><span>{store.status}</span></button>:<button className="saveStatus viewOnly" onClick={askToSignIn}><I n="eye" size={14}/><span>View only</span></button>}
   <AccountButton auth={auth} open={v=>dlg({kind:"account",view:v})}/>
   <button className="projectBtn" aria-label={"Projects, current: "+design.name} onClick={chooseProject}><I n="folder"/><span>{design.name}</span><I n="down" size={14}/></button>
   <Tool n="keyboard" label="Keyboard shortcuts" tip="Shortcuts · ?" pos="down-end" className="helpBtn" action={()=>dlg({kind:"shortcuts"})}/>
  </div>
 </header>
 <div style={tab==="Layout"?undefined:{display:"none"}} className={"workspace"+(panel?"":" collapsed")}>
  <SceneList design={design} routes={routes} sel={sel} selection={selection} selectIds={ids=>{reset();choose(ids)}} toggleId={key=>{reset();togglePick(key)}} setVisibleIds={setVisibleIds} search={search} setSearch={filter} searchRef={searchBox} issues={issues} select={select} frame={key=>{select(key);setTimeout(()=>frame(key),30)}} setVisible={setVisible} unhideAll={unhideAll} hideUnpatched={hideUnpatched} hover={setHover} openToolbox={()=>dlg({kind:"tools",tab:"Lights"})} collapse={()=>setPanel(false)} closeMobile={()=>setMobile(false)} open={mobile}/>
  {mobile&&<div className="scrim" onClick={()=>setMobile(false)}/>}
  <main className="editor"><h1 className="srOnly">Property layout</h1>
  <section data-mode={mode} className={"viewport "+(night?"night":"day")+(play?" playing":"")}>
   <div className="sky" aria-hidden="true"><i className="skyNight"/><i className="skyDay"/><i className="stars"/></div>
   <Viewport state={sceneState} engine={engine} events={{propTransform,propDrop,propPreview:target=>setDragPreview(target?{...target,base:design}:null),pick(v,o){if(o?.toggle)togglePick(v);else pick(v)},selectPoint:setActivePt,selectMany,editLine,editRect,ready:geometry=>{setRoutes(geometry);setReady(true)},fail:setError,place,finish,shape:({points,normals,mount})=>addStrand(points,normals,mount),editPoint}}/>
   <div className="viewBar">
    <div className="barGroup">
     <Tool n="sidebar" label="Show scene panel" tip="Scene panel · [" pos="down-start" className="glassBtn panelBtn" action={openPanel}/>
     <label className="camera"><I n="camera" size={15}/><select disabled={!ready} aria-label="Camera view" value={view} onChange={e=>goView(e.target.value)}>{views.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
     {wiring&&<div className="glass wireFilter" role="group" aria-label="Cable filter">{[["all","All"],["power","Power"],["data","Data"],["pixel","Pixel"]].map(([k,label])=><button type="button" key={k} className={wiringFilter===k?"on":""} aria-pressed={wiringFilter===k} onClick={()=>setWiringFilter(k)}>{label}</button>)}</div>}
    </div>
    <div className="barGroup end">
     <div className="glass"><Tool n={night?"moon":"sun"} label={night?"Switch to daylight":"Switch to night"} tip={(night?"Night":"Daylight")+" · N"} pos="down" active={night} action={()=>setNight(!night)}/><Tool n="bulb" label={allOn?"Return lights to show":"Turn all lights on"} tip={(allOn?"All on":"All lights on")+" · O"} pos="down" active={allOn} action={()=>setAllOn(!allOn)}/><Tool n="tag" label="Show labels" tip="Labels · L" pos="down" active={labels} action={()=>setLabels(!labels)}/><Tool n="network" label="Show wiring" tip="Wiring · W" pos="down" active={wiring} action={()=>setWiring(!wiring)}/><Tool n="move" label="Show move arrows" tip="Move arrows · G" pos="down" active={axes} action={()=>setAxes(!axes)}/></div>
     <div className="glass zoomTools"><Tool n="zoomOut" label="Zoom out" tip="Zoom out · −" pos="down" action={()=>engine.current?.zoom(1.25)}/><Tool n="zoomIn" label="Zoom in" tip="Zoom in · +" pos="down" action={()=>engine.current?.zoom(.8)}/><Tool n="home" label="Reset camera" tip="Reset camera · R" pos="down" action={()=>goView("Street")}/><Tool n={full?"shrink":"expand"} label={full?"Exit full screen":"Full screen"} pos="down-end" action={toggleFull}/></div>
     <button className={"preview "+((lor.activeSeq?lor.playing:play)?"playing":"")} aria-pressed={lor.activeSeq?lor.playing:play} data-tip="Space" data-tip-pos="down-end" onClick={()=>lor.activeSeq?lor.setPlaying(v=>!v):setPlay(!play)}><I n={(lor.activeSeq?lor.playing:play)?"pause":"play"} size={14}/><span>{(lor.activeSeq?lor.playing:play)?"Stop":lor.activeSeq?"Play show":"Preview"}</span>{(lor.activeSeq?lor.playing:play)&&<span className="eq" aria-hidden="true"><i/><i/><i/></span>}</button>
    </div>
   </div>
   {!ready&&<div className="loading" role="status"><Bulbs/>Loading property</div>}
   <div className="stageBottom">
    {many&&mode==="select"&&(()=>{const rows=rowsFor(selection),locks=rows.filter(r=>r.group!=="cables"),locked=locks.length>0&&locks.every(r=>r.row.locked),shown=rows.some(r=>r.row.visible!==false),fxRows=rows.filter(r=>r.group==="fixtures"&&r.row.points.length&&!r.row.plant&&!r.row.locked),sameShape=fxRows.length>=2&&fxRows.every(r=>r.row.shape===fxRows[0].row.shape),anyMerged=fxRows.some(r=>r.row.visualGroup),allOneGroup=sameShape&&fxRows[0].row.visualGroup&&fxRows.every(r=>r.row.visualGroup===fxRows[0].row.visualGroup);const icicles=fxRows.filter(r=>isIcicle(r.row));const rigid=rows.map(r=>sceneProp(design,r.row.id)).find(prop=>prop&&!prop.row.locked);return <div className="selection" key="many"><span className="selIcon"><I n="layers"/></span><div className="selText"><strong>{rows.length} selected</strong><small>{describeRows(rows)}</small></div>
     {(sameShape||anyMerged||icicles.length>1||rigid)&&<TransformMenu disabled={!canEdit}>
      {sameShape&&!allOneGroup&&<TransformAction icon="layers" onSelect={()=>mergeVisually(fxRows.map(r=>r.row.id),fxRows[0].row.id)}>Merge visually</TransformAction>}
      {anyMerged&&<TransformAction icon="layers" onSelect={()=>unmergeVisually(fxRows.map(r=>r.row.id))}>Unmerge</TransformAction>}
      {icicles.length>1&&<DropLengths value={icicles.every(r=>r.row.icicle===icicles[0].row.icicle)?icicles[0].row.icicle:null} onChange={drop=>store.change(current=>setIcicleDrop(current,icicles.map(r=>r.row.id),drop))}/>}
      {rigid&&<SizeAndRotation onTransform={(op,amount)=>propTransform(rigid,op,amount)}/>}
     </TransformMenu>}
     <span className="divider"/>{locks.length>0&&<Tool n={locked?"lock":"unlock"} label={locked?"Unlock all":"Lock all"} action={()=>lockMany(!locked)}/>}<Tool n="target" label="Frame in view" tip="Frame · F" action={()=>frame()}/><Tool n="copy" label="Duplicate" tip="Duplicate · Ctrl D" action={duplicateMany}/><Tool n={shown?"eye":"eyeOff"} label={shown?"Hide":"Show"} tip={(shown?"Hide":"Show")+" · H"} action={toggleSelection}/><Tool n="trash" label="Remove" tip="Remove · Del" className="dangerTool" action={removeMany}/><Tool n="x" label="Deselect" tip="Deselect · Esc" action={()=>pick("")}/></div>})()}
    {!many&&f&&mode==="select"&&(()=>{
     const splitMatch=/^(.+?)\s*·\s*S\d+$/.exec(f.name);
     const siblings=splitMatch?design.fixtures.filter(x=>x.visible&&x.points.length&&x.name.startsWith(splitMatch[1]+" · S")):[];
     const strand=f.shape==="run"&&!f.plant;
     const isRect=strand&&fixtureRectangle(f);
     const star=strand&&!isIcicle(f)?starFromCircle(f.points,f.normals?.find(Boolean)||f.normal):null;
     const nearWin=strand&&f.points.length>=2&&!f.mount&&!isIcicle(f)?nearestWindowMount(f.points):null;
     const merged=visualGroupMembers(design,f);
     const overlap=!f.plant&&f.points.length?findOverlappingFixture(design,f.id):null;
     return <div className="selection" key={f.id}><i className="lamp big" style={{"--c":f.color}}/><div className="selText"><strong>{f.name}</strong><small>{patchText(f,design)} · {f.count} lights{f.shape==="run"&&f.points.length>1?" · "+(strandMeters===null?"Unmeasured":feet(strandMeters)):""}{f.fmFrequency?" · "+fmMessage(f.fmFrequency):""}{merged.length>1?` · Merged (${merged.length})`:""}</small></div>{merged.length>1&&<div className="mergePills" role="group" aria-label="Merged channels">{merged.map(m=><button key={m.id} type="button" className={m.id===f.id?"on":""} data-tip={m.name} onClick={()=>pick(m.id)}><i className="lamp" style={{"--c":m.color}}/></button>)}</div>}
     {siblings.length>1&&<button onClick={()=>choose(siblings.map(x=>x.id))}><I n="layers" size={15}/>Select all {siblings.length}</button>}
     <TransformMenu disabled={f.locked||!canEdit}>
      {f.shape==="wreath"&&<TransformSection>
       <TransformAction icon="star" onSelect={()=>upsert("fixtures",{...f,shape:"star"})}>Star</TransformAction>
      </TransformSection>}
      {(f.fmFrequency||isRect&&!isIcicle(f))&&<TransformSection>
       <TransformAction icon="matrix" onSelect={()=>dlg({kind:"fmSign",id:f.id})}>{f.fmFrequency?"Edit FM frequency…":"FM Sign…"}</TransformAction>
       {f.fmFrequency&&<TransformAction icon="rect" onSelect={()=>upsert("fixtures",{...f,fmFrequency:undefined})}>Back to rectangle</TransformAction>}
      </TransformSection>}
      {strand&&!f.fmFrequency&&<TransformSection>
       <TransformAction icon="tree" onSelect={()=>{const bush=strandToBush(f,engine.current?.groundAt);if(bush)upsert("fixtures",bush)}}>Bush net</TransformAction>
       {star&&<TransformAction icon="star" onSelect={()=>upsert("fixtures",{...f,...star,mount:""})}>Star</TransformAction>}
       {isIcicle(f)
        ?<TransformAction icon="strand" onSelect={()=>makeStrand(f)}>Plain strand</TransformAction>
        :<TransformAction icon="icicles" onSelect={()=>makeIcicle(f)}>Icicles</TransformAction>}
       {!isRect&&f.points.length>=2&&<TransformAction icon="rect" onSelect={()=>convertStrand(f.id,"rectangle")}>Rectangle</TransformAction>}
       {!f.points.length&&<TransformAction icon="rect" onSelect={()=>{begin({...f,icicle:undefined},"draw");chooseTool("rect")}}>Draw rectangle</TransformAction>}
       {isRect&&!isIcicle(f)&&<TransformAction icon="path" onSelect={()=>dlg({kind:"openRectangle",id:f.id,corners:JSON.stringify(f.points),order:rectangleSideOrder(isRect,engine.current?.projectCorners(f))})}>Remove a side…</TransformAction>}
       {isRect&&!isIcicle(f)&&<TransformAction icon="line" onSelect={()=>upsert("fixtures",{...f,mount:"",points:f.points.slice(0,2),normals:f.normals?.slice(0,2)})}>Straight strand</TransformAction>}
       {nearWin&&<TransformAction icon="magnet" onSelect={()=>fitToWindow(f,nearWin)}>Fit to {nearWin.name}</TransformAction>}
      </TransformSection>}
      {isIcicle(f)&&<DropLengths value={f.icicle} onChange={icicle=>upsert("fixtures",{...f,icicle})}/>}
      {!f.fmFrequency&&<TransformSection>
       {f.shape==="bushNet"&&<TransformAction icon="magnet" disabled={!bushChoices(f,design.plants).length} onSelect={()=>dlg({kind:"fitBush",id:f.id})}>Fit to bush…</TransformAction>}
       {f.shape==="bushNet"&&f.plant?<TransformAction icon="tree" onSelect={()=>upsert("fixtures",{...f,plant:undefined,endPlant:undefined})}>Detach from bush</TransformAction>
        :f.plant?<TransformAction icon="tree" onSelect={()=>plantLights(null,f)}>Mounting…</TransformAction>
        :!f.points.length?<TransformAction icon="pin" onSelect={()=>begin(f,f.shape==="run"?"draw":"prop")}>Place on model</TransformAction>
        :f.shape==="run"?<TransformAction icon="move" onSelect={()=>setMode("edit")}>Move points</TransformAction>
        :<TransformAction icon="move" onSelect={()=>begin(f,"prop")}>Move on model</TransformAction>}
       {f.shape==="flood"&&f.points.length>0&&<TransformAction icon="target" onSelect={()=>begin(f,"aim")}>Aim floodlight</TransformAction>}
       <TransformAction icon="settings" onSelect={()=>dlg({kind:"fixture",existing:true,v:f,transform:true})}>Shape &amp; placement…</TransformAction>
      </TransformSection>}
      {sizeAndRotation}
      {(overlap||merged.length>1)&&<TransformSection>
       {overlap&&<TransformAction icon="layers" onSelect={()=>mergeVisually([f.id,overlap.id],overlap.id)}>Merge with {overlap.name}</TransformAction>}
       {merged.length>1&&<TransformAction icon="layers" onSelect={()=>unmergeVisually([f.id])}>Unmerge</TransformAction>}
      </TransformSection>}
     </TransformMenu>
     <button onClick={()=>edit(f)}><I n="edit" size={15}/>Edit</button>{tail(f,"fixtures",!f.plant)}</div>})()}
    {!many&&mode==="select"&&p&&<div className="selection" key={p.id}><span className="selIcon"><I n="tree"/></span><div className="selText"><strong>{p.name}</strong><small>{species[p.kind]} · {feet(p.height)}</small></div><button onClick={()=>plantLights(p)}><I n="strand" size={15}/>Mount lights</button><button onClick={()=>dlg({kind:"plant",v:p})}><I n="edit" size={15}/>Edit</button><TransformMenu disabled={p.locked||!canEdit}>
      <TransformAction icon="move" onSelect={()=>begin(p,"plant")}>Move on model</TransformAction>
      {sizeAndRotation}
      <TransformAction icon="settings" onSelect={()=>dlg({kind:"plant",v:p,transform:true})}>Shape &amp; dimensions…</TransformAction>
     </TransformMenu>{tail(p,"plants",true)}</div>}
    {!many&&mode==="select"&&c&&(()=>{const cPath=routes?.cable(c,design),blocked=!!cPath?.obstructed,editable=routes?.editableCable(c,design)??c,ptSelected=activePt?.id===c.id;return <div className="selection" key={c.id}><i className="wire big" style={{"--c":blocked?"#ff5a67":c.color}}/><div className="selText"><strong>{c.name}</strong><small>{blocked?"Clips model · pull red span around corner":(c.inferred?"Estimated · ":"")+cordLabel(c,cPath)+" · "+cableKinds[c.kind].name}</small></div><button disabled={!canEdit} onClick={()=>cableForm(c,true)}><I n="edit" size={15}/>Edit</button><button aria-pressed={toolOpts.snap!==false} className={toolOpts.snap!==false?"on":""} onClick={()=>setToolOpts({...toolOpts,snap:toolOpts.snap===false})}><I n="magnet" size={15}/>Snap</button><TransformMenu disabled={!canEdit}>
      <TransformSection>{Object.entries({corners:"Straight",smooth:"Smooth",hanging:"Hanging"}).map(([style,name])=>
       <TransformAction key={style} icon={style===(c.style||"corners")?"check":"path"} disabled={style===(c.style||"corners")} onSelect={()=>upsert("cables",{...editable,style})}>{name}</TransformAction>)}</TransformSection>
      <TransformSection>
       <TransformAction icon="draw" onSelect={()=>begin(editable,"cable")}>Redraw route</TransformAction>
       {editable.points.length>2&&<TransformAction icon="route" onSelect={()=>tidyCable(c)}>Tidy route</TransformAction>}
       {ptSelected&&<TransformAction icon="minus" onSelect={()=>engine.current?.removeSelectedWaypoint()}>Remove point</TransformAction>}
      </TransformSection>
     </TransformMenu>{tail(c,c.inferred?null:"cables",false)}</div>})()}
    {lor.activeSeq&&mode==="select"&&<div className="showFloat">
     <button className={lor.playing?"primary":""} onClick={()=>lor.setPlaying(p=>!p)} aria-label={lor.playing?"Pause show":"Play show"}><I n={lor.playing?"pause":"play"} size={13}/></button>
     <Tool n="stop" label="Stop show" action={lor.stop}/>
     <strong title={lor.activeSeq.name}>{lor.activeSeq.name}</strong>
     <input type="range" min={0} max={lor.activeSeq.totalCentiseconds||100} value={Math.round(lor.currentCs)} onChange={e=>lor.scrub(Number(e.target.value))} aria-label="Scrub show"/>
     <span className="mono">{Math.floor(lor.currentCs/6000)}:{((lor.currentCs/100)%60).toFixed(1).padStart(4,"0")}</span>
     <button onClick={()=>setTab("Show")}>Timeline</button>
    </div>}
    {mode==="draw"&&pending?<DrawBar tool={sceneState.tool} setTool={chooseTool} opts={toolOpts} setOpts={setToolOpts} fixture={pending} setFixture={setPending} preset={preset} setPreset={choosePreset} spacing={spacing} setSpacing={setSpacing} series={series} points={draft.length} back={back} finish={finish} done={reset}/>:
    mode==="prop"&&pending?<PropBar fixture={pending} setFixture={setPending} turn={turn} setTurn={setTurn} repeat={repeat} setRepeat={setRepeat} cancel={reset}/>:
    mode==="cable"||mode==="box"||(mode==="select"&&d&&!many)?null:<div className={"dock"+(mode==="select"?"":" busy")} key={mode==="select"?"idle":"busy"}>{mode==="select"?<>
     <Tool n="cursor" label="Select" tip="Select · Esc" action={()=>{setBoxTool(false);pick("")}} active={!boxTool}/>
     <button className={boxTool?"on":""} aria-pressed={boxTool} data-tip="Box select · B (or Shift+drag)" onClick={()=>setBoxTool(v=>!v)}><I n="rect"/><span>Box select</span></button>
     <button data-tip="Draw strand · D" onClick={()=>drawStrand()}><I n="draw"/><span>Draw strand</span></button>
     <button data-tip="Toolbox · T" onClick={()=>dlg({kind:"tools",tab:"Lights"})}><I n="bulb"/><span>Lights</span></button>
     <button onClick={()=>dlg({kind:"tools",tab:"Garden"})}><I n="tree"/><span>Garden</span></button>
     <button onClick={()=>dlg({kind:"tools",tab:"Equipment"})}><I n="box"/><span>Equipment</span></button>
     <button onClick={()=>dlg({kind:"tools",tab:"Cables"})}><I n="cable"/><span>Cable</span></button>
    </>:<>
     <span className="modeText"><i className="pulse"/>{modeText}{points!==null&&<b>{points}</b>}</span>
     <button data-tip="Esc" onClick={reset}>{mode==="edit"?"Done":"Cancel"}</button>
    </>}</div>}
   </div>
   <div className="hint" hidden={mode==="cable"||mode==="box"}><span className="hintIdle">{activePt?"Drag arrows or Arrows to nudge · Alt ↑↓ height · Del removes point":c?"Drag dots to move · Hover wire to add bend · Click dot for arrows · Alt free":boxTool?"Drag a box to multi-select · Shift adds":many?"Drag arrows or Ctrl-drag to move · Ctrl/Alt + wheel to scale/turn all":f&&f.shape==="run"&&!f.plant&&!f.locked?(isIcicle(f)?"Drag either end bar to resize (Alt free) · Arrows or Ctrl-drag to move":fixtureRectangle(f)?"Drag any side bar to resize (Alt free) · Arrows or Ctrl-drag to move":"Drag arrows or Ctrl-drag to move"):activeProp&&!activeProp.row.locked?"Drag arrows or Ctrl-drag to move · Ctrl/Alt + wheel to scale/turn":"Shift-drag or Box select to multi-select · Click any wire to shape"}</span><span className="hintCtrl">Ctrl-drag any prop or strand to move · Drag wire dots to reshape</span></div>
  </section>
  {mode==="select"&&d&&!many&&<BoxBar box={d} canEdit={canEdit} move={()=>begin(d,"box")} power={controllerProps.routePower} data={controllerProps.routeDataNew} inspect={controllerProps.details} deselect={()=>pick("")}/>}
  {mode==="cable"&&pending&&<RoutingBar cable={pending} ends={cableMeta.ends} setEnd={(key,value)=>setPending(row=>({...row,[key]:value}))}
   snap={toolOpts.snap!==false} toggleSnap={()=>setToolOpts({...toolOpts,snap:toolOpts.snap===false})} lift={lift} setLift={setLift}
   back={back} canBack={draft.length>0} finish={finish} canFinish={cableDraft.length>=2} cancel={cancelPlacement}/>}
  {mode==="box"&&pending&&<div className="routingBar" aria-label="Place equipment"><div className="routingIdentity"><I n="move"/><strong>{pending.name}</strong></div><span>Click a surface to place</span><button onClick={cancelPlacement}>Cancel</button></div>}
  </main></div>
 {tab==="Layout"?null:tab==="Show"?<ShowStudio lor={lor} design={design} groundAt={(x,z)=>{const hit=engine.current?.groundAt?.([x,0.2,z])||engine.current?.groundAt?.([x,-1.4,z]);return hit?hit[1]:undefined}} onImportDesign={next=>store.change(next)} confirm={o=>dlg({kind:"confirm",...o,action:()=>{close();o.action()}})} onWatch3D={()=>setTab("Layout")} onOpenMatrix={()=>setTab("Matrix")} toast={toast}/>:tab==="Matrix"?<ChannelMatrix key={store.id} design={design} issues={issues} lor={lor} change={store.change} editBox={box} editFixture={edit} addBox={()=>design.networks.length?box():net()} notify={(message,error,undoable)=>toast(message,{kind:error?"error":"success",id:"matrix-patch",action:undoable?{label:"Undo",run:()=>{store.undo();settle()}}:null})}/>:tab==="Network"?<Network design={design} issues={issues} editNet={net} editBox={box} open={openRecord} locate={d=>{begin(d,"box")}}/>:<Patch routes={routes} design={design} issues={issues} edit={edit} open={openRecord} setState={(fx,state)=>upsert("fixtures",{...fx,state})} historyAdd={historyAdd}/>}
 <input type="file" hidden ref={file} accept=".json,application/json" onChange={importFile}/>
 {dialog?.kind==="palette"&&<CommandPalette items={palette()} close={close}/>}
 {dialog?.kind==="shortcuts"&&<Shortcuts close={close}/>}
 {dialog?.kind==="account"&&<AccountDialog auth={auth} view={dialog.view} setView={v=>dlg({kind:"account",view:v})} close={close} toast={toast}/>}
 {dialog?.kind==="tools"&&<Toolbox engine={engine} dropPlant={placePlant} openLayout={()=>setTab("Layout")} initial={dialog.tab} close={close} equipment={placeEquipment} cable={k=>cableForm(defaultCable(k))} plant={k=>begin(newPlant(k),"plant")} light={([name,shape,type,count,color])=>{const v={...defaultFixture(),name,zone:"Front yard",shape,type,count,color,mount:"porch.fascia",points:[]};if(shape==="run"){close();drawStrand(name)}else begin(v,"prop")}}/>}
 {dialog?.kind==="cable"&&<CableForm initial={dialog.v} existing={dialog.existing} transform={dialog.transform} design={design} close={close} remove={()=>remove("cables",dialog.v)} commit={saveCable}/>}
 {dialog?.kind==="plant"&&<PlantForm initial={dialog.v} transform={dialog.transform} close={close} remove={()=>remove("plants",dialog.v)} commit={v=>{upsert("plants",v);close()}}/>}
 {dialog?.kind==="dress"&&<DressForm initial={dialog.v} design={design} close={close} commit={v=>{const fx=mountedFixture(v,design.plants);upsert("fixtures",fx);pick(fx.id);close()}}/>}
 {dialog?.kind==="controller"&&d&&<Controller key={d.id} {...controllerProps} close={close}/>}
 {dialog?.kind==="fitBush"&&f?.id===dialog.id&&<BushFitForm fixture={f} choices={bushChoices(f,design.plants)} close={close} commit={id=>{
  const row=fitBushNet(f,design.plants.find(p=>p.id===id));
  if(canEdit&&!f.locked&&row)upsert("fixtures",row);
  close();
 }}/>}
 {dialog?.kind==="openRectangle"&&f?.id===dialog.id&&<RectangleSideForm close={close} commit={position=>{
  if(canEdit&&dialog.corners===JSON.stringify(f.points)){
   const opened=removeRectangleSide(f,dialog.order[position]);
   if(opened)upsert("fixtures",opened);
  }else toast("The rectangle changed. Select its side again.");
  close();
 }}/>}
 {dialog?.kind==="fmSign"&&f&&f.id===dialog.id&&<FmSignForm frequency={f.fmFrequency} close={close} commit={frequency=>{
  if(canEdit&&!f.locked&&fixtureRectangle(f))upsert("fixtures",{...f,fmFrequency:frequency});
  close();
 }}/>}
 {dialog?.kind==="fixture"&&<FixtureForm initial={dialog.v} existing={dialog.existing} transform={dialog.transform} design={design} close={close} remove={()=>remove("fixtures",dialog.v)} commit={saveFixture}/>}
 {dialog?.kind==="network"&&<NetworkForm initial={dialog.v} existing={dialog.existing} transform={dialog.transform} design={design} close={close} remove={()=>remove("networks",dialog.v)} commit={v=>{upsert("networks",v);close()}}/>}
 {dialog?.kind==="device"&&<DeviceForm initial={dialog.v} existing={dialog.existing} transform={dialog.transform} design={design} close={close} remove={()=>remove("devices",dialog.v)} commit={v=>{upsert("devices",v);close()}}/>}
 {dialog?.kind==="confirm"&&<Modal title={dialog.title} close={close} className="confirm"><p>{dialog.detail}</p><footer><button data-focus onClick={close}>Cancel</button><button className="danger solid" onClick={dialog.action}><I n={dialog.icon||"trash"} size={15}/>{dialog.label||"Remove"}</button></footer></Modal>}
 {dialog?.kind==="project"&&<Modal title="Projects" close={close}>
  <div className="projectList">{store.projects().map(p=><button key={p.id} className={p.id===store.id?"current":""} onClick={()=>{store.open(p.id);close()}}><I n="folder"/><span>{p.name}</span>{p.id===store.id&&<I n="check"/>}</button>)}</div>
  {canEdit&&<Field label="Project name"><div className="inline"><input value={projectName} maxLength={140} onChange={e=>setProjectName(e.target.value)}/><button disabled={!projectName.trim()||projectName.trim()===design.name} onClick={()=>{store.change({...design,name:projectName.trim()});close();toast("Renamed project",{kind:"success"})}}>Rename</button></div></Field>}
  <div className="buttonGrid">{canEdit&&<><button disabled={!projectName.trim()} onClick={()=>store.create({...design,name:projectName.trim()+" (copy)"})}><I n="copy" size={15}/>Save a copy</button><button onClick={()=>store.create({version:1,name:"Untitled show",fixtures:[],devices:[],networks:[]})}><I n="plus" size={15}/>New blank show</button><button onClick={()=>store.create(sample())}><I n="bulb" size={15}/>New sample show</button></>}<button onClick={exportProject}><I n="download" size={15}/>Export project</button>{canEdit&&<button onClick={()=>file.current.click()}><I n="upload" size={15}/>Import project</button>}</div>
  {store.conflict&&<button className="conflictBtn" onClick={()=>{store.open(store.id,true);close()}}>Reopen server version</button>}
 </Modal>}
 <Toaster toasts={toasts} dismiss={dismiss}/>
 </div><div className="printSheet">{design.fixtures.map(f=><div key={f.id}><strong>{f.name}</strong><b>{patchText(f,design)}</b><span>{f.zone} · {f.count} {fixtures[f.type]}</span>{f.reference&&<small>Previous: {f.reference}</small>}</div>)}</div></>
}

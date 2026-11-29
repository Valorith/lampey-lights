import {useEffect,useRef,useState} from "react";
import {I,Tool,Empty} from "./ui-kit";
import {cableGroup} from "../lib/stage";

const extraGroups=[["Garden","plants","tree"],["Equipment","devices","box"]];
const cableGroups=[["power","Power lines"],["data","Data lines"],["pixel","Pixel runs"]];

function Group({title,rows,open,toggleAll,children}){
 const visible=toggleAll&&rows.some(r=>r.visible!==false);
 return <details open={open} className="group"><summary><I n="chevron" size={13}/><span>{title}</span><small>{rows.length}</small>
  {toggleAll&&<button type="button" className="plain groupEye" aria-label={(visible?"Hide all in ":"Show all in ")+title} data-tip={visible?"Hide all":"Show all"} data-tip-pos="down-end" onClick={e=>{e.preventDefault();toggleAll(!visible)}}><I n={visible?"eye":"eyeOff"} size={15}/></button>}
 </summary>{children}</details>
}

export function SceneList({design,routes,sel,selection=[],selectIds,toggleId,setVisibleIds,search,setSearch,searchRef,issues,select,frame,setVisible,unhideAll,hideUnpatched,hover,openToolbox,collapse,closeMobile,open}){
 const list=useRef(null),query=search.trim().toLowerCase();
 const [vis,setVis]=useState("all");const anchor=useRef("");
 const picked=new Set(selection),many=picked.size>1;
 const matchesVis=v=>vis==="all"?true:vis==="hidden"?v.visible===false:v.visible!==false;
 const zones=[...new Set(design.fixtures.map(x=>x.zone))];
 const shown=design.fixtures.filter(x=>matchesVis(x)&&(x.name+" "+x.zone).toLowerCase().includes(query));
 const flagged=new Map(issues.filter(i=>i.level==="error").map(i=>[i.id,i.message]));
 if(routes)for(const c of design.cables||[])if(routes.cable(c,design)?.obstructed)flagged.set(c.id,"Clips house model — drag red span around corner");
 const extras=extraGroups.map(([title,group,icon])=>({title,group,icon,rows:(design[group]||[]).filter(v=>matchesVis(v)&&v.name.toLowerCase().includes(query))}));
 const cables=(design.cables||[]).filter(v=>matchesVis(v)&&v.name.toLowerCase().includes(query));
 const cableSections=cableGroups.map(([key,title])=>({key,title,rows:cables.filter(c=>cableGroup(c.kind)===key)})).filter(s=>s.rows.length>0);
 const total=shown.length+extras.reduce((n,g)=>n+g.rows.length,0)+cables.length;
 const hiddenCount=design.fixtures.filter(x=>x.visible===false).length+(design.plants||[]).filter(x=>x.visible===false).length+design.devices.filter(x=>x.visible===false).length+(design.cables||[]).filter(x=>x.visible===false).length;
 const unpatchedVisible=design.fixtures.filter(x=>x.visible!==false&&!x.device).length;
 const lights=design.fixtures.reduce((a,x)=>a+x.count,0);
 // Keep the row for whatever was picked in the 3D view within sight.
 useEffect(()=>{if(!sel)return;const row=list.current?.querySelector(".row.selected");if(!row)return;const group=row.closest("details");if(group&&!group.open)group.open=true;row.scrollIntoView({block:"nearest"})},[sel]);
 // Rows in on-screen order, for Shift-click ranges.
 const order=[...zones.flatMap(z=>shown.filter(x=>x.zone===z)),...extras.flatMap(g=>g.rows),...cableSections.flatMap(s=>s.rows)].map(v=>v.id);
 function click(e,v,group){
  if((e.shiftKey||e.ctrlKey||e.metaKey)&&selectIds){
   if(e.shiftKey&&order.includes(anchor.current)){const a=order.indexOf(anchor.current),b=order.indexOf(v.id),range=order.slice(Math.min(a,b),Math.max(a,b)+1);selectIds(e.ctrlKey||e.metaKey?[...new Set([...selection,...range])]:range);return}
   anchor.current=v.id;toggleId(v.id);return;
  }
  anchor.current=v.id;select(v.id,group);
 }
 const eye=(v,group,on)=>many&&picked.has(v.id)&&setVisibleIds?setVisibleIds(selection,on):setVisible(group,[v],on);
 const byId=new Map([...design.fixtures,...(design.plants||[]),...design.devices,...(design.cables||[])].map(v=>[v.id,v]));
 const anyShown=selection.some(id=>byId.get(id)?.visible!==false);
 const row=(v,group,lead)=>{const isShown=v.visible!==false;return <div key={v.id} className={"row"+(picked.has(v.id)||v.id===sel?" selected":"")+(!isShown?" off":"")} onMouseEnter={()=>hover(v.id)} onMouseLeave={()=>hover("")}>
  <button type="button" className="rowMain" onClick={e=>click(e,v,group)} onDoubleClick={()=>frame(v.id)}>{lead}<span>{v.name}</span>
   {group==="fixtures"&&v.visualGroup&&<b className="rowMerged" data-tip="Visually merged · independent channel" data-tip-pos="down-end"><I n="layers" size={12}/></b>}
   {group==="fixtures"&&!v.points.length&&<em>Unplaced</em>}
   {flagged.has(v.id)&&<b className="rowFlag" data-tip={flagged.get(v.id)} data-tip-pos="down-end"><I n="alert" size={14}/></b>}</button>
  <button type="button" className="plain rowEye" aria-label={(isShown?"Hide ":"Show ")+(many&&picked.has(v.id)?selection.length+" selected":v.name)} data-tip={(isShown?"Hide":"Unhide")+(many&&picked.has(v.id)?" selected":"")} data-tip-pos="down-end" onClick={()=>eye(v,group,!isShown)}><I n={isShown?"eye":"eyeOff"} size={15}/></button>
 </div>};
 const forceOpen=!!query||vis==="hidden";
 return <aside className={"library"+(open?" mobileOpen":"")} aria-label="Scene">
  <div className="libHead"><h2>Scene</h2><Tool n="sidebar" label="Hide scene panel" tip="Hide panel · [" pos="down-end" className="collapseBtn" action={collapse}/><button type="button" className="mobileClose tool" aria-label="Close scene panel" onClick={closeMobile}><I n="x"/></button></div>
  <button type="button" className="primary add" onClick={openToolbox}><I n="plus"/>Toolbox<kbd>T</kbd></button>
  <label className="search"><I n="search" size={15}/><input ref={searchRef} aria-label="Find in scene" placeholder="Find in scene" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Escape"){setSearch("");e.currentTarget.blur()}}}/>{search?<button type="button" className="plain clear" aria-label="Clear search" onClick={()=>setSearch("")}><I n="x" size={13}/></button>:<kbd>/</kbd>}</label>
  <div className="visBar" role="group" aria-label="Filter by visibility">
   <button type="button" className={vis==="all"?"on":""} aria-pressed={vis==="all"} onClick={()=>setVis("all")}>All</button>
   <button type="button" className={vis==="visible"?"on":""} aria-pressed={vis==="visible"} onClick={()=>setVis("visible")}>Visible</button>
   <button type="button" className={vis==="hidden"?"on":""} aria-pressed={vis==="hidden"} onClick={()=>setVis("hidden")}>Hidden{hiddenCount>0&&<b>{hiddenCount}</b>}</button>
  </div>
  {(hiddenCount>0||unpatchedVisible>0)&&<div className="visQuick">
   {hiddenCount>0&&unhideAll&&<button type="button" onClick={()=>{unhideAll();if(vis==="hidden")setVis("all")}}><I n="eye" size={13}/>Unhide all ({hiddenCount})</button>}
   {unpatchedVisible>0&&hideUnpatched&&<button type="button" onClick={hideUnpatched}><I n="eyeOff" size={13}/>Hide unused ({unpatchedVisible})</button>}
  </div>}
  {many&&<div className="multiBar"><I n="layers" size={14}/><span><b>{selection.length}</b> selected</span>
   {setVisibleIds&&<button type="button" className="plain" aria-label={anyShown?"Hide selected":"Show selected"} data-tip={anyShown?"Hide selected":"Show selected"} data-tip-pos="down-end" onClick={()=>setVisibleIds(selection,!anyShown)}><I n={anyShown?"eye":"eyeOff"} size={15}/></button>}
   <button type="button" className="plain" aria-label="Clear selection" data-tip="Clear selection" data-tip-pos="down-end" onClick={()=>select("")}><I n="x" size={14}/></button>
  </div>}
  <div className="groupList" ref={list}>
   {!design.fixtures.length&&!query&&vis==="all"&&<Empty title="No lights yet"><button type="button" className="primary" onClick={openToolbox}><I n="plus" size={15}/>Add lights</button></Empty>}
   {zones.map(z=>{const rows=shown.filter(x=>x.zone===z);return rows.length>0&&<Group key={z} title={z} rows={rows} open toggleAll={on=>setVisible("fixtures",rows,on)}>{rows.map(x=>row(x,"fixtures",<i className="lamp" style={{"--c":x.color}}/>))}</Group>})}
   {extras.map(g=>g.rows.length>0&&<Group key={g.group} title={g.title} rows={g.rows} open={forceOpen?true:undefined} toggleAll={on=>setVisible(g.group,g.rows,on)}>{g.rows.map(v=>row(v,g.group,<I n={g.icon} size={15}/>))}</Group>)}
   {cableSections.map(s=><Group key={s.key} title={s.title} rows={s.rows} open={forceOpen?true:undefined} toggleAll={on=>setVisible("cables",s.rows,on)}>{s.rows.map(v=>row(v,"cables",<i className="wire" style={{"--c":v.color}}/>))}</Group>)}
   {!total&&(query||vis!=="all")&&<Empty icon={vis==="hidden"?"eye":"search"} title={vis==="hidden"&&!query?"No hidden items":"Nothing found"}>{query?<button type="button" onClick={()=>setSearch("")}>Clear search</button>:<button type="button" onClick={()=>setVis("all")}>Show all</button>}</Empty>}
  </div>
  <div className="libBottom"><I n="strand" size={15}/><span><b>{lights.toLocaleString()}</b> lights</span><span><b>{zones.length}</b> {zones.length===1?"area":"areas"}</span></div>
 </aside>
}

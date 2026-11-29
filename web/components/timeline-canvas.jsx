"use client";
import {useEffect,useRef,useState} from "react";
import {FX_SHIMMER,FX_TWINKLE,argbToHex,isArgbValue} from "../lib/lor-format";
import {parseMotionSettings} from "../lib/lor-engine";

const HEADER_W=216;
const RULER_H=46;
const ROW_H=26;

function fmtTime(cs){
 const sec=Math.max(0,cs)/100;
 const m=Math.floor(sec/60);
 const s=(sec%60).toFixed(1).padStart(4,"0");
 return `${m}:${s}`;
}

function snapToGrid(cs,grid,totalCs){
 const clamped=Math.max(0,Math.min(totalCs,Math.round(cs)));
 if(!grid)return clamped;
 if(grid.kind==="fixed"){
  const step=Math.max(1,grid.spacingCs||5);
  return Math.max(0,Math.min(totalCs,Math.round(clamped/step)*step));
 }
 const marks=grid.marks||[];
 if(!marks.length)return clamped;
 let lo=0, hi=marks.length-1;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(marks[mid]<clamped)lo=mid+1;
  else hi=mid;
 }
 const a=marks[Math.max(0,lo-1)], b=marks[lo];
 return Math.abs(clamped-a)<=Math.abs(b-clamped)?a:b;
}

function shortAddr(prop){
 const first=prop.channels?.[0];
 if(!first)return "";
 const net=first.network==="Regular"?"Reg":first.network;
 const last=prop.channels.at(-1);
 if(last&&last.unit!==first.unit)return `${net} ${first.unit}–${last.unit}`;
 return first.startCh===first.endCh?`${net} ${first.unit}·${first.startCh}`:`${net} ${first.unit}·${first.startCh}-${first.endCh}`;
}

function motionLabel(settings){
 const parsed=parseMotionSettings(settings);
 if(!parsed)return "Motion";
 const g=parsed.left.gen.replace("lightorama_","");
 return g==="colorwash"?"Wash":g==="blendedbars"?"Bars":g==="singleblock"?"Block":g==="curtain"?"Curtain":g==="scanner"?"Scan":g==="spirals"?"Spirals":g;
}

function motionColor(settings){
 const parsed=parseMotionSettings(settings);
 const c=parsed?.left?.colors?.[0];
 if(!c)return "#ffc46b";
 return `rgb(${Math.round(c[0]*255)},${Math.round(c[1]*255)},${Math.round(c[2]*255)})`;
}

export function TimelineCanvas({
 seq,rows,timingGrid,pxPerSec,currentCs,waveform,selectedPropId,selection,
 activeTool,onSelectProp,onSelectionChange,onScrub,onApplyEdit,onZoom
}){
 const hostRef=useRef(null);
 const canvasRef=useRef(null);
 const [scroll,setScroll]=useState({x:0,y:0});
 const [drag,setDrag]=useState(null); // {mode:'scrub'|'edit', row0, row1, cs0, cs1}
 const dragRef=useRef(null);

 const totalCs=seq?.totalCentiseconds||6000;
 const pxPerCs=pxPerSec/100;
 const totalWidth=Math.max(600,Math.ceil(totalCs*pxPerCs)+120);
 const totalHeight=rows.length*ROW_H;

 // Auto-follow playhead if it walks off the right edge during playback.
 useEffect(()=>{
  const host=hostRef.current;
  if(!host)return;
  const viewW=Math.max(200,host.clientWidth-HEADER_W);
  const headX=currentCs*pxPerCs;
  setScroll(s=>{
   if(headX>s.x+viewW-40||headX<s.x){
    const nextX=Math.max(0,headX-viewW*0.18);
    return Math.abs(s.x-nextX)>20?{...s,x:nextX}:s;
   }
   return s;
  });
 },[currentCs,pxPerCs]);

 // Main High-DPI canvas render pass.
 useEffect(()=>{
  const canvas=canvasRef.current, host=hostRef.current;
  if(!canvas||!host)return;
  const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight);
  const dpr=Math.min(window.devicePixelRatio||1,2);
  if(canvas.width!==w*dpr||canvas.height!==h*dpr){
   canvas.width=w*dpr;canvas.height=h*dpr;
  }
  const ctx=canvas.getContext("2d");
  ctx.setTransform(dpr,0,0,dpr,0,0);

  // Background.
  ctx.fillStyle="#080d18";
  ctx.fillRect(0,0,w,h);

  const gridLeft=HEADER_W;
  const viewW=Math.max(1,w-gridLeft);
  const viewH=Math.max(1,h-RULER_H);
  const startCs=Math.max(0,scroll.x/pxPerCs);
  const endCs=Math.min(totalCs,(scroll.x+viewW)/pxPerCs);
  const csToX=cs=>gridLeft+(cs*pxPerCs-scroll.x);

  const firstRow=Math.max(0,Math.floor(scroll.y/ROW_H));
  const lastRow=Math.min(rows.length-1,Math.ceil((scroll.y+viewH)/ROW_H));

  // ---- Grid area clip ----
  ctx.save();
  ctx.beginPath();
  ctx.rect(gridLeft,RULER_H,viewW,viewH);
  ctx.clip();

  // Alternating row lanes.
  for(let r=firstRow;r<=lastRow;r++){
   const y=RULER_H+r*ROW_H-scroll.y;
   const isSel=rows[r].id===selectedPropId;
   ctx.fillStyle=isSel?"rgba(255,196,107,0.09)":r%2===0?"#0a101d":"#0c1322";
   ctx.fillRect(gridLeft,y,viewW,ROW_H);
   ctx.fillStyle="rgba(255,255,255,0.045)";
   ctx.fillRect(gridLeft,y+ROW_H-1,viewW,1);
  }

  // Timing grid vertical lines.
  if(timingGrid){
   ctx.strokeStyle="rgba(255,255,255,0.065)";
   ctx.lineWidth=1;
   ctx.beginPath();
   if(timingGrid.kind==="fixed"){
    const step=Math.max(1,timingGrid.spacingCs||5);
    // Avoid overdrawing sub-pixel lines when zoomed far out.
    const drawStep=step*pxPerCs<6?Math.ceil(6/(step*pxPerCs))*step:step;
    const firstTick=Math.floor(startCs/drawStep)*drawStep;
    for(let cs=firstTick;cs<=endCs;cs+=drawStep){
     const x=Math.round(csToX(cs))+0.5;
     ctx.moveTo(x,RULER_H);ctx.lineTo(x,h);
    }
   }else{
    const marks=timingGrid.marks||[];
    let lastX=-10;
    for(let i=0;i<marks.length;i++){
     const cs=marks[i];
     if(cs<startCs)continue;
     if(cs>endCs)break;
     const x=Math.round(csToX(cs))+0.5;
     if(x-lastX<4)continue;
     lastX=x;
     ctx.moveTo(x,RULER_H);ctx.lineTo(x,h);
    }
   }
   ctx.stroke();
  }

  // Render visible row effects.
  for(let r=firstRow;r<=lastRow;r++){
   const prop=rows[r];
   const sp=seq?.seqProps?.get(prop.id);
   if(!sp)continue;
   const y=RULER_H+r*ROW_H-scroll.y;
   const top=y+3, barH=ROW_H-6;

   // 1. Motion effect tracks.
   let drewTrack=false;
   for(const tr of sp.tracks||[]){
    if(!tr.effects?.length)continue;
    drewTrack=true;
    for(const e of tr.effects){
     if(e.endCs<startCs)continue;
     if(e.startCs>endCs)break;
     const x1=Math.max(gridLeft,csToX(e.startCs));
     const x2=Math.min(w,csToX(e.endCs));
     const bw=Math.max(2,x2-x1);
     const col=motionColor(e.settings);
     ctx.fillStyle=col;
     ctx.globalAlpha=0.28+0.52*(Math.max(e.startIntensity,e.endIntensity)/100);
     ctx.beginPath();ctx.roundRect(x1,top,bw,barH,4);ctx.fill();
     ctx.globalAlpha=0.88;
     ctx.strokeStyle=col;
     ctx.lineWidth=1;
     ctx.stroke();
     if(bw>36){
      ctx.fillStyle="#090e18";
      ctx.font='700 10px "Figtree", sans-serif';
      ctx.fillText(motionLabel(e.settings),x1+5,top+13.5,bw-8);
     }
     ctx.globalAlpha=1;
    }
   }

   // 2. SuperStar morph ribbon summary.
   if(sp.superstarMorphs?.length&&!sp.channels?.length){
    const firstT=sp.superstarMorphs[0].t1;
    const lastT=sp.superstarMorphs.at(-1).t2;
    const x1=Math.max(gridLeft,csToX(firstT)), x2=Math.min(w,csToX(lastT));
    if(x2>x1){
     const g=ctx.createLinearGradient(x1,0,x2,0);
     g.addColorStop(0,"rgba(185,120,255,0.45)");
     g.addColorStop(0.5,"rgba(116,227,171,0.45)");
     g.addColorStop(1,"rgba(142,197,255,0.45)");
     ctx.fillStyle=g;
     ctx.beginPath();ctx.roundRect(x1,top,x2-x1,barH,4);ctx.fill();
     ctx.fillStyle="#f5f0e6";
     ctx.font='600 10.5px "Figtree", sans-serif';
     ctx.fillText(`SuperStar (${sp.superstarMorphs.length} morphs)`,x1+6,top+13.5);
    }
   }

   // 3. Channel 0 effects (traditional, dumb RGB, or summary of baked pixel channels).
   const ch0=sp.channels?.[0];
   if(ch0?.effects?.count){
    const fx=ch0.effects;
    // Binary search first effect ending after startCs.
    let lo=0, hi=fx.count-1;
    while(lo<hi){
     const mid=(lo+hi)>>1;
     if(fx.ends[mid]<startCs)lo=mid+1;else hi=mid;
    }
    const baseHex=prop.defaultColor||"#ffd394";
    for(let i=lo;i<fx.count;i++){
     const sc=fx.starts[i], ec=fx.ends[i];
     if(sc>endCs)break;
     if(ec<startCs)continue;
     const x1=Math.max(gridLeft,csToX(sc));
     const x2=Math.min(w,csToX(ec));
     const bw=Math.max(1.5,x2-x1);
     const sv=fx.sVals[i], ev=fx.eVals[i], kind=fx.kinds[i];
     if(isArgbValue(sv)||isArgbValue(ev)){
      const c1=isArgbValue(sv)?argbToHex(sv):"#000000";
      const c2=isArgbValue(ev)?argbToHex(ev):c1;
      if(c1===c2){ctx.fillStyle=c1}
      else{
       const g=ctx.createLinearGradient(x1,0,x2,0);
       g.addColorStop(0,c1);g.addColorStop(1,c2);
       ctx.fillStyle=g;
      }
      ctx.globalAlpha=drewTrack?0.45:0.86;
      ctx.fillRect(x1,top,bw,barH);
      ctx.globalAlpha=1;
     }else{
      const h1=(Math.max(0,Math.min(100,sv))/100)*barH;
      const h2=(Math.max(0,Math.min(100,ev))/100)*barH;
      ctx.fillStyle=baseHex;
      ctx.globalAlpha=kind===FX_SHIMMER?0.62:kind===FX_TWINKLE?0.72:0.78;
      ctx.beginPath();
      ctx.moveTo(x1,top+barH);
      ctx.lineTo(x1,top+barH-h1);
      ctx.lineTo(x2,top+barH-h2);
      ctx.lineTo(x2,top+barH);
      ctx.closePath();
      ctx.fill();
      if(kind===FX_SHIMMER&&bw>4){
       ctx.strokeStyle="#080d18";
       ctx.lineWidth=1;
       ctx.beginPath();
       for(let sx=x1+3;sx<x2;sx+=5){ctx.moveTo(sx,top);ctx.lineTo(sx,top+barH)}
       ctx.stroke();
      }else if(kind===FX_TWINKLE&&bw>4){
       ctx.fillStyle="#ffffff";
       for(let sx=x1+3;sx<x2-1;sx+=7){
        ctx.fillRect(sx,top+((sx*13)%Math.max(4,barH-4)),2,2);
       }
      }
      ctx.globalAlpha=1;
     }
    }
   }
  }

  // Active selection / drag preview rectangle.
  const box=drag?.mode==="edit"?{
   r0:Math.min(drag.row0,drag.row1),r1:Math.max(drag.row0,drag.row1),
   cs0:Math.min(drag.cs0,drag.cs1),cs1:Math.max(drag.cs0,drag.cs1)
  }:selection;
  if(box&&box.cs1>box.cs0){
   const x1=csToX(box.cs0), x2=csToX(box.cs1);
   const y1=RULER_H+box.r0*ROW_H-scroll.y, y2=RULER_H+(box.r1+1)*ROW_H-scroll.y;
   ctx.fillStyle=activeTool==="off"?"rgba(255,133,133,0.18)":"rgba(255,196,107,0.18)";
   ctx.fillRect(x1,y1,Math.max(2,x2-x1),Math.max(ROW_H,y2-y1));
   ctx.strokeStyle=activeTool==="off"?"#ff8585":"#ffc46b";
   ctx.lineWidth=1.5;
   ctx.strokeRect(x1+0.5,y1+0.5,Math.max(2,x2-x1)-1,Math.max(ROW_H,y2-y1)-1);
  }

  // Playhead vertical line in grid.
  const playX=csToX(currentCs);
  if(playX>=gridLeft&&playX<=w){
   ctx.strokeStyle="#ffc46b";
   ctx.lineWidth=1.6;
   ctx.beginPath();ctx.moveTo(playX,RULER_H);ctx.lineTo(playX,h);ctx.stroke();
  }
  ctx.restore();

  // ---- Top Ruler & Audio Waveform ----
  ctx.fillStyle="#0d1526";
  ctx.fillRect(gridLeft,0,viewW,RULER_H);
  ctx.fillStyle="rgba(255,255,255,0.09)";
  ctx.fillRect(0,RULER_H-1,w,1);

  ctx.save();
  ctx.beginPath();ctx.rect(gridLeft,0,viewW,RULER_H);ctx.clip();

  // Waveform peaks.
  if(waveform?.peaks?.length){
   const peaks=waveform.peaks, durCs=waveform.durationCs||totalCs;
   const midY=RULER_H*0.64, maxAmp=RULER_H*0.32;
   ctx.fillStyle="rgba(142,197,255,0.34)";
   const stepPx=2;
   for(let x=0;x<viewW;x+=stepPx){
    const cs=(scroll.x+x)/pxPerCs;
    if(cs<0||cs>durCs)continue;
    const idx=Math.min(peaks.length-1,Math.floor((cs/durCs)*peaks.length));
    const amp=peaks[idx]*maxAmp;
    ctx.fillRect(gridLeft+x,midY-amp,1.5,Math.max(1,amp*2));
   }
  }

  // Ruler timestamps (1s, 5s, or 10s intervals depending on zoom).
  const secStep=pxPerSec>=90?1:pxPerSec>=40?2:pxPerSec>=18?5:10;
  const firstSec=Math.floor(startCs/100/secStep)*secStep;
  ctx.font='500 10.5px "JetBrains Mono", monospace';
  ctx.fillStyle="#8a96b3";
  ctx.strokeStyle="rgba(255,255,255,0.16)";
  for(let s=firstSec;s*100<=endCs+secStep*100;s+=secStep){
   const x=Math.round(csToX(s*100))+0.5;
   ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,12);ctx.stroke();
   ctx.fillText(fmtTime(s*100),x+4,12);
  }

  // Playhead cap on ruler.
  if(playX>=gridLeft-8&&playX<=w+8){
   ctx.fillStyle="#ffc46b";
   ctx.beginPath();
   ctx.moveTo(playX-6,RULER_H-11);
   ctx.lineTo(playX+6,RULER_H-11);
   ctx.lineTo(playX,RULER_H-1);
   ctx.closePath();ctx.fill();
  }
  ctx.restore();

  // ---- Left Sticky Prop Column ----
  ctx.fillStyle="#0b1120";
  ctx.fillRect(0,0,HEADER_W,h);
  ctx.fillStyle="#0f172a";
  ctx.fillRect(0,0,HEADER_W,RULER_H);
  ctx.fillStyle="#9aa7c4";
  ctx.font='600 11px "Figtree", sans-serif';
  ctx.fillText(`PROPS (${rows.length})`,12,27);
  ctx.fillStyle="rgba(255,255,255,0.1)";
  ctx.fillRect(HEADER_W-1,0,1,h);
  ctx.fillRect(0,RULER_H-1,HEADER_W,1);

  ctx.save();
  ctx.beginPath();ctx.rect(0,RULER_H,HEADER_W-1,viewH);ctx.clip();
  for(let r=firstRow;r<=lastRow;r++){
   const prop=rows[r];
   const y=RULER_H+r*ROW_H-scroll.y;
   const isSel=prop.id===selectedPropId;
   ctx.fillStyle=isSel?"rgba(255,196,107,0.14)":r%2===0?"#0b1120":"#0d1425";
   ctx.fillRect(0,y,HEADER_W-1,ROW_H);
   ctx.fillStyle="rgba(255,255,255,0.05)";
   ctx.fillRect(0,y+ROW_H-1,HEADER_W-1,1);
   // Color dot.
   ctx.fillStyle=prop.stringType==="RGB"?"#74e3ab":prop.stringType==="DumbRGB"?"#8ec5ff":(prop.defaultColor||"#ffd394");
   ctx.beginPath();ctx.arc(13,y+ROW_H/2,3.5,0,Math.PI*2);ctx.fill();
   // Name.
   ctx.fillStyle=isSel?"#ffdba1":"#e8e4dc";
   ctx.font='500 12px "Figtree", sans-serif';
   ctx.fillText(prop.name,24,y+16.5,112);
   // Address badge.
   const addr=shortAddr(prop);
   if(addr){
    ctx.fillStyle="#727d99";
    ctx.font='500 10px "JetBrains Mono", monospace';
    ctx.textAlign="right";
    ctx.fillText(addr,HEADER_W-8,y+16.5,72);
    ctx.textAlign="left";
   }
  }
  ctx.restore();
 },[seq,rows,timingGrid,pxPerSec,pxPerCs,currentCs,waveform,selectedPropId,selection,activeTool,scroll,drag,totalCs]);

 // Resize observer to keep canvas crisp.
 const [,bump]=useState(0);
 useEffect(()=>{
  const host=hostRef.current;
  if(!host)return;
  const ro=new ResizeObserver(()=>bump(v=>v+1));
  ro.observe(host);
  return()=>ro.disconnect();
 },[]);

 function coordsFromEvent(e){
  const rect=hostRef.current.getBoundingClientRect();
  const x=e.clientX-rect.left, y=e.clientY-rect.top;
  const rawCs=Math.max(0,Math.min(totalCs,(x-HEADER_W+scroll.x)/pxPerCs));
  const row=Math.max(0,Math.min(rows.length-1,Math.floor((y-RULER_H+scroll.y)/ROW_H)));
  return {x,y,rawCs,row};
 }

 function handlePointerDown(e){
  if(e.button!==0)return;
  const {x,y,rawCs,row}=coordsFromEvent(e);
  if(x<HEADER_W){
   if(y>=RULER_H&&rows[row])onSelectProp?.(rows[row].id);
   return;
  }
  if(y<RULER_H){
   onScrub?.(rawCs);
   const d={mode:"scrub"};
   dragRef.current=d;setDrag(d);
   e.currentTarget.setPointerCapture(e.pointerId);
   return;
  }
  if(!rows.length)return;
  onSelectProp?.(rows[row].id);
  const cs0=snapToGrid(rawCs,timingGrid,totalCs);
  const minSpan=timingGrid?.kind==="fixed"?timingGrid.spacingCs:10;
  const d={mode:"edit",row0:row,row1:row,cs0,cs1:Math.min(totalCs,cs0+minSpan)};
  dragRef.current=d;setDrag(d);
  e.currentTarget.setPointerCapture(e.pointerId);
 }

 function handlePointerMove(e){
  const cur=dragRef.current;
  if(!cur)return;
  const {rawCs,row}=coordsFromEvent(e);
  if(cur.mode==="scrub"){onScrub?.(rawCs);return}
  const cs1=snapToGrid(rawCs,timingGrid,totalCs);
  const next={...cur,row1:activeTool==="select"||activeTool==="chase"?row:cur.row0,cs1:cs1===cur.cs0?cur.cs1:cs1};
  dragRef.current=next;setDrag(next);
 }

 function handlePointerUp(){
  const cur=dragRef.current;
  dragRef.current=null;setDrag(null);
  if(!cur||cur.mode!=="edit")return;
  const r0=Math.min(cur.row0,cur.row1), r1=Math.max(cur.row0,cur.row1);
  const cs0=Math.min(cur.cs0,cur.cs1), cs1=Math.max(cur.cs0,cur.cs1);
  if(cs1<=cs0)return;
  if(activeTool==="select"){
   onSelectionChange?.({r0,r1,cs0,cs1});
  }else{
   onSelectionChange?.({r0,r1,cs0,cs1});
   onApplyEdit?.({r0,r1,cs0,cs1});
  }
 }

 function handleWheel(e){
  const host=hostRef.current;
  if(!host)return;
  if(e.ctrlKey||e.metaKey){
   e.preventDefault();
   onZoom?.(e.deltaY<0?1.2:1/1.2);
   return;
  }
  const maxX=Math.max(0,totalWidth-(host.clientWidth-HEADER_W));
  const maxY=Math.max(0,totalHeight-(host.clientHeight-RULER_H));
  if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){
   const dx=e.shiftKey?e.deltaY:e.deltaX;
   setScroll(s=>({...s,x:Math.max(0,Math.min(maxX,s.x+dx))}));
  }else{
   setScroll(s=>({...s,y:Math.max(0,Math.min(maxY,s.y+e.deltaY))}));
  }
 }

 return <div ref={hostRef} className="tlHost" onWheel={handleWheel}>
  <canvas
   ref={canvasRef}
   className="tlCanvas"
   onPointerDown={handlePointerDown}
   onPointerMove={handlePointerMove}
   onPointerUp={handlePointerUp}
   onPointerCancel={handlePointerUp}
  />
  <input
   type="range"
   className="tlScrollX"
   aria-label="Scroll timeline horizontally"
   min={0}
   max={Math.max(1,totalWidth-240)}
   value={Math.round(scroll.x)}
   onChange={e=>setScroll(s=>({...s,x:Number(e.target.value)}))}
  />
 </div>;
}

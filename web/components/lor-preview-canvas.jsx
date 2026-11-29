"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {gridToPixelIndex,propGridDimensions} from "../lib/lor-engine";

// Build 2D normalized preview points {x, y, px} (LOR space: x in [-1,1], y in [-1,1] upward)
// for any LOR PropClass shape, preserving exact physical pixel indices (including folded strands).
function propPreviewPoints(prop){
 if(prop.shapeBox){
  const {ox,oy,sx,sy,rad=0}=prop.shapeBox;
  const sn=(prop.shapeName||"").toLowerCase();
  const cos=Math.cos(rad), sin=Math.sin(rad);
  const place=(lx,ly,px)=>({x:ox+lx*cos-ly*sin,y:oy+lx*sin+ly*cos,px});
  if(sn.includes("tree")){
   const {cols,rows}=propGridDimensions(prop);
   const pts=[];
   for(let c=0;c<cols;c++){
    const u=cols>1?c/(cols-1)-0.5:0;
    for(let r=0;r<rows;r++){
     const v=rows>1?1-r/(rows-1):0; // row=0 top (v=1), row=rows-1 bottom (v=0)
     const taper=1-v*0.86;
     pts.push(place(u*2*sx*taper,(v*2-1)*sy,gridToPixelIndex(prop,c,r)));
    }
   }
   return pts;
  }
  if(sn.includes("arch")){
   const n=Math.max(2,prop.pixelCount||prop.parm2||25);
   const pts=[];
   for(let i=0;i<n;i++){
    const t=i/(n-1);
    const a=Math.PI*(1-t);
    pts.push(place(Math.cos(a)*sx,(Math.sin(a)*2-1)*sy,Math.min(prop.pixelCount-1,i)));
   }
   return pts;
  }
  if(sn.includes("window")){
   // 4-sided perimeter outline for Window Frame props.
   const perSide=8;
   const corners=[[-sx,-sy],[sx,-sy],[sx,sy],[-sx,sy],[-sx,-sy]];
   const pts=[];
   for(let s=0;s<4;s++){
    const [x0,y0]=corners[s],[x1,y1]=corners[s+1];
    for(let k=0;k<perSide;k++){
     const t=k/perSide;
     pts.push(place(x0+(x1-x0)*t,y0+(y1-y0)*t,0));
    }
   }
   return pts;
  }
  // Generic box/matrix/circle fallback from Offset/Scale.
  const {cols,rows}=propGridDimensions(prop);
  const pts=[];
  for(let c=0;c<cols;c++){
   const u=cols>1?(c/(cols-1))*2-1:0;
   for(let r=0;r<rows;r++){
    const v=rows>1?(1-r/(rows-1))*2-1:0;
    pts.push(place(u*sx,v*sy,gridToPixelIndex(prop,c,r)));
   }
  }
  return pts;
 }
 if(prop.points?.length){
  if(prop.points.length===1)return [{x:prop.points[0][0],y:prop.points[0][1],px:0}];
  const src=prop.points;
  const target=prop.stringType==="RGB"?prop.pixelCount:Math.min(40,Math.max(src.length*3,10));
  const dist=[0];
  for(let i=1;i<src.length;i++)dist.push(dist[i-1]+Math.hypot(src[i][0]-src[i-1][0],src[i][1]-src[i-1][1]));
  const total=dist.at(-1)||1;
  const pts=[];
  let seg=1;
  for(let i=0;i<target;i++){
   const d=(total*i)/Math.max(1,target-1);
   while(seg<src.length-1&&dist[seg]<d)seg++;
   const span=dist[seg]-dist[seg-1]||1;
   const t=(d-dist[seg-1])/span;
   const px=prop.pixelCount>1?Math.min(prop.pixelCount-1,Math.floor((i/Math.max(1,target))*prop.pixelCount)):0;
   pts.push({x:src[seg-1][0]+(src[seg][0]-src[seg-1][0])*t,y:src[seg-1][1]+(src[seg][1]-src[seg-1][1])*t,px});
  }
  return pts;
 }
 return [];
}

export function LorPreviewCanvas({seq,frameRef,frameTick,selectedPropId,onSelectProp}){
 const canvasRef=useRef(null);
 const [sizeTick,setSizeTick]=useState(0);

 useEffect(()=>{
  const canvas=canvasRef.current;
  if(!canvas||typeof ResizeObserver==="undefined")return;
  const ro=new ResizeObserver(()=>setSizeTick(v=>v+1));
  ro.observe(canvas);
  return()=>ro.disconnect();
 },[]);

 const layout=useMemo(()=>{
  const props=seq?.preview?.props||[];
  const items=[];
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const prop of props){
   const pts=propPreviewPoints(prop);
   if(!pts.length)continue;
   for(const {x,y} of pts){
    if(x<minX)minX=x;if(x>maxX)maxX=x;
    if(y<minY)minY=y;if(y>maxY)maxY=y;
   }
   items.push({prop,pts,isFlood:prop.bulbShape==="Flood"||(prop.stringType==="DumbRGB"&&prop.maxChannels===5)});
  }
  if(!Number.isFinite(minX)){minX=-1;maxX=1;minY=-1;maxY=1}
  const padX=Math.max(0.06,(maxX-minX)*0.07);
  const padY=Math.max(0.06,(maxY-minY)*0.1);
  return {items,bounds:{minX:minX-padX,maxX:maxX+padX,minY:minY-padY,maxY:maxY+padY}};
 },[seq]);

 const screenCoords=useRef([]);

 useEffect(()=>{
  const canvas=canvasRef.current;
  if(!canvas)return;
  const rect=canvas.getBoundingClientRect();
  const dpr=Math.min(window.devicePixelRatio||1,2);
  const w=Math.max(1,Math.floor(rect.width)), h=Math.max(1,Math.floor(rect.height));
  if(canvas.width!==w*dpr||canvas.height!==h*dpr){
   canvas.width=w*dpr;canvas.height=h*dpr;
  }
  const ctx=canvas.getContext("2d");
  ctx.setTransform(dpr,0,0,dpr,0,0);

  // Night sky gradient backdrop.
  const grad=ctx.createLinearGradient(0,0,0,h);
  grad.addColorStop(0,"#050914");
  grad.addColorStop(0.72,"#0a1222");
  grad.addColorStop(1,"#0d1626");
  ctx.fillStyle=grad;
  ctx.fillRect(0,0,w,h);

  const {minX,maxX,minY,maxY}=layout.bounds;
  const spanX=Math.max(0.01,maxX-minX), spanY=Math.max(0.01,maxY-minY);
  const scale=Math.min((w-24)/spanX,(h-24)/spanY);
  const ox=(w-spanX*scale)/2 - minX*scale;
  const oy=(h+spanY*scale)/2 + minY*scale;
  const toX=x=>ox+x*scale;
  const toY=y=>oy-y*scale;

  const frame=frameRef.current;
  const hits=[];

  // Pass 1: subtle unlit silhouette + selection highlight.
  for(const item of layout.items){
   const {prop,pts}=item;
   const sel=prop.id===selectedPropId;
   const mid=pts[Math.floor(pts.length/2)];
   hits.push({id:prop.id,x:toX(mid.x),y:toY(mid.y)});
   ctx.fillStyle=sel?"rgba(255,196,107,0.5)":"rgba(255,255,255,0.08)";
   for(let i=0;i<pts.length;i++){
    const px=toX(pts[i].x), py=toY(pts[i].y);
    ctx.fillRect(px-1,py-1,sel?2.5:1.6,sel?2.5:1.6);
   }
  }
  screenCoords.current=hits;

  // Pass 2: glowing lit lights (additive blending).
  if(frame){
   ctx.save();
   ctx.globalCompositeOperation="lighter";
   for(const item of layout.items){
    const {prop,pts,isFlood}=item;
    const buf=frame.propRgb?.get(prop.id);
    if(!buf||buf.length<3)continue;
    if(isFlood){
     const r=Math.round(buf[0]*255), g=Math.round(buf[1]*255), b=Math.round(buf[2]*255);
     const lum=Math.max(buf[0],buf[1],buf[2]);
     if(lum<0.02)continue;
     const x=toX(pts[0].x), y=toY(pts[0].y);
     const rad=Math.max(24,Math.min(68,w*0.09));
     const rg=ctx.createRadialGradient(x,y,2,x,y,rad);
     rg.addColorStop(0,`rgba(${r},${g},${b},${Math.min(0.95,lum)})`);
     rg.addColorStop(0.45,`rgba(${r},${g},${b},${lum*0.42})`);
     rg.addColorStop(1,`rgba(${r},${g},${b},0)`);
     ctx.fillStyle=rg;
     ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.fill();
     continue;
    }
    const radius=prop.stringType==="RGB"?2.4:2.1;
    for(let i=0;i<pts.length;i++){
     const o=pts[i].px*3;
     const rv=buf[o], gv=buf[o+1], bv=buf[o+2];
     const lum=Math.max(rv,gv,bv);
     if(lum<0.02)continue;
     const x=toX(pts[i].x), y=toY(pts[i].y);
     const r=Math.round(rv*255), g=Math.round(gv*255), b=Math.round(bv*255);
     // Soft bloom halo.
     ctx.fillStyle=`rgba(${r},${g},${b},${lum*0.26})`;
     ctx.beginPath();ctx.arc(x,y,radius*2.6,0,Math.PI*2);ctx.fill();
     // Crisp bright core.
     ctx.fillStyle=`rgba(${Math.min(255,r+40)},${Math.min(255,g+40)},${Math.min(255,b+40)},${Math.min(1,lum+0.15)})`;
     ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.fill();
    }
   }
   ctx.restore();
  }

  // Selected prop callout label.
  if(selectedPropId){
   const hit=hits.find(x=>x.id===selectedPropId);
   const prop=seq?.preview?.props?.find(p=>p.id===selectedPropId);
   if(hit&&prop){
    ctx.font='600 11px "Figtree", system-ui, sans-serif';
    const tw=ctx.measureText(prop.name).width+14;
    const lx=Math.max(6,Math.min(w-tw-6,hit.x-tw/2));
    const ly=Math.max(6,hit.y-26);
    ctx.fillStyle="rgba(10,16,29,0.92)";
    ctx.strokeStyle="rgba(255,196,107,0.7)";
    ctx.lineWidth=1;
    ctx.beginPath();ctx.roundRect(lx,ly,tw,20,5);ctx.fill();ctx.stroke();
    ctx.fillStyle="#ffdba1";
    ctx.fillText(prop.name,lx+7,ly+13.5);
   }
  }
 },[layout,frameRef,frameTick,sizeTick,selectedPropId,seq]);

 function handleClick(e){
  const rect=canvasRef.current?.getBoundingClientRect();
  if(!rect)return;
  const x=e.clientX-rect.left, y=e.clientY-rect.top;
  let best=null, bestD=28;
  for(const h of screenCoords.current){
   const d=Math.hypot(h.x-x,h.y-y);
   if(d<bestD){bestD=d;best=h.id}
  }
  if(best)onSelectProp?.(best);
 }

 return <canvas ref={canvasRef} className="lorPreviewCanvas" onClick={handleClick} aria-label="2D Light-O-Rama Preview"/>;
}

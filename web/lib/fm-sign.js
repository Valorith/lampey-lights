import {detectRectangle} from "./strand-rect.js";
import {planeBasis} from "./draw-tools.js";

export const minFm=87.5,maxFm=108;
export const fmMessage=frequency=>"Tune into "+frequency.toFixed(1)+" FM";

// Five rows per character. Each bit is one lamp on the face of the sign.
const letters={
 T:[31,4,4,4,4],u:[0,0,17,17,15],n:[0,0,30,17,17],e:[0,14,31,16,15],
 i:[4,0,4,4,4],t:[8,30,8,8,6],o:[0,0,14,17,14],F:[31,16,30,16,16],M:[17,27,21,17,17],
 "0":[14,17,21,17,14],"1":[4,12,4,4,14],"2":[14,17,2,4,31],"3":[30,1,14,1,30],
 "4":[2,6,10,31,2],"5":[31,16,30,1,30],"6":[14,16,30,17,14],"7":[31,2,4,8,8],
 "8":[14,17,14,17,14],"9":[14,17,15,1,14],".":[0,0,0,0,4]," ":[0,0,0,0,0]
};
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const delta=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=v=>v.map(x=>x/Math.hypot(...v));

export function fmSignLayout(f){
 if(!Number.isFinite(f.fmFrequency)||f.shape!=="run")return null;
 const rect=detectRectangle(f.points,f.normals);
 if(!rect)return null;
 const {center,corners}=rect;
 // For old rectangles without mounting normals, face the street (or upward on the ground).
 const n=[...rect.normal];
 const hint=f.normals?.find(Boolean)||f.normal||(Math.abs(n[1])>.75?[0,1,0]:Math.abs(n[2])>.25?[0,0,1]:[1,0,0]);
 if(dot(n,hint)<0)n.forEach((x,i)=>{n[i]=-x});
 const basis=planeBasis(n),edges=[delta(corners[1],corners[0]),delta(corners[3],corners[0])];
 if(Math.abs(dot(norm(edges[1]),basis.u))>Math.abs(dot(norm(edges[0]),basis.u)))edges.reverse();
 const [width,height]=edges.map(v=>Math.hypot(...v));
 const [right,up]=edges.map((v,i)=>norm(v).map(x=>x*(dot(v,i?basis.v:basis.u)<0?-1:1)));
 const message=fmMessage(f.fmFrequency);
 const pitchFor=lines=>Math.min(width/(6*Math.max(...lines.map(l=>l.length))+2),height/(7*lines.length+1));
 const single=[message],stacked=["Tune into",message.slice(10)];
 const lines=pitchFor(single)>=pitchFor(stacked)?single:stacked,pitch=pitchFor(lines);
 const leds=[];
 lines.forEach((line,lineIndex)=>Array.from(line).forEach((letter,i)=>{
  letters[letter].forEach((bits,y)=>{
   for(let x=0;x<5;x++)if(bits&(16>>x)){
    const dx=(6*i+x-(6*line.length-2)/2)*pitch;
    const dy=((lines.length-1)*3.5+2-lineIndex*7-y)*pitch;
    leds.push(center.map((value,k)=>value+right[k]*dx+up[k]*dy+n[k]*.018));
   }
  });
 }));
 return {leds,pitch,corners:corners.map(p=>p.map((value,k)=>value+n[k]*.012))};
}

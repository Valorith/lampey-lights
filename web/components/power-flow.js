import {visibleFlowSpans} from "../lib/power-flow.js";

const namespace="http://www.w3.org/2000/svg";
const layers=[
 // Start each shorter, brighter stroke closer to the leading tip.
 {tail:1,width:2.6,alpha:.16},
 {tail:.83,width:1.65,alpha:.42},
 {tail:.56,width:1.08,alpha:.88},
 {tail:.24,width:.74,alpha:1,hot:true}
];

export function powerFlowOverlay(host){
 const svg=document.createElementNS(namespace,"svg");
 svg.classList.add("powerFlow");svg.setAttribute("aria-hidden","true");host.append(svg);
 let lastRoutes=null,lastView="";
 function update(routes,view,project){
  if(routes===lastRoutes&&view===lastView)return;
  lastRoutes=routes;lastView=view;
  const content=document.createDocumentFragment(),now=performance.now()/1000;
  for(const route of routes){
   const {length,spans}=visibleFlowSpans(route.points,p=>project(p,route.width));
   const routeLength=route.length??length,interval=Math.max(1.7,Math.min(3.4,routeLength)),duration=interval/.72;
   const tail=Math.min(.8,routeLength*.45);
   for(const span of spans){
    const length=span.end-span.start;
    const d=span.screen.map(({x,y},i)=>(i?"L":"M")+x.toFixed(1)+" "+y.toFixed(1)).join("");
    const width=span.screen[Math.floor(span.screen.length/2)].width;
    for(const layer of layers){
     const path=document.createElementNS(namespace,"path"),dash=tail*layer.tail;
     path.setAttribute("d",d);path.setAttribute("pathLength",String(length));
     path.setAttribute("stroke",layer.hot?"#fff3d5":route.color);
     path.setAttribute("stroke-opacity",String(layer.alpha));
     path.setAttribute("stroke-width",String(width*layer.width));
     path.setAttribute("stroke-dasharray",dash+" "+(interval-dash));
     // SVG dash offset increases towards the source. The leading tips of
     // all four strokes coincide even when a wall divides the visible path.
     const offset=(route.offset||0)+span.start+dash;
     path.setAttribute("stroke-dashoffset",String(offset));
     path.style.setProperty("--flow-start",String(offset));
     path.style.setProperty("--flow-end",String(offset-interval));
     path.style.animationDuration=duration+"s";
     path.style.animationDelay=-(now%duration)+"s";
     content.append(path);
    }
   }
  }
  svg.replaceChildren(content);
 }
 function clear(){if(lastRoutes!==null){svg.replaceChildren();lastRoutes=null}}
 return {update,clear};
}

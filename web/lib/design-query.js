// Read-only views of a design for AI tools (WebMCP in the page and the MCP server).
import {patchText,review} from "./patch.js";

export const kinds={fixtures:"light",plants:"plant",devices:"box",cables:"cable"};
const ft=m=>Math.round(m/.3048*10)/10;

export function itemsOf(design){
 const out=[];
 for(const group of Object.keys(kinds))for(const row of design?.[group]||[])out.push({group,row});
 return out;
}

export function summary({group,row},design){
 const base={id:row.id,kind:kinds[group],name:row.name,visible:row.visible!==false};
 if(group==="fixtures")return {...base,zone:row.zone,shape:row.icicle?"icicles":row.shape,type:row.type,color:row.color,count:row.count,
  placed:row.points.length>0,locked:!!row.locked,mount:row.mount||undefined,patch:patchText(row,design),visualGroup:row.visualGroup||undefined};
 if(group==="plants")return {...base,species:row.kind,heightFt:ft(row.height),locked:!!row.locked};
 if(group==="devices")return {...base,model:row.model,unit:row.unit,network:design.networks.find(n=>n.id===row.net)?.name,placed:!!row.point,locked:!!row.locked};
 return {...base,cableKind:row.kind,from:row.from,to:row.to};
}

export function findItem(design,key){
 const hit=itemsOf(design).find(i=>i.row.id===key);
 if(!hit)throw new Error("No item with id "+key+". Use find_items to look up ids.");
 return hit;
}

export function findItems(design,{query="",kind,visible,limit=50,offset=0}={}){
 const q=query.trim().toLowerCase();
 const rows=itemsOf(design).filter(i=>(!kind||kinds[i.group]===kind)&&(visible===undefined||(i.row.visible!==false)===visible)&&
  (!q||(i.row.name+" "+(i.row.zone||"")).toLowerCase().includes(q)));
 return {total:rows.length,items:rows.slice(offset,offset+limit).map(i=>summary(i,design))};
}

export function designCounts(d){
 return {lights:d.fixtures.length,bulbs:d.fixtures.reduce((n,f)=>n+f.count,0),plants:(d.plants||[]).length,boxes:d.devices.length,
  networks:d.networks.length,cables:(d.cables||[]).length,hidden:itemsOf(d).filter(i=>i.row.visible===false).length};
}

export const designIssues=design=>review(design).map(({id,name,message,level})=>({id,name,message,level}));

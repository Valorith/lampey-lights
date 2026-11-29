// A stateless MCP server (Streamable HTTP, JSON responses) over JSON-RPC 2.0.
// The route supplies `ctx` = {principal, store, shows}; see app/api/mcp/route.ts.
import {mcpTools} from "./mcp-tools.js";
import {validate} from "./webmcp.js";
import {can} from "./permissions.js";

export const protocolVersions=["2025-11-25","2025-06-18","2025-03-26"];
export const serverInfo={name:"lampey-lights",title:"Lampey Lights",version:"1.0.0"};
const instructions="Lampey Lights plans a home Christmas light display on a 3D model of the property and patches it to Light-O-Rama controllers. "+
 "Call get_overview first. Use find_items for ids and list_mount_guides before add_strand. Edits save to the shared design immediately; "+
 "remove_items is permanent, so confirm with the person first. Positions are metres in the property model with y up.";

const error=(id,code,message)=>({jsonrpc:"2.0",id:id??null,error:{code,message}});
const ok=(id,result)=>({jsonrpc:"2.0",id,result});
const usable=principal=>mcpTools.filter(t=>can(principal.role,t.permission));
const asContent=(result,isError=false)=>({content:[{type:"text",text:JSON.stringify(result,null,1)}],
 ...(result&&typeof result==="object"&&!Array.isArray(result)?{structuredContent:result}:{}),isError});

export async function handleMessage(msg,ctx){
 if(!msg||typeof msg!=="object"||msg.jsonrpc!=="2.0"||typeof msg.method!=="string")return error(msg?.id,-32600,"Invalid request");
 const {id,method,params={}}=msg;
 if(id===undefined)return null;
 if(method==="initialize"){
  const asked=params.protocolVersion;
  return ok(id,{protocolVersion:protocolVersions.includes(asked)?asked:protocolVersions[0],capabilities:{tools:{listChanged:false}},serverInfo,instructions});
 }
 if(method==="ping")return ok(id,{});
 if(method==="tools/list")return ok(id,{tools:usable(ctx.principal).map(({name,description,inputSchema,annotations})=>({name,description,inputSchema,...(annotations?{annotations}:{})}))});
 if(method==="tools/call"){
  const tool=mcpTools.find(t=>t.name===params.name);
  if(!tool)return error(id,-32602,"Unknown tool: "+params.name);
  if(!can(ctx.principal.role,tool.permission))return ok(id,asContent({error:"Your access token's role ("+ctx.principal.role+") doesn't allow "+tool.name},true));
  const checked=validate(tool.inputSchema,params.arguments??{});
  if(checked.error)return ok(id,asContent({error:checked.error},true));
  try{
   const result=await tool.run(ctx,checked.value);
   return ok(id,asContent(result,!!result?.error));
  }catch(e){return ok(id,asContent({error:e?.message||"The tool failed"},true))}
 }
 return error(id,-32601,"Method not found: "+method);
}

/** Handle one message or a batch. Returns the response body, or null when nothing needs a reply. */
export async function handleRpc(body,ctx){
 if(Array.isArray(body)){
  if(!body.length)return error(null,-32600,"Empty batch");
  const out=(await Promise.all(body.slice(0,50).map(m=>handleMessage(m,ctx)))).filter(Boolean);
  return out.length?out:null;
 }
 return handleMessage(body,ctx);
}

import {env} from "cloudflare:workers";
import {showSchema} from "../../../lib/show";
import {handleRpc} from "../../../lib/mcp-server.js";
import {getPrincipal,json} from "../../../lib/auth-server";

// MCP over Streamable HTTP (stateless, JSON responses). Authenticate with a personal access
// token: `Authorization: Bearer llt_…`, created from the account menu in the planner.
const db=()=>env.DB!;
const unauthorized=(message:string)=>json({jsonrpc:"2.0",id:null,error:{code:-32001,message}},401,{"WWW-Authenticate":'Bearer realm="lampey-lights"'});

const store={
 async list(){return (await db().prepare("SELECT id,name,revision,updated FROM designs ORDER BY updated DESC").all()).results},
 async get(id?:string){
  const row=id?await db().prepare("SELECT id,body,revision FROM designs WHERE id=?").bind(id).first<{id:string,body:string,revision:number}>():
   await db().prepare("SELECT id,body,revision FROM designs ORDER BY updated DESC LIMIT 1").first<{id:string,body:string,revision:number}>();
  if(!row)throw new Error(id?"No design with id "+id+". Use list_designs.":"No designs are saved yet.");
  return {id:row.id,revision:row.revision,design:showSchema.parse(JSON.parse(row.body))};
 },
 async save(id:string,revision:number,design:unknown){
  const body=JSON.stringify(design);
  if(body.length>900000)throw new Error("Design is too large");
  const r=await db().prepare("UPDATE designs SET name=?,body=?,revision=revision+1,updated=? WHERE id=? AND revision=?").bind((design as {name:string}).name,body,Date.now(),id,revision).run();
  return r.meta.changes?{ok:true,revision:revision+1}:{ok:false};
 }
};
const shows={async get(project:string){
 const row=await db().prepare("SELECT name,version,manifest FROM lor_shows WHERE project=?").bind(project).first<{name:string,version:number,manifest:string|null}>();
 return row?{name:row.name,version:row.version,manifest:row.manifest?JSON.parse(row.manifest):null}:null;
}};

export async function POST(req:Request){
 // Read the body first: the Workers runtime fails if a response goes out before it is consumed.
 const text=await req.text().catch(()=>"");
 // Browsers can't reach this cross-site (guards against DNS rebinding); MCP clients send no Origin.
 const origin=req.headers.get("Origin");
 if(origin&&origin!==new URL(req.url).origin)return json({error:"Origin not allowed"},403);
 if(!/^Bearer\s+/i.test(req.headers.get("Authorization")||""))return unauthorized("An access token is required. Create one from the account menu in Lampey Lights.");
 const principal=await getPrincipal(req);
 if("error" in principal)return unauthorized(principal.error);
 if(text.length>1000000)return json({error:"Request too large"},413);
 let body;
 try{body=JSON.parse(text)}catch{return json({jsonrpc:"2.0",id:null,error:{code:-32700,message:"Parse error"}},400)}
 const out=await handleRpc(body,{principal,store,shows});
 return out===null?new Response(null,{status:202}):json(out);
}

export function GET(){return new Response("This MCP endpoint accepts POST only.",{status:405,headers:{Allow:"POST"}})}
export function DELETE(){return new Response(null,{status:405,headers:{Allow:"POST"}})}

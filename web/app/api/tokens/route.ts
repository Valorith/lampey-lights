import {env} from "cloudflare:workers";
import {tokenRoles} from "../../../lib/permissions.js";
import {authorize,drain,json,newSecret,sha256Hex} from "../../../lib/auth-server";

// Personal access tokens for MCP and API clients. Each member sees and manages only their own.
// Tokens cannot create tokens, so a leaked token cannot mint replacements.
const db=()=>env.DB!;
async function owner(req:Request){
 const a=await authorize(req,"tokens:own");if("response" in a)return a;
 if(a.principal.via!=="session"||!a.principal.member){await drain(req);return {response:json({error:"Sign in as a member to manage access tokens."},403)}}
 return a;
}

export async function GET(req:Request){
 const a=await owner(req);if("response" in a)return a.response;
 const r=await db().prepare("SELECT id,name,role,created,last_used,expires,revoked FROM access_tokens WHERE email=? ORDER BY created DESC").bind(a.principal.email).all();
 return json({tokens:r.results});
}

// {name, role, days?}: returns the token once; only its hash is stored.
export async function POST(req:Request){
 const a=await owner(req);if("response" in a)return a.response;
 let body;try{body=await req.json()}catch{return json({error:"Invalid request"},400)}
 const name=String(body?.name||"").trim().slice(0,80),role=body?.role,days=body?.days===undefined||body?.days===null?null:Number(body.days);
 if(!name)return json({error:"Name the token"},400);
 if(!tokenRoles(a.principal.role).includes(role))return json({error:"A token can't have more access than you"},403);
 if(days!==null&&(!Number.isInteger(days)||days<1||days>365))return json({error:"Expiry must be 1 to 365 days"},400);
 const count=(await db().prepare("SELECT COUNT(*) AS n FROM access_tokens WHERE email=? AND revoked IS NULL").bind(a.principal.email).first<{n:number}>())?.n||0;
 if(count>=20)return json({error:"Revoke an old token first (limit 20)"},400);
 const token=newSecret("llt_"),id=crypto.randomUUID(),now=Date.now();
 await db().prepare("INSERT INTO access_tokens(id,token_hash,email,name,role,created,expires) VALUES(?,?,?,?,?,?,?)")
  .bind(id,await sha256Hex(token),a.principal.email,name,role,now,days?now+days*86400000:null).run();
 return json({id,name,role,token,expires:days?now+days*86400000:null});
}

export async function DELETE(req:Request){
 const a=await owner(req);if("response" in a)return a.response;
 const id=new URL(req.url).searchParams.get("id")||"";
 const r=await db().prepare("UPDATE access_tokens SET revoked=? WHERE id=? AND email=? AND revoked IS NULL").bind(Date.now(),id,a.principal.email).run();
 return r.meta.changes?json({ok:true}):json({error:"Token not found"},404);
}

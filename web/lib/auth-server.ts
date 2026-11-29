import {env} from "cloudflare:workers";
import {authEnabled} from "./auth-config.js";
import {anonymousRole,can,isRole,lower,rank} from "./permissions.js";

// Who is making a request: an access token (Bearer), a browser session cookie, or nobody.
export type Principal={email:string|null,name:string,role:string,via:"token"|"session"|"anonymous",tokenId?:string,member:boolean};
export const sessionCookie="ll_session";
export const sessionDays=30;

const db=()=>env.DB!;
const json=(data:unknown,status=200,headers:Record<string,string>={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...headers}});
export {json};

export async function sha256Hex(text:string){
 const d=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)));
 return [...d].map(b=>b.toString(16).padStart(2,"0")).join("");
}
export function newSecret(prefix:string){
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 return prefix+btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
// Cookie-authenticated writes must come from this site (SameSite=Lax covers most of this too).
export function sameOrigin(req:Request){
 const origin=req.headers.get("Origin");
 return !origin||origin===new URL(req.url).origin;
}
function cookie(req:Request,name:string){
 for(const part of (req.headers.get("Cookie")||"").split(";")){const [k,...v]=part.trim().split("=");if(k===name)return v.join("=")}
 return "";
}
const higher=(a:string,b:string)=>rank(a)>=rank(b)?a:b;
const anonymous=():Principal=>({email:null,name:"",role:anonymousRole(authEnabled()),via:"anonymous",member:false});

export async function memberRole(email:string){
 const row=await db().prepare("SELECT role FROM members WHERE email=?").bind(email).first<{role:string}>();
 return row&&isRole(row.role)?row.role:null;
}

/** Resolve the caller. Returns {error} for a bad or revoked token so it is never treated as anonymous. */
export async function getPrincipal(req:Request):Promise<Principal|{error:string}>{
 const auth=req.headers.get("Authorization")||"";
 if(/^Bearer\s+/i.test(auth)){
  const hash=await sha256Hex(auth.replace(/^Bearer\s+/i,"").trim()),now=Date.now();
  const t=await db().prepare("SELECT id,email,name,role,last_used,expires,revoked FROM access_tokens WHERE token_hash=?").bind(hash).first<{id:string,email:string,name:string,role:string,last_used:number|null,expires:number|null,revoked:number|null}>();
  if(!t||t.revoked||(t.expires&&t.expires<now))return {error:"Invalid or expired access token"};
  // A token never outranks its owner's current membership; removing the member disables it.
  const role=await memberRole(t.email);
  if(!role)return {error:"The token's owner no longer has access"};
  if(!t.last_used||now-t.last_used>5*60*1000)await db().prepare("UPDATE access_tokens SET last_used=? WHERE id=?").bind(now,t.id).run();
  return {email:t.email,name:t.name,role:lower(t.role,role),via:"token",tokenId:t.id,member:true};
 }
 const token=cookie(req,sessionCookie);
 const safe=req.method==="GET"||req.method==="HEAD"||sameOrigin(req);
 if(token&&safe){
  const s=await db().prepare("SELECT email,name,expires FROM sessions WHERE token_hash=?").bind(await sha256Hex(token)).first<{email:string,name:string,expires:number}>();
  if(s&&s.expires>Date.now()){
   const role=await memberRole(s.email);
   return {email:s.email,name:s.name,role:higher(role||"viewer",anonymous().role),via:"session",member:!!role};
  }
 }
 return anonymous();
}

// Answering before reading a request body makes the Workers runtime throw later, so read it first.
export async function drain(req:Request){if(req.body&&!req.bodyUsed)await req.arrayBuffer().catch(()=>{})}

/** The caller if they hold `permission`, otherwise a 401/403 response to return. */
export async function authorize(req:Request,permission:string):Promise<{principal:Principal}|{response:Response}>{
 const p=await getPrincipal(req);
 if(!("error" in p)&&can(p.role,permission))return {principal:p};
 await drain(req);
 if("error" in p)return {response:json({error:p.error},401,{"WWW-Authenticate":'Bearer error="invalid_token"'})};
 return {response:p.via==="anonymous"?json({error:"Sign in to do this."},401):json({error:"Your role doesn't allow this."},403)};
}

export function sessionCookieHeader(value:string,maxAge:number,req:Request){
 const secure=new URL(req.url).protocol==="https:"?"; Secure":"";
 return `${sessionCookie}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

import {env} from "cloudflare:workers";
import {authEnabled,googleClientId} from "../../../lib/auth-config.js";
import {verifyGoogleIdToken} from "../../../lib/google-jwt.js";
import {seedInitialOwner} from "../../../lib/initial-owner.js";
import {allowed,tokenRoles} from "../../../lib/permissions.js";
import {drain,getPrincipal,json,newSecret,sameOrigin,sessionCookieHeader,sessionDays,sha256Hex,sessionCookie} from "../../../lib/auth-server";

// GET: who am I. POST {credential}: exchange a Google ID token for a session. DELETE: sign out.
export async function GET(req:Request){
 const p=await getPrincipal(req);
 const enabled=authEnabled(),base={authEnabled:enabled,googleClientId:enabled?googleClientId:""};
 if("error" in p)return json({...base,user:null,role:"viewer",permissions:allowed("viewer")});
 return json({...base,user:p.email?{email:p.email,name:p.name,member:p.member}:null,role:p.role,permissions:allowed(p.role),tokenRoles:p.member?tokenRoles(p.role):[]});
}

export async function POST(req:Request){
 if(!authEnabled()||!sameOrigin(req)){await drain(req);return json({error:authEnabled()?"Wrong origin":"Sign-in is not configured"},authEnabled()?403:404)}
 let credential;
 try{credential=(await req.json())?.credential}catch{return json({error:"Invalid request"},400)}
 let who;
 try{who=await verifyGoogleIdToken(credential,googleClientId)}catch(e){return json({error:(e as Error).message},401)}
 const now=Date.now(),db=env.DB!;
 await seedInitialOwner(db,env.INITIAL_OWNER_EMAIL,who,now);
 await db.prepare("UPDATE members SET name=?,google_sub=COALESCE(google_sub,?),last_seen=? WHERE email=? AND (google_sub IS NULL OR google_sub=?)").bind(who.name,who.sub,now,who.email,who.sub).run();
 const member=await db.prepare("SELECT google_sub FROM members WHERE email=?").bind(who.email).first<{google_sub:string|null}>();
 if(member&&member.google_sub&&member.google_sub!==who.sub)return json({error:"This email belongs to a different Google account"},403);
 const token=newSecret("lls_");
 await db.batch([
  db.prepare("DELETE FROM sessions WHERE expires<?").bind(now),
  db.prepare("INSERT INTO sessions(token_hash,email,name,created,expires) VALUES(?,?,?,?,?)").bind(await sha256Hex(token),who.email,who.name,now,now+sessionDays*86400000)
 ]);
 return json({ok:true},200,{"Set-Cookie":sessionCookieHeader(token,sessionDays*86400,req)});
}

export async function DELETE(req:Request){
 if(!sameOrigin(req))return json({error:"Wrong origin"},403);
 const token=(req.headers.get("Cookie")||"").split(";").map(s=>s.trim()).find(s=>s.startsWith(sessionCookie+"="))?.slice(sessionCookie.length+1);
 if(token)await env.DB!.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256Hex(token)).run();
 return json({ok:true},200,{"Set-Cookie":sessionCookieHeader("",0,req)});
}

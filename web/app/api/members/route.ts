import {env} from "cloudflare:workers";
import {canAssign,isRole} from "../../../lib/permissions.js";
import {authorize,json} from "../../../lib/auth-server";

// Admins list, add, re-role and remove members. See canAssign for who may change whom.
const db=()=>env.DB!;
const emailOk=(e:unknown):e is string=>typeof e==="string"&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const owners=async()=>(await db().prepare("SELECT COUNT(*) AS n FROM members WHERE role='owner'").first<{n:number}>())?.n||0;
const roleOf=async(email:string)=>(await db().prepare("SELECT role FROM members WHERE email=?").bind(email).first<{role:string}>())?.role||null;

export async function GET(req:Request){
 const a=await authorize(req,"members:read");if("response" in a)return a.response;
 const r=await db().prepare("SELECT email,role,name,added_by,created,last_seen FROM members ORDER BY created").all();
 return json({members:r.results});
}

// {email, role}: add someone or change their role.
export async function PUT(req:Request){
 const a=await authorize(req,"members:write");if("response" in a)return a.response;
 let body;try{body=await req.json()}catch{return json({error:"Invalid request"},400)}
 const email=String(body?.email||"").trim().toLowerCase(),role=body?.role;
 if(!emailOk(email)||!isRole(role))return json({error:"Enter an email and a role"},400);
 const from=await roleOf(email);
 const denied=canAssign(a.principal.role,from,role,await owners());
 if(denied)return json({error:denied},403);
 if(from)await db().prepare("UPDATE members SET role=? WHERE email=?").bind(role,email).run();
 else await db().prepare("INSERT INTO members(email,role,added_by,created) VALUES(?,?,?,?)").bind(email,role,a.principal.email||"",Date.now()).run();
 return json({email,role});
}

export async function DELETE(req:Request){
 const a=await authorize(req,"members:write");if("response" in a)return a.response;
 const email=(new URL(req.url).searchParams.get("email")||"").toLowerCase();
 const from=await roleOf(email);
 if(!from)return json({error:"Not a member"},404);
 const denied=canAssign(a.principal.role,from,null,await owners());
 if(denied)return json({error:denied},403);
 // Their tokens stop working with the membership; sessions fall back to viewer.
 await db().batch([db().prepare("DELETE FROM members WHERE email=?").bind(email),db().prepare("UPDATE access_tokens SET revoked=? WHERE email=? AND revoked IS NULL").bind(Date.now(),email)]);
 return json({ok:true});
}

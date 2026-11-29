import {env} from "cloudflare:workers";
import {authorize,drain} from "../../../lib/auth-server";
import {hashPattern,manifestFiles,manifestSchema,maxParts,partBytes,projectPattern} from "../../../lib/show-share";

// The shared Light-O-Rama show for a project, plus the content-addressed file parts it names.
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const maxPartChars=Math.ceil(partBytes/3)*4;
// Unreferenced parts younger than this may belong to an upload still in progress.
const orphanAge=60*60*1000;
type Row={show_id:string,version:number,name:string,manifest:string|null};

const db=()=>env.DB!;
const current=(project:string)=>db().prepare("SELECT show_id,version,name,manifest FROM lor_shows WHERE project=?").bind(project).first<Row>();
const head=(row:Row|null)=>row?{version:row.version,showId:row.show_id,name:row.name,cleared:!row.manifest}:{version:0,showId:"",name:"",cleared:false};

export async function GET(req:Request){
 const a=await authorize(req,"show:read");if("response" in a)return a.response;
 const url=new URL(req.url),project=url.searchParams.get("project")||"",blob=url.searchParams.get("blob")||"";
 if(blob){
  const part=Number(url.searchParams.get("part")||0);
  if(!hashPattern.test(blob)||!Number.isInteger(part)||part<0||part>=maxParts)return json({error:"Invalid file"},400);
  const row=await db().prepare("SELECT data FROM lor_blobs WHERE hash=? AND part=?").bind(blob,part).first<{data:string}>();
  if(!row)return json({error:"File not found"},404);
  // Content-addressed: a hash always names the same bytes.
  return new Response(row.data,{headers:{"Content-Type":"text/plain","Cache-Control":"public, max-age=31536000, immutable"}});
 }
 if(!projectPattern.test(project))return json({error:"Invalid project"},400);
 const row=await current(project);
 if(url.searchParams.has("head"))return json(head(row));
 return json({...head(row),manifest:row?.manifest?JSON.parse(row.manifest):null});
}

// {hashes:[...]} → {have:{hash:[part,…]}} so uploads skip parts already stored.
export async function POST(req:Request){
 const a=await authorize(req,"show:write");if("response" in a)return a.response;
 let hashes:unknown;
 try{hashes=(await req.json())?.hashes}catch{return json({error:"Invalid request"},400)}
 if(!Array.isArray(hashes)||hashes.length>1000||!hashes.every(h=>typeof h==="string"&&hashPattern.test(h)))return json({error:"Invalid request"},400);
 const have:Record<string,number[]>={};
 const unique=[...new Set(hashes as string[])];
 for(let i=0;i<unique.length;i+=90){
  const batch=unique.slice(i,i+90);
  const r=await db().prepare(`SELECT hash,part FROM lor_blobs WHERE hash IN (${batch.map(()=>"?").join(",")})`).bind(...batch).all<{hash:string,part:number}>();
  for(const x of r.results)(have[x.hash]??=[]).push(x.part);
 }
 return json({have});
}

export async function PUT(req:Request){
 const a=await authorize(req,"show:write");if("response" in a)return a.response;
 const url=new URL(req.url),blob=url.searchParams.get("blob");
 if(blob!==null){
  const part=Number(url.searchParams.get("part")),parts=Number(url.searchParams.get("parts"));
  if(!hashPattern.test(blob)||!Number.isInteger(parts)||parts<1||parts>maxParts||!Number.isInteger(part)||part<0||part>=parts){await drain(req);return json({error:"Invalid file part"},400)}
  const data=await req.text();
  if(!data.length||data.length>maxPartChars||!/^[A-Za-z0-9+/]+=*$/.test(data))return json({error:"Invalid file part"},400);
  await db().prepare("INSERT OR REPLACE INTO lor_blobs(hash,part,parts,data,created) VALUES(?,?,?,?,?)").bind(blob,part,parts,data,Date.now()).run();
  return json({ok:true});
 }
 const project=url.searchParams.get("project")||"";
 if(!projectPattern.test(project))return json({error:"Invalid project"},400);
 let data;
 try{const body=await req.text();if(body.length>1800000)return json({error:"Show is too large"},413);data=JSON.parse(body)}catch{return json({error:"Invalid show"},400)}
 const m=manifestSchema.safeParse(data?.manifest);
 const showId=data?.showId,base=data?.baseVersion;
 if(!m.success||typeof showId!=="string"||!/^[a-zA-Z0-9-]{1,80}$/.test(showId)||!Number.isInteger(base)||base<0)return json({error:"Invalid show"},400);
 // Every named file must be fully uploaded first.
 const files=manifestFiles(m.data),need=new Map(files.map(f=>[f.hash,f.parts]));
 const counts=new Map<string,number>(),hashes=[...need.keys()];
 for(let i=0;i<hashes.length;i+=90){
  const batch=hashes.slice(i,i+90);
  const r=await db().prepare(`SELECT hash,COUNT(*) AS n FROM lor_blobs WHERE hash IN (${batch.map(()=>"?").join(",")}) GROUP BY hash`).bind(...batch).all<{hash:string,n:number}>();
  for(const x of r.results)counts.set(x.hash,x.n);
 }
 if(hashes.some(h=>(counts.get(h)||0)<need.get(h)!))return json({error:"Some show files did not finish uploading. Try again."},409);
 const row=await current(project),version=row?.version||0;
 // A replacement the user confirmed (`force`) wins; edits must start from the current version.
 if(!data.force&&base!==version)return json({error:"The shared show changed.",...head(row)},409);
 const body=JSON.stringify(m.data),now=Date.now();
 const result=row?await db().prepare("UPDATE lor_shows SET show_id=?,version=version+1,name=?,manifest=?,updated=? WHERE project=? AND version=?").bind(showId,m.data.name,body,now,project,version).run():
  await db().prepare("INSERT INTO lor_shows(project,show_id,version,name,manifest,updated) VALUES(?,?,1,?,?,?) ON CONFLICT(project) DO NOTHING").bind(project,showId,m.data.name,body,now).run();
 if(!result.meta.changes)return json({error:"The shared show changed.",...head(await current(project))},409);
 await collect();
 return json({version:version+1,showId});
}

// Clearing keeps the row, so browsers holding an older local copy know not to share it again.
export async function DELETE(req:Request){
 const a=await authorize(req,"show:write");if("response" in a)return a.response;
 const url=new URL(req.url),project=url.searchParams.get("project")||"";
 if(!projectPattern.test(project))return json({error:"Invalid project"},400);
 const row=await current(project);
 if(!row)return json({version:0});
 await db().prepare("UPDATE lor_shows SET show_id='',version=version+1,name='',manifest=NULL,updated=? WHERE project=?").bind(Date.now(),project).run();
 await collect();
 return json({version:row.version+1});
}

// Drop stored parts that no show names any more.
async function collect(){
 const used=new Set<string>();
 const shows=await db().prepare("SELECT manifest FROM lor_shows WHERE manifest IS NOT NULL").all<{manifest:string}>();
 for(const s of shows.results)for(const f of manifestFiles(JSON.parse(s.manifest)))used.add(f.hash);
 const old=await db().prepare("SELECT DISTINCT hash FROM lor_blobs WHERE created<?").bind(Date.now()-orphanAge).all<{hash:string}>();
 const drop=old.results.map(r=>r.hash).filter(h=>!used.has(h));
 for(let i=0;i<drop.length;i+=50)await db().batch(drop.slice(i,i+50).map(h=>db().prepare("DELETE FROM lor_blobs WHERE hash=?").bind(h)));
}

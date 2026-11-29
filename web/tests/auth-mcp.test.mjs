import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {seedInitialOwner} from "../lib/initial-owner.js";
import {sample,showSchema} from "../lib/show.js";
import {anonymousRole,can,canAssign,tokenRoles} from "../lib/permissions.js";
import {verifyGoogleIdToken} from "../lib/google-jwt.js";
import {buildStrand,mountGuides,slicePath} from "../lib/strand-builder.js";
import {handleRpc} from "../lib/mcp-server.js";

test("only the configured Google identity can seed an empty membership table", async t => {
 const sqlite = new DatabaseSync(":memory:");
 t.after(() => sqlite.close());
 sqlite.exec("CREATE TABLE members(email TEXT PRIMARY KEY, role TEXT, google_sub TEXT, created INTEGER)");
 const db = {prepare: sql => ({bind: (...args) => ({run: () => sqlite.prepare(sql).run(...args)})})};
 const owner = {email: "owner@example.test", sub: "verified-owner"};
 const other = {email: "other@example.test", sub: "other-account"};
 const members = () => sqlite.prepare("SELECT * FROM members").all().map(row => ({...row}));
 await seedInitialOwner(db, undefined, owner, 1);
 await seedInitialOwner(db, owner.email, other, 1);
 assert.deepEqual(members(), []);
 await seedInitialOwner(db, " OWNER@example.test ", owner, 2);
 await seedInitialOwner(db, owner.email, owner, 3);
 assert.deepEqual(members(), [{email:owner.email, role:"owner", google_sub:owner.sub, created:2}]);
 sqlite.prepare("UPDATE members SET role = 'viewer' WHERE email = ?").run(owner.email);
 await seedInitialOwner(db, owner.email, owner, 4);
 await seedInitialOwner(db, other.email, other, 5);
 assert.deepEqual(members(), [{email:owner.email, role:"viewer", google_sub:owner.sub, created:2}]);
});

test("roles grant permissions in order, and only owners manage admins",()=>{
 assert.equal(anonymousRole(false),"editor");
 assert.equal(anonymousRole(true),"viewer");
 assert.ok(can("viewer","design:read")&&!can("viewer","design:write"));
 assert.ok(can("editor","show:write")&&!can("editor","members:write"));
 assert.ok(can("admin","members:write"));
 assert.ok(!can("nobody","design:read"));
 assert.equal(canAssign("admin",null,"editor",1),"");
 assert.match(canAssign("admin",null,"admin",1),/Only an owner/);
 assert.match(canAssign("admin","owner","viewer",2),/Only an owner/);
 assert.equal(canAssign("owner","owner","admin",2),"");
 assert.match(canAssign("owner","owner","admin",1),/at least one owner/);
 assert.match(canAssign("owner","owner",null,1),/at least one owner/);
 assert.match(canAssign("editor",null,"viewer",1),/manage members/);
 assert.deepEqual(tokenRoles("editor"),["viewer","editor"]);
});

const b64url=buf=>Buffer.from(buf).toString("base64url");
async function signer(){
 const {publicKey,privateKey}=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const jwk={...(await crypto.subtle.exportKey("jwk",publicKey)),kid:"k1"};
 const sign=async(claims,kid="k1")=>{
  const head=b64url(JSON.stringify({alg:"RS256",kid,typ:"JWT"})),body=b64url(JSON.stringify(claims));
  return head+"."+body+"."+b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",privateKey,new TextEncoder().encode(head+"."+body)));
 };
 return {sign,getKeys:async()=>[jwk]};
}

test("Google ID tokens are checked for signature, issuer, audience, expiry and a verified email",async()=>{
 const {sign,getKeys}=await signer(),now=Date.now(),secs=Math.floor(now/1000);
 const good={iss:"https://accounts.google.com",aud:"client-1",sub:"123",email:"Person@Example.com",email_verified:true,name:"Pat",exp:secs+600,iat:secs};
 const who=await verifyGoogleIdToken(await sign(good),"client-1",{getKeys,now});
 assert.deepEqual([who.sub,who.email,who.name],["123","person@example.com","Pat"]);
 const fails=async(claims,pattern,opts={})=>assert.rejects(verifyGoogleIdToken(opts.token||await sign(claims,opts.kid),opts.client??"client-1",{getKeys,now}),pattern);
 await fails({...good,aud:"other"},/another app/);
 await fails({...good,iss:"https://evil.example"},/not issued by Google/);
 await fails({...good,exp:secs-3600},/expired/);
 await fails({...good,email_verified:false},/not verified/);
 await fails({...good,sub:undefined},/account ID is missing/);
 await fails(good,/Unknown signing key/,{kid:"k2"});
 const forged=(await sign(good)).split(".");forged[1]=b64url(JSON.stringify({...good,email:"admin@example.com"}));
 await fails(good,/signature/,{token:forged.join(".")});
 await fails(good,/not configured/,{client:""});
});

test("strands can be drawn from named guides, partial guides or points",()=>{
 const design=sample(),guides=mountGuides();
 assert.ok(guides.some(g=>g.kind==="window")&&guides.some(g=>g.id==="porch.fascia"));
 const whole=buildStrand(design,{mount:"porch.fascia",preset:"C9 roof bulbs"}).fixture;
 assert.equal(whole.mount,"porch.fascia");assert.equal(whole.type,"ac");
 assert.notEqual(whole.name,"Porch fascia","takes the next free name");
 const half=buildStrand(design,{mount:"porch.fascia",from:0,to:.5,spacingInches:6}).fixture;
 assert.equal(half.mount,"");
 assert.deepEqual(slicePath([[0,0,0],[4,0,0]],.25,.75),[[1,0,0],[3,0,0]]);
 const win=guides.find(g=>g.kind==="window");
 const outline=buildStrand(design,{mount:win.id}).fixture;
 assert.ok(outline.points.length>=5);
 const ice=buildStrand(design,{points:[[0,2,1],[3,2.4,1]],icicles:true}).fixture;
 assert.ok(ice.icicle>0&&ice.points.every(p=>p[1]===2.4));
 assert.match(buildStrand(design,{mount:"nope"}).error,/Unknown mount guide/);
 assert.match(buildStrand(design,{preset:"Spiral tree",mount:"porch.fascia"}).error,/Unknown preset/);
 const added=showSchema.parse({...design,fixtures:[...design.fixtures,whole,half,outline,ice]});
 assert.equal(added.fixtures.length,design.fixtures.length+4);
});

function memoryStore(){
 const rows=new Map([["house",{revision:1,design:sample()}]]);
 return {rows,list:async()=>[...rows].map(([id,r])=>({id,name:r.design.name,revision:r.revision})),
  get:async id=>{const key=id||"house",r=rows.get(key);if(!r)throw new Error("No design with id "+id);return {id:key,revision:r.revision,design:structuredClone(r.design)}},
  save:async(id,revision,design)=>{const r=rows.get(id);if(r.revision!==revision)return {ok:false};rows.set(id,{revision:revision+1,design});return {ok:true,revision:revision+1}}};
}
const call=(ctx,name,args,id=1)=>handleRpc({jsonrpc:"2.0",id,method:"tools/call",params:{name,arguments:args}},ctx);

test("the MCP server initializes, lists tools by role and edits saved designs",async()=>{
 const store=memoryStore(),shows={get:async()=>null};
 const editor={principal:{email:"e@x.test",role:"editor"},store,shows},viewer={principal:{email:"v@x.test",role:"viewer"},store,shows};
 const init=await handleRpc({jsonrpc:"2.0",id:0,method:"initialize",params:{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"t",version:"1"}}},editor);
 assert.equal(init.result.protocolVersion,"2025-06-18");
 assert.ok(init.result.capabilities.tools);
 assert.equal(await handleRpc({jsonrpc:"2.0",method:"notifications/initialized"},editor),null);
 const names=r=>r.result.tools.map(t=>t.name);
 const editorTools=names(await handleRpc({jsonrpc:"2.0",id:1,method:"tools/list"},editor));
 const viewerTools=names(await handleRpc({jsonrpc:"2.0",id:1,method:"tools/list"},viewer));
 assert.ok(editorTools.includes("add_strand")&&!viewerTools.includes("add_strand")&&viewerTools.includes("find_items"));

 const added=await call(editor,"add_strand",{mount:"porch.rail.left",name:"Rail sparkle",color:"#ff0000"});
 assert.equal(added.result.isError,false);
 assert.equal(added.result.structuredContent.revision,2);
 const saved=store.rows.get("house").design.fixtures.find(f=>f.name==="Rail sparkle");
 assert.ok(saved&&saved.color==="#ff0000");

 const denied=await call(viewer,"add_strand",{mount:"porch.rail.left"});
 assert.equal(denied.result.isError,true);
 assert.match(denied.result.content[0].text,/allow/);
 const bad=await call(editor,"update_light",{id:saved.id,color:"blue"});
 assert.match(bad.result.content[0].text,/wrong format/);
 const ice=await call(editor,"convert_strand",{id:saved.id,to:"icicles",dropInches:18});
 assert.equal(ice.result.isError,false);
 assert.equal(store.rows.get("house").design.fixtures.find(f=>f.id===saved.id).icicle,.45);
 const refuse=await call(editor,"remove_items",{ids:[saved.id],confirm:false});
 assert.equal(refuse.result.isError,true);
 assert.ok(store.rows.get("house").design.fixtures.some(f=>f.id===saved.id));
 await call(editor,"remove_items",{ids:[saved.id],confirm:true});
 assert.ok(!store.rows.get("house").design.fixtures.some(f=>f.id===saved.id));
 const found=await call(viewer,"find_items",{query:"porch",kind:"light"});
 assert.ok(found.result.structuredContent.total>0);
 assert.equal((await handleRpc({jsonrpc:"2.0",id:9,method:"nope"},viewer)).error.code,-32601);
 assert.equal((await call(viewer,"nope",{})).error.code,-32602);
 const batch=await handleRpc([{jsonrpc:"2.0",id:1,method:"ping"},{jsonrpc:"2.0",method:"notifications/initialized"}],viewer);
 assert.equal(batch.length,1);
});

import test from "node:test";
import assert from "node:assert/strict";
import {decodeValue,encodeValue,fetchShared,loadShared,publishShared,sha256} from "../lib/show-sync.js";
import {manifestSchema,partBytes} from "../lib/show-share.js";

// A minimal in-memory stand-in for /api/shows.
function fakeServer(){
 const blobs=new Map(),shows=new Map(),log=[];
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
 globalThis.fetch=async(url,init={})=>{
  const u=new URL(url,"http://x"),q=u.searchParams,method=init.method||"GET";log.push(method+" "+u.search);
  if(method==="GET"&&q.has("blob")){const d=blobs.get(q.get("blob")+"/"+q.get("part"));return d?new Response(d):reply({},404)}
  if(method==="GET"){const s=shows.get(q.get("project"));return reply(s?{version:s.version,showId:s.showId,name:s.manifest.name,cleared:false,manifest:s.manifest}:{version:0,showId:"",cleared:false,manifest:null})}
  if(method==="POST"){const have={};for(const h of JSON.parse(init.body).hashes)for(const k of blobs.keys())if(k.startsWith(h+"/"))(have[h]??=[]).push(Number(k.split("/")[1]));return reply({have})}
  if(method==="PUT"&&q.has("blob")){blobs.set(q.get("blob")+"/"+q.get("part"),init.body);return reply({ok:true})}
  const body=JSON.parse(init.body),s=shows.get(q.get("project")),version=s?.version||0;
  assert.ok(manifestSchema.safeParse(body.manifest).success,"manifest validates");
  if(!body.force&&body.baseVersion!==version)return reply({error:"changed",version,showId:s?.showId},409);
  shows.set(q.get("project"),{version:version+1,showId:body.showId,manifest:body.manifest});
  return reply({version:version+1,showId:body.showId});
 };
 return {blobs,shows,log};
}

const sequence=name=>({fileName:name,name,totalCentiseconds:1200,audioName:"song.mp3",
 seqProps:new Map([["p1",{effects:{count:2,starts:Int32Array.from([0,50]),ends:Int32Array.from([50,90]),kinds:Uint8Array.from([1,2])}}]]),
 preview:{props:[{id:"p1",name:"Arch",channels:[]}]},timingGrids:[{name:"Beats",kind:"free",marks:[0,10]}]});

test("sequences keep their Maps and typed arrays through the shared encoding",()=>{
 const seq=sequence("A.loredit"),back=decodeValue(encodeValue(seq));
 assert.ok(back.seqProps instanceof Map);
 const fx=back.seqProps.get("p1").effects;
 assert.ok(fx.starts instanceof Int32Array&&fx.kinds instanceof Uint8Array);
 assert.deepEqual([...fx.ends],[50,90]);
 assert.deepEqual(back.timingGrids,seq.timingGrids);
});

test("a shared show uploads in parts, reloads elsewhere, and resends only what changed",async()=>{
 const server=fakeServer();
 const audio=new Uint8Array(partBytes*2+123).map((_,i)=>i*7%251);
 const show={name:"Winter",sections:{musical:[{name:"A.loredit"}]}};
 const local={show,sequences:[sequence("A.loredit"),sequence("B.loredit")],audioBlobs:new Map([["song.mp3",{name:"song.mp3",mime:"audio/mpeg",bytes:audio}]])};
 const first=await publishShared("house",local,{baseVersion:0,showId:"show-1",force:true});
 assert.equal(first.version,1);
 assert.equal(first.manifest.audio[0].parts,3);
 assert.equal([...server.blobs.keys()].filter(k=>k.startsWith(first.manifest.audio[0].hash)).length,3);

 // Another browser opens the project.
 const remote=await fetchShared("house");
 const loaded=await loadShared(remote.manifest);
 assert.equal(loaded.show.name,"Winter");
 assert.deepEqual(loaded.sequences.map(s=>s.fileName),["A.loredit","B.loredit"]);
 assert.ok(loaded.sequences[0].seqProps.get("p1").effects.starts instanceof Int32Array);
 assert.equal(await sha256(loaded.audioBlobs.get("song.mp3").bytes),first.manifest.audio[0].hash);

 // Editing one sequence uploads just that sequence.
 const uploads=server.log.length;
 const edited={...loaded.sequences[1],totalCentiseconds:1500};
 const second=await publishShared("house",{...loaded,sequences:[loaded.sequences[0],edited]},{baseVersion:1,showId:"show-1"});
 assert.equal(second.version,2);
 assert.equal(server.log.slice(uploads).filter(l=>l.startsWith("PUT ?blob")).length,1);

 // A stale editor is told the show changed instead of overwriting it.
 const stale=await publishShared("house",local,{baseVersion:1,showId:"show-1"});
 assert.equal(stale.conflict.version,2);
});

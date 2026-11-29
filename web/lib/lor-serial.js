// Light-O-Rama RS-485 (Regular & Enhanced ELOR) protocol encoder, Web Serial driver,
// and Falcon Player (.fseq v2) exporter.
// Wire format matches Falcon Player's LOR.cpp, LOREnhanced.cpp, and LORSerial.h.

export const LOR_HEARTBEAT=new Uint8Array([0x00,0xFF,0x81,0x56,0x00]);
export const LOR_HEARTBEAT_MS=450;

// LOR Regular 101-level inverted intensity table:
// 0% -> 0xF0, 100% -> 0x01, 1..99% -> 228 - 2 * percent.
export function lorIntensityByte(value255){
 const v=Math.max(0,Math.min(255,Math.round(value255)));
 const pct=Math.floor((v*100+127)/255);
 if(pct<=0)return 0xF0;
 if(pct>=100)return 0x01;
 return 228-pct*2;
}

// Encode a single Standard LOR intensity command (6 bytes).
export function encodeLorChannelCmd(unitId,channel1Based,value255){
 const ch=Math.max(0,Math.min(15,(channel1Based-1)&0x0F));
 return [0x00,unitId&0xFF,0x03,lorIntensityByte(value255),0x80|ch,0x00];
}

// Build a delta-compressed Standard LOR frame batch for one network.
// `units`: Array<{unitId:number, maxCh:number}>, `channels`: Map<"net|UNIT|ch", 0..255>.
export function encodeLorRegularFrame(netName,units,channels,lastSent,byteBudget=2048){
 const netKey=netName.toLowerCase();
 const out=[];
 for(const {unitId,maxCh} of units){
  if(unitId<1||unitId>0xF0)continue;
  const unitHex=unitId.toString(16).toUpperCase().padStart(2,"0");
  const limit=Math.min(16,maxCh||16);
  for(let ch=1;ch<=limit;ch++){
   if(out.length+6>byteBudget)return new Uint8Array(out);
   const key=`${netKey}|${unitHex}|${ch}`;
   const val=channels.get(key)??0;
   if(lastSent&&lastSent.get(key)===val)continue;
   if(lastSent)lastSent.set(key,val);
   out.push(0x00,unitId,0x03,lorIntensityByte(val),0x80|(ch-1),0x00);
  }
 }
 return new Uint8Array(out);
}

// Emit an ELOR op header: [7:5] opcode, [4:0] count (31 -> extended count in next byte).
function pushElorOp(out,opcode,count){
 while(count>0){
  const chunk=Math.min(255,count);
  if(chunk<=30){
   out.push((opcode<<5)|chunk);
  }else{
   out.push((opcode<<5)|0x1F,chunk);
  }
  count-=chunk;
 }
}

// Encode one unit's channels using Enhanced LOR (ELOR) command 0x8E:
//   0x00 <unitId> 0x8E <ops...> 0x00
// Op 000 = literal bytes (1..255, 0 sent as 1 because 0x00 is delimiter)
// Op 001 = jump (skip unchanged channels)
// Op 010 = repeat (next 3 bytes are one RGB pixel repeated <count> times)
export function encodeElorUnitPacket(unitId,values,prevValues){
 if(unitId<1||unitId>0xF0||!values.length)return new Uint8Array(0);
 const len=Math.min(510,values.length);
 const out=[0x00,unitId&0xFF,0x8E];
 let changed=false;
 let i=0;
 while(i<len){
  // Skip unchanged channels via jump op when prevValues is present.
  let skip=0;
  if(prevValues){
   while(i+skip<len&&prevValues[i+skip]===values[i+skip])skip++;
  }
  if(skip>0){
   if(i+skip>=len)break; // trailing unchanged channels need no jump
   pushElorOp(out,1,skip);
   i+=skip;
   continue;
  }
  // Check for RGB pixel repeat (at least 3 identical consecutive RGB triplets aligned on 3-byte boundary).
  if(i%3===0&&i+9<=len){
   const r=values[i]||1, g=values[i+1]||1, b=values[i+2]||1;
   let reps=1;
   while(i+(reps+1)*3<=len&&reps<255&&(values[i+reps*3]||1)===r&&(values[i+reps*3+1]||1)===g&&(values[i+reps*3+2]||1)===b){
    if(prevValues&&prevValues[i+reps*3]===values[i+reps*3]&&prevValues[i+reps*3+1]===values[i+reps*3+1]&&prevValues[i+reps*3+2]===values[i+reps*3+2])break;
    reps++;
   }
   if(reps>=3){
    pushElorOp(out,2,reps);
    out.push(r,g,b);
    if(prevValues)for(let k=0;k<reps*3;k++)prevValues[i+k]=values[i+k];
    i+=reps*3;
    changed=true;
    continue;
   }
  }
  // Literal run until we hit >=3 unchanged bytes or >=3 repeated pixels or 255 bytes.
  const litStart=i;
  while(i<len&&i-litStart<255){
   if(prevValues){
    let same=0;
    while(i+same<len&&same<3&&prevValues[i+same]===values[i+same])same++;
    if(same>=3)break;
   }
   if(i>litStart&&i%3===0&&i+9<=len){
    const r=values[i]||1, g=values[i+1]||1, b=values[i+2]||1;
    if((values[i+3]||1)===r&&(values[i+4]||1)===g&&(values[i+5]||1)===b&&(values[i+6]||1)===r&&(values[i+7]||1)===g&&(values[i+8]||1)===b)break;
   }
   i++;
  }
  const litCount=i-litStart;
  if(litCount>0){
   pushElorOp(out,0,litCount);
   for(let k=litStart;k<i;k++){
    const v=values[k];
    out.push(v<=0?1:v>=255?255:v);
    if(prevValues)prevValues[k]=v;
   }
   changed=true;
  }
 }
 if(!changed)return new Uint8Array(0);
 out.push(0x00);
 return new Uint8Array(out);
}

// Build an ELOR frame batch across all units on one network.
export function encodeElorNetworkFrame(netName,units,channels,prevUnitBuffers){
 const netKey=netName.toLowerCase();
 const chunks=[];
 let totalLen=0;
 for(const {unitId,maxCh} of units){
  if(unitId<1||unitId>0xF0)continue;
  const unitHex=unitId.toString(16).toUpperCase().padStart(2,"0");
  const len=Math.min(510,Math.max(1,maxCh||16));
  const vals=new Uint8Array(len);
  for(let ch=1;ch<=len;ch++)vals[ch-1]=channels.get(`${netKey}|${unitHex}|${ch}`)??0;
  let prev=prevUnitBuffers?.get(unitId);
  if(prevUnitBuffers&&(!prev||prev.length!==len)){
   prev=new Int16Array(len).fill(-1);
   prevUnitBuffers.set(unitId,prev);
  }
  const pkt=encodeElorUnitPacket(unitId,vals,prev);
  if(pkt.length){chunks.push(pkt);totalLen+=pkt.length}
 }
 const merged=new Uint8Array(totalLen);
 let offset=0;
 for(const c of chunks){merged.set(c,offset);offset+=c.length}
 return merged;
}

// ---------- Web Serial Multi-Network Hardware Controller ----------
export function webSerialSupported(){
 return typeof navigator!=="undefined"&&"serial" in navigator;
}

export function createLorSerialManager(onStatus){
 const links=new Map(); // id -> {id, port, writer, network, protocol, baudRate, lastSent, prevElor, hbTimer, writing, bytesSent, framesSent, label}

 async function safeWrite(link,bytes){
  if(!link.writer||!bytes.length||link.writing)return false;
  link.writing=true;
  try{
   await link.writer.write(bytes);
   link.bytesSent+=bytes.length;
   return true;
  }catch(err){
   onStatus?.({type:"error",id:link.id,message:err?.message||"Serial write error"});
   return false;
  }finally{
   link.writing=false;
  }
 }

 async function connect({network="Regular",protocol="elor",baudRate=500000}={}){
  if(!webSerialSupported())throw new Error("Web Serial API requires Chrome or Edge on desktop.");
  const port=await navigator.serial.requestPort();
  await port.open({baudRate:Number(baudRate)||500000,dataBits:8,stopBits:1,parity:"none",flowControl:"none"});
  const writer=port.writable.getWriter();
  const info=port.getInfo?.()||{};
  const id=crypto.randomUUID();
  const label=info.usbVendorId?`USB ${info.usbVendorId.toString(16).toUpperCase()}:${(info.usbProductId||0).toString(16).toUpperCase()}`:"RS-485 Port";
  const link={
   id,port,writer,network,protocol,baudRate:Number(baudRate)||500000,label,
   lastSent:new Map(),prevElor:new Map(),writing:false,bytesSent:0,framesSent:0,hbTimer:null
  };
  link.hbTimer=setInterval(()=>{safeWrite(link,LOR_HEARTBEAT)},LOR_HEARTBEAT_MS);
  await safeWrite(link,LOR_HEARTBEAT);
  links.set(id,link);
  onStatus?.({type:"change",links:list()});
  return id;
 }

 async function disconnect(id){
  const link=links.get(id);
  if(!link)return;
  clearInterval(link.hbTimer);
  try{link.writer?.releaseLock()}catch{}
  try{await link.port?.close()}catch{}
  links.delete(id);
  onStatus?.({type:"change",links:list()});
 }

 async function disconnectAll(){
  for(const id of [...links.keys()])await disconnect(id);
 }

 function updateLink(id,patch){
  const link=links.get(id);
  if(!link)return;
  if(patch.network!==undefined)link.network=patch.network;
  if(patch.protocol!==undefined)link.protocol=patch.protocol;
  link.lastSent.clear();
  link.prevElor.clear();
  onStatus?.({type:"change",links:list()});
 }

 // Send one evaluated frame across all connected serial adapters.
 async function sendFrame(channels,unitsByNetwork){
  for(const link of links.values()){
   const units=unitsByNetwork.get(link.network.toLowerCase())||[];
   if(!units.length)continue;
   const pkt=link.protocol==="elor"
    ?encodeElorNetworkFrame(link.network,units,channels,link.prevElor)
    :encodeLorRegularFrame(link.network,units,channels,link.lastSent,Math.max(128,Math.floor(link.baudRate/250)));
   if(pkt.length){
    const ok=await safeWrite(link,pkt);
    if(ok)link.framesSent++;
   }
  }
 }

 async function allOff(unitsByNetwork){
  const empty=new Map();
  for(const link of links.values()){
   link.lastSent.clear();
   link.prevElor.clear();
  }
  await sendFrame(empty,unitsByNetwork);
 }

 function list(){
  return [...links.values()].map(l=>({
   id:l.id,label:l.label,network:l.network,protocol:l.protocol,baudRate:l.baudRate,
   bytesSent:l.bytesSent,framesSent:l.framesSent
  }));
 }

 return {connect,disconnect,disconnectAll,updateLink,sendFrame,allOff,list};
}

// ---------- Falcon Player (.fseq v2.0 uncompressed) Exporter ----------
// Bakes an entire sequence into standard FPP .fseq v2 binary + channel mapping manifest.
export function exportFseqV2(seq,evaluateFrame,{stepMs=50}={}){
 // Build deterministic flat channel layout sorted by network -> unitId -> channel.
 const unitSet=new Map();
 for(const prop of seq.preview?.props||[]){
  for(const row of prop.channels||[]){
   const key=`${row.network.toLowerCase()}|${row.unit}`;
   const prev=unitSet.get(key)||{network:row.network,unit:row.unit,unitId:parseInt(row.unit,16)||1,maxCh:0};
   prev.maxCh=Math.max(prev.maxCh,row.endCh);
   unitSet.set(key,prev);
  }
 }
 const units=[...unitSet.values()].sort((a,b)=>a.network.localeCompare(b.network)||a.unitId-b.unitId);
 const channelKeys=[];
 const manifest=[];
 let startCh=1;
 for(const u of units){
  manifest.push({network:u.network,unit:u.unit,startChannel:startCh,channelCount:u.maxCh});
  for(let c=1;c<=u.maxCh;c++)channelKeys.push(`${u.network.toLowerCase()}|${u.unit}|${c}`);
  startCh+=u.maxCh;
 }
 const channelCount=Math.max(1,channelKeys.length);
 const totalMs=(seq.totalCentiseconds||100)*10;
 const frameCount=Math.max(1,Math.ceil(totalMs/stepMs));
 const headerLen=32;
 const out=new Uint8Array(headerLen+channelCount*frameCount);
 const view=new DataView(out.buffer);
 // Magic "PSEQ"
 out[0]=0x50;out[1]=0x53;out[2]=0x45;out[3]=0x51;
 view.setUint16(4,headerLen,true); // channel data offset
 out[6]=0; // minor version 0
 out[7]=2; // major version 2
 view.setUint16(8,headerLen,true); // variable header offset
 view.setUint32(10,channelCount,true);
 view.setUint32(14,frameCount,true);
 out[18]=stepMs;
 out[19]=0; // flags
 out[20]=0; // compression = none
 out[21]=0; // compression blocks
 out[22]=0; // sparse ranges
 out[23]=0; // flags2
 // Unique ID (bytes 24..31)
 view.setUint32(24,Date.now()>>>0,true);

 for(let f=0;f<frameCount;f++){
  const tCs=(f*stepMs)/10;
  const {channels}=evaluateFrame(seq,tCs);
  const base=headerLen+f*channelCount;
  for(let c=0;c<channelKeys.length;c++){
   out[base+c]=channels.get(channelKeys[c])??0;
  }
 }
 return {bytes:out,channelCount,frameCount,stepMs,manifest};
}

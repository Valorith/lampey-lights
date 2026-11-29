import test from "node:test";
import assert from "node:assert/strict";
import {
 argbToRgb,rgbToArgb,parseChannelGrid,
 parseLss,serializeLss,parseLoredit,parseLorPrev,serializeLoredit,importPreviewToDesign
} from "../lib/lor-format.js";
import {
 evaluateSequenceFrame,applyChannelTool,applyChaseTool,formatMotionSettings,
 propGridDimensions,gridToPixelIndex,bindFixtureToProp,resolveFixtureBindings
} from "../lib/lor-engine.js";
import {review} from "../lib/patch.js";
import {
 LOR_HEARTBEAT,lorIntensityByte,encodeLorRegularFrame,encodeElorUnitPacket,exportFseqV2
} from "../lib/lor-serial.js";
import {sample,showSchema} from "../lib/show.js";

const SAMPLE_LSS_S6='((0,1,2,0,,,T,F,F,,PT0S),(0,1,2,0,,(C:/Shows/Shutdown.loredit),T,F,F,(PT0S),PT0S),(1,0,1,0,,,T,F,F,,PT0S),(0,1,2,2,,(C:/Shows/Song1.loredit,Song2.loredit),T,F,F,(PT0S,PT0S),PT0S),,(1,0,1,0,,,T,F,F,,PT0S),,0,(1,,1,0),F,,1)';

const SAMPLE_LOREDIT=`<?xml version="1.0" encoding="utf-8"?>
<sequence saveFileVersion="15" AppVersion="6.3.0.10" id="seq-1" totalCentiseconds="1000" musicFilename="Audio\\Sample.mp3" author="Tester">
  <PreviewClass id="pv-1" Name="Test Preview" Revision="4">
    <PropClass id="prop-ac" Name="Porch String" DeviceType="LOR" StringType="Traditional" TraditionalColors="Warm White" MaxChannels="16" ChannelGrid="Aux A,01,3,3,0,White" Parm1="1" Parm2="50">
      <shape ShapeName="Lines-Connected"><point x="-0.5" y="0.2" /><point x="0.5" y="0.2" /></shape>
    </PropClass>
    <PropClass id="prop-flood" Name="Front Flood" DeviceType="LOR" StringType="DumbRGB" MaxChannels="5" BulbShape="Flood" ChannelGrid="Aux A,40,1,3,0," Parm1="1" Parm2="1">
      <shape ShapeName="Bulbs"><point x="0" y="-0.3" /></shape>
    </PropClass>
    <PropClass id="prop-arch" Name="Arch 1" DeviceType="LOR" StringType="RGB" MaxChannels="510" ChannelGrid="Regular,55,1,30,0," Parm1="1" Parm2="10">
      <shape ShapeName="Arch" OffsetX="-0.2" OffsetY="-0.4" ScaleX="0.1" ScaleY="0.1" Radians="0" />
    </PropClass>
    <PropClass id="prop-tree" Name="Pixel Tree" DeviceType="LOR" StringType="RGB" MaxChannels="150" ChannelGrid="Regular,05,1,12,0,;Regular,06,1,12,0," Parm1="2" Parm2="4">
      <shape ShapeName="Tree 360 wedges" OffsetX="0.3" OffsetY="-0.2" ScaleX="0.1" ScaleY="0.2" Radians="0" />
    </PropClass>
    <PropGroup id="grp-1" Name="All Arches" Arrangement="Horizontal"><member id="prop-arch" orientation="normal" top="0" left="0" /></PropGroup>
  </PreviewClass>
  <TimingGrids>
    <TimingGridFixed name="Fixed 0.05s" spacing="5" />
    <TimingGridFree name="Beats"><timing centisecond="0" /><timing centisecond="50" /><timing centisecond="100" /></TimingGridFree>
  </TimingGrids>
  <SequenceProps>
    <SeqProp id="prop-ac" name="Porch String" EnablePixelChannels="0" OverlayMotionRows="0">
      <channel row="0" col="0" color="0">
        <effect startCentisecond="0" endCentisecond="100" startIntensity="0" endIntensity="100" settings="INTENSITY" />
        <effect startCentisecond="100" endCentisecond="200" intensity="100" settings="SHIMMER" />
        <effect startCentisecond="200" endCentisecond="300" intensity="100" settings="TWINKLE" />
      </channel>
    </SeqProp>
    <SeqProp id="prop-flood" name="Front Flood" EnablePixelChannels="0" OverlayMotionRows="0">
      <channel row="0" col="0" color="0">
        <effect startCentisecond="0" endCentisecond="100" intensity="-16776961" settings="INTENSITY" />
      </channel>
    </SeqProp>
    <SeqProp id="prop-arch" name="Arch 1" EnablePixelChannels="0" OverlayMotionRows="1">
      <track id="tr-1" name="Effects 01">
        <effect startCentisecond="0" endCentisecond="100" intensity="100" settings="Mix_Average|0|0|full|20|lightorama_colorwash:FFFF0000,1:full,full,single_color|lightorama_none::" />
        <effect startCentisecond="100" endCentisecond="200" intensity="100" settings="Mix_Maximum|0|0|full|20|lightorama_blendedbars:FF00FF00,1;FF0000FF,1:down_right,50,12,0|lightorama_curtain:FFFFFFFF,1:center,close,0,once_fit_to_duration" />
        <effect startCentisecond="200" endCentisecond="300" intensity="100" settings="Mix_Overlay|0|0|full|20|lightorama_singleblock:FFFFFF00,1:right,0,0,50,50,100,50,single_color|lightorama_none::" />
        <effect startCentisecond="300" endCentisecond="400" intensity="100" settings="Mix_Alpha_Blend|0|0|full|10|lightorama_scanner:FFFF0000,1:left_and_right,25,50|lightorama_none::" />
        <effect startCentisecond="400" endCentisecond="500" intensity="100" settings="Mix_Rt_Hides_Lt|0|0|full|20|lightorama_spirals:FFFF0000,1;FF00FF00,1:1,left_to_right,20,50|lightorama_none::" />
      </track>
    </SeqProp>
    <SeqProp id="prop-tree" name="Pixel Tree" EnablePixelChannels="0" OverlayMotionRows="0">
      <track id="tr-ss" name="SuperStar">
        <superstar startCentisecond="0" endCentisecond="200" intensity="100">
          <morph layer="1"><state1 time="10" x1="0" y1="0" x2="1" y2="0" red="100" green="0" blue="0" /><state2 time="50" x1="0" y1="3" x2="1" y2="3" red="100" green="0" blue="0" /><ramp timeExt="20" red1="50" green1="0" blue1="0" red2="0" green2="0" blue2="0" /></morph>
        </superstar>
      </track>
    </SeqProp>
  </SequenceProps>
  <ArchivedProps>
    <ArchiveProp id="arch-unused"><channel row="0" col="0" color="0"><effect startCentisecond="0" endCentisecond="500" intensity="100" settings="INTENSITY" /></channel></ArchiveProp>
  </ArchivedProps>
</sequence>`;

test("S6 and S4 .lss show files parse and serialize cleanly",()=>{
 const s6=parseLss(SAMPLE_LSS_S6,"Winter 2026.lss");
 assert.equal(s6.format,"s6");
 assert.deepEqual(s6.sections.shutdown.map(x=>x.name),["Shutdown.loredit"]);
 assert.deepEqual(s6.sections.musical.map(x=>x.name),["Song1.loredit","Song2.loredit"]);
 const reparsed=parseLss(serializeLss(s6),"Winter 2026.lss");
 assert.deepEqual(reparsed.sections.musical.map(x=>x.name),["Song1.loredit","Song2.loredit"]);

 const s4=parseLss(`<LassoShow><MusicalSection><Sequence fileName="A.lms" /></MusicalSection><ShutdownSection><Sequence fileName="End.las" /></ShutdownSection></LassoShow>`,"Legacy.lss");
 assert.equal(s4.format,"s4");
 assert.deepEqual(s4.sections.musical.map(x=>x.name),["A.lms"]);
 assert.deepEqual(s4.sections.shutdown.map(x=>x.name),["End.las"]);
});

test("LOR S6 .loredit parses preview, channels, motion effects, and ignores archived props",()=>{
 const seq=parseLoredit(SAMPLE_LOREDIT,"Sample.loredit");
 assert.equal(seq.preview.props.length,4);
 assert.equal(seq.preview.groups.length,1);
 assert.equal(seq.timingGrids.length,2);
 assert.equal(seq.audioName,"Sample.mp3");
 assert.equal(seq.seqProps.has("arch-unused"),false);
 assert.deepEqual(parseChannelGrid("Regular,05,1,150,0,;Regular,06,1,150,0,").map(r=>r.unit),["05","06"]);
 assert.deepEqual(argbToRgb(-16776961),[0,0,255]);
 assert.equal(rgbToArgb(0,0,255),-16776961);

 // Round-trip serialize -> parse preserves props, shapeBox, superstar morphs & effects.
 const rt=parseLoredit(serializeLoredit(seq),"Sample.loredit");
 assert.equal(rt.preview.props.length,4);
 assert.equal(rt.preview.props.find(p=>p.id==="prop-arch").shapeBox.ox,-0.2);
 assert.equal(rt.seqProps.get("prop-ac").channels[0].effects.count,3);
 assert.equal(rt.seqProps.get("prop-arch").tracks[0].effects.length,5);
 assert.equal(rt.seqProps.get("prop-tree").superstarMorphs.length,1);

 // Folded pixel tree grid mapping (8 strings × 50 pixels, 1 fold = 16 cols × 25 rows zig-zag).
 const foldedTree={stringType:"RGB",pixelCount:400,parm1:8,parm2:50,parm3:1};
 assert.deepEqual(propGridDimensions(foldedTree),{cols:16,rows:25,folds:1});
 assert.equal(gridToPixelIndex(foldedTree,0,24),0);   // string 0 leg 0 bottom
 assert.equal(gridToPixelIndex(foldedTree,0,0),24);   // string 0 leg 0 top
 assert.equal(gridToPixelIndex(foldedTree,1,0),25);   // string 0 leg 1 top (folded)
 assert.equal(gridToPixelIndex(foldedTree,1,24),49);  // string 0 leg 1 bottom
 assert.equal(gridToPixelIndex(foldedTree,2,24),50);  // string 1 leg 0 bottom
});

test("Frame evaluator computes ramps, ARGB floods, all 6 motion effects, and SuperStar morphs",()=>{
 const seq=parseLoredit(SAMPLE_LOREDIT,"Sample.loredit");
 // At t=50cs: AC ramp is 50%, Front Flood is pure blue (0,0,255), Arch 1 ColorWash is pure red (255,0,0), Pixel Tree SuperStar morph is lit red.
 const f50=evaluateSequenceFrame(seq,50);
 const acVal=f50.channels.get("aux a|01|3");
 assert.ok(acVal>=120&&acVal<=135,`Expected ~128, got ${acVal}`);
 assert.equal(f50.channels.get("aux a|40|1"),0);
 assert.equal(f50.channels.get("aux a|40|3"),255);
 assert.equal(f50.channels.get("regular|55|1"),255);
 assert.equal(f50.channels.get("regular|55|2"),0);
 const treeBuf=f50.propRgb.get("prop-tree");
 let treeSum=0;
 for(let i=0;i<treeBuf.length;i++)treeSum+=treeBuf[i];
 assert.ok(treeSum>0.5,"Expected SuperStar morph to illuminate pixel tree");

 // Verify BlendedBars+Curtain (150cs), SingleBlock (250cs), Scanner (350cs), Spirals (450cs) all produce non-zero RGB output.
 for(const t of [150,250,350,450]){
  const fr=evaluateSequenceFrame(seq,t);
  const arch=fr.propRgb.get("prop-arch");
  let sum=0;for(let i=0;i<arch.length;i++)sum+=arch[i];
  assert.ok(sum>0.1,`Expected Arch motion effect lit at ${t}cs`);
 }
});

test("Timeline edit tools split overlapping effects and support chase & motion edits",()=>{
 const seq=parseLoredit(SAMPLE_LOREDIT,"Sample.loredit");
 // Erase middle [25, 75) of [0, 100) ramp -> splits into [0,25) and [75,100).
 const erased=applyChannelTool(seq,"prop-ac",25,75,{kind:"off"});
 assert.equal(erased.seqProps.get("prop-ac").channels[0].effects.count,4);
 assert.equal(evaluateSequenceFrame(erased,50).channels.get("aux a|01|3"),0);

 // Apply motion effect on RGB arch.
 const withMotion=applyChannelTool(seq,"prop-arch",500,600,{mode:"motion",kind:"motion",settings:formatMotionSettings({leftGen:"lightorama_colorwash",colors:["#00ff00"]})});
 assert.equal(evaluateSequenceFrame(withMotion,550).channels.get("regular|55|2"),255);

 // Chase across two props.
 const chased=applyChaseTool(seq,["prop-ac","prop-flood"],600,700,{kind:"on",intensity:100,color:"#ffffff"});
 assert.ok(evaluateSequenceFrame(chased,610).channels.get("aux a|01|3")>200);
});

test("LOR Preview imports into a schema-valid Lampey Lights design, 3D scene, and Channel Matrix",()=>{
 const seq=parseLoredit(SAMPLE_LOREDIT,"Sample.loredit");
 // Standalone .lorprev parsing works identically.
 const pvOnly=parseLorPrev(SAMPLE_LOREDIT.slice(SAMPLE_LOREDIT.indexOf("<PreviewClass"),SAMPLE_LOREDIT.indexOf("</PreviewClass>")+15),"House.lorprev");
 assert.equal(pvOnly.preview.props.length,4);

 // Full 3D + Matrix replace populates networks, controllers, output labels, split multi-unit strands, and 3D coordinates with 0 errors.
 const res=importPreviewToDesign(seq.preview,showSchema.parse(sample()),{placeIn3D:true,replaceFixtures:true,replaceControllers:true,groundAt:()=>-1.2});
 const valid=showSchema.parse(res.design);
 assert.equal(review(valid).filter(n=>n.level==="error").length,0);
 assert.ok(valid.networks.some(n=>n.name==="Aux A"));
 assert.ok(valid.devices.some(d=>d.model==="cf50"&&d.unit==="40"));
 // Multi-unit Pixel Tree (Units 05-06) splits across 2 Pixie ports with labels and 3D points!
 const treeBox=valid.devices.find(d=>d.unit==="05");
 assert.equal(treeBox.model,"pixie2");
 assert.ok(treeBox.labels["1"]&&treeBox.labels["2"]);
 assert.ok(valid.fixtures.every(f=>f.points.length>0));

 // Manual binding overrides auto-match priority.
 const f0=valid.fixtures[0];
 const rebound=bindFixtureToProp(f0,"prop-flood");
 const map=resolveFixtureBindings({...valid,fixtures:[rebound]},seq);
 assert.equal(map.get(f0.id).prop.id,"prop-flood");
 assert.equal(map.get(f0.id).source,"linked");
});

test("LOR Regular, Enhanced LOR (ELOR), and FSEQ v2 protocol encoders match wire spec",()=>{
 assert.deepEqual([...LOR_HEARTBEAT],[0x00,0xFF,0x81,0x56,0x00]);
 assert.equal(lorIntensityByte(0),0xF0);
 assert.equal(lorIntensityByte(255),0x01);
 assert.equal(lorIntensityByte(128),128); // 50% -> 228 - 100 = 128

 // Standard LOR Regular delta encoding.
 const last=new Map();
 const ch=new Map([["aux a|01|1",255],["aux a|01|2",0]]);
 const p1=encodeLorRegularFrame("Aux A",[{unitId:1,maxCh:2}],ch,last);
 assert.deepEqual([...p1],[0x00,0x01,0x03,0x01,0x80,0x00, 0x00,0x01,0x03,0xF0,0x81,0x00]);
 // Identical second frame produces empty delta!
 const p2=encodeLorRegularFrame("Aux A",[{unitId:1,maxCh:2}],ch,last);
 assert.equal(p2.length,0);

 // ELOR RLE repeat + zero-clamping (0 -> 1 because 0x00 is delimiter).
 const rgb12=new Uint8Array([255,0,128, 255,0,128, 255,0,128, 255,0,128]);
 const elor=encodeElorUnitPacket(0x05,rgb12,null);
 // Expect: 00 05 8E [repeat op: (2<<5)|4 = 0x44] [FF 01 80] 00
 assert.deepEqual([...elor],[0x00,0x05,0x8E,0x44,0xFF,0x01,0x80,0x00]);

 // FSEQ v2 header & frame size check.
 const seq=parseLoredit(SAMPLE_LOREDIT,"Sample.loredit");
 const fseq=exportFseqV2({...seq,totalCentiseconds:20},evaluateSequenceFrame,{stepMs:50});
 assert.equal(String.fromCharCode(...fseq.bytes.subarray(0,4)),"PSEQ");
 assert.equal(fseq.bytes[7],2);
 assert.equal(fseq.frameCount,4);
 assert.equal(fseq.bytes.length,32+fseq.channelCount*4);
});

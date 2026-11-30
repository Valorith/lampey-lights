import test from "node:test";
import assert from "node:assert/strict";
import {fmMessage,fmSignLayout} from "../lib/fm-sign.js";
import {sample,showSchema} from "../lib/show.js";

test("a rectangle displays a configured FM station in its own plane",()=>{
 const rect={shape:"run",points:[[-2,1,3],[2,1,3],[2,2,3],[-2,2,3],[-2,1,3]],fmFrequency:99.5};
 const sign=fmSignLayout(rect);
 assert.equal(fmMessage(99.5),"Tune into 99.5 FM");
 assert.ok(sign.leds.length>100);
 assert.ok(sign.leds.every(([x,y,z])=>x>-2&&x<2&&y>1&&y<2&&z>3&&z<3.03));
 assert.deepEqual(sign.leds,fmSignLayout({...rect,points:rect.points.toReversed()}).leds);
 assert.notDeepEqual(sign.leds,fmSignLayout({...rect,fmFrequency:101.7}).leds);
 assert.equal(fmSignLayout({...rect,fmFrequency:undefined}),null);
 assert.equal(fmSignLayout({...rect,points:rect.points.slice(0,2)}),null);
});

test("FM frequency survives save and reopen without affecting the fixture patch",()=>{
 const design=sample(),fixture=design.fixtures[0];
 Object.assign(fixture,{fmFrequency:101.7,points:[[0,0,1],[2,0,1],[2,1,1],[0,1,1],[0,0,1]]});
 const saved=showSchema.parse(JSON.parse(JSON.stringify(design))).fixtures[0];
 assert.equal(saved.fmFrequency,101.7);
 assert.equal(saved.device,fixture.device);
 assert.equal(saved.port,fixture.port);
 for(const invalid of [0,86.5,108.1,99.55]){
  fixture.fmFrequency=invalid;
  assert.equal(showSchema.safeParse(design).success,false);
 }
});

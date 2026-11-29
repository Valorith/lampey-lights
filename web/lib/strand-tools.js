// Tool definitions for drawing strands from named guides, shared by WebMCP and the MCP server.
import {mountGuides,strandPresets} from "./strand-builder.js";

const point={type:"array",items:{type:"number",minimum:-200,maximum:200},minItems:3,maxItems:3};
export const addStrandSchema={type:"object",properties:{
 mount:{type:"string",maxLength:120,description:"Guide id from list_mount_guides. Windows are outlined all the way round."},
 from:{type:"number",minimum:0,maximum:1,default:0,description:"Start, as a fraction of the guide's length."},
 to:{type:"number",minimum:0,maximum:1,default:1,description:"End, as a fraction of the guide's length."},
 points:{type:"array",items:point,minItems:2,maxItems:160,description:"Instead of a guide: [x, y, z] metres in the property model, y up."},
 name:{type:"string",minLength:1,maxLength:160},zone:{type:"string",minLength:1,maxLength:160},
 preset:{type:"string",enum:Object.keys(strandPresets),default:"Pixel strand"},
 color:{type:"string",pattern:"^#[0-9a-fA-F]{6}$"},
 count:{type:"integer",minimum:1,maximum:2048,description:"Bulbs; otherwise from spacingInches or the preset."},
 spacingInches:{type:"number",minimum:.5,maximum:48},
 icicles:{type:"boolean",default:false,description:"Hang the strand level as icicles."}},additionalProperties:false};

export const guidesTool={name:"list_mount_guides",
 description:"Named places on the house model where lights can hang: rooflines, fascia, rails, fences, garage doors and every measured window, with lengths and end points. Use the ids with add_strand.",
 inputSchema:{type:"object",properties:{kind:{type:"string",enum:["window","line"]}},additionalProperties:false},
 annotations:{readOnlyHint:true},
 run(_api,{kind}){return {guides:mountGuides().filter(g=>!kind||g.kind===kind)}}};

import {z} from "zod";

// The shared Light-O-Rama show: a manifest naming content-addressed files stored in D1 parts.
// Shared by the /api/shows route and the browser client.

// Raw bytes per stored part; base64 keeps each D1 row well under its 2 MB limit.
export const partBytes=960*1024;
export const maxParts=256;
export const hashPattern=/^[a-f0-9]{64}$/;
export const projectPattern=/^[a-zA-Z0-9-]{1,80}$/;

const file={hash:z.string().regex(hashPattern),parts:z.number().int().min(1).max(maxParts),size:z.number().int().min(0).max(maxParts*partBytes)};
export const manifestSchema=z.object({
 name:z.string().max(200),
 show:z.unknown().optional(),
 sequences:z.array(z.object({...file,fileName:z.string().min(1).max(300),enc:z.enum(["json","json.gz"])})).max(500),
 audio:z.array(z.object({...file,key:z.string().min(1).max(300),name:z.string().min(1).max(300),mime:z.string().max(80)})).max(500)
});

export const manifestFiles=manifest=>manifest?[...manifest.sequences,...manifest.audio]:[];
export const partCount=size=>Math.max(1,Math.ceil(size/partBytes));

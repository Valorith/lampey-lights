// WebMCP: expose the planner's tools to AI agents running in the browser.
// The browser neither validates input nor applies schema defaults, and a thrown error never
// reaches the agent, so each call is validated here and failures come back as {error}.

// The model-context object, where supported. Older Chromium builds used navigator.modelContext.
export function modelContext(){
 if(typeof document!=="undefined"&&document.modelContext)return document.modelContext;
 if(typeof navigator!=="undefined"&&navigator.modelContext)return navigator.modelContext;
 return null;
}

const kind=v=>Array.isArray(v)?"array":v===null?"null":typeof v;

/** Check `value` against the small JSON Schema subset the tools use. Returns {value} or {error}. */
export function validate(schema,value,path="input"){
 if(value===undefined&&schema.default!==undefined)value=structuredClone(schema.default);
 const t=schema.type;
 if(t==="object"){
  if(value===undefined)value={};
  if(kind(value)!=="object")return {error:path+" must be an object"};
  const out={};
  for(const key of schema.required||[])if(value[key]===undefined)return {error:`${path}.${key} is required`};
  for(const key of Object.keys(value))if(!schema.properties?.[key]&&schema.additionalProperties===false)return {error:`${path}.${key} is not a known field`};
  for(const [key,sub] of Object.entries(schema.properties||{})){
   if(value[key]===undefined&&sub.default===undefined)continue;
   const r=validate(sub,value[key],path+"."+key);if(r.error)return r;out[key]=r.value;
  }
  return {value:out};
 }
 if(value===undefined)return {value};
 if(t==="array"){
  if(!Array.isArray(value))return {error:path+" must be an array"};
  if(schema.minItems!==undefined&&value.length<schema.minItems)return {error:`${path} needs at least ${schema.minItems} item(s)`};
  if(schema.maxItems!==undefined&&value.length>schema.maxItems)return {error:`${path} allows at most ${schema.maxItems} items`};
  const out=[];for(const [i,v] of value.entries()){const r=validate(schema.items||{},v,`${path}[${i}]`);if(r.error)return r;out.push(r.value)}
  return {value:out};
 }
 if(t==="string"){
  if(typeof value!=="string")return {error:path+" must be a string"};
  if(schema.enum&&!schema.enum.includes(value))return {error:`${path} must be one of: ${schema.enum.join(", ")}`};
  if(schema.maxLength!==undefined&&value.length>schema.maxLength)return {error:`${path} is too long`};
  if(schema.minLength!==undefined&&value.length<schema.minLength)return {error:`${path} is too short`};
  if(schema.pattern&&!new RegExp(schema.pattern).test(value))return {error:`${path} has the wrong format`};
  return {value};
 }
 if(t==="number"||t==="integer"){
  if(typeof value!=="number"||!Number.isFinite(value)||(t==="integer"&&!Number.isInteger(value)))return {error:`${path} must be ${t==="integer"?"a whole number":"a number"}`};
  if(schema.minimum!==undefined&&value<schema.minimum)return {error:`${path} must be at least ${schema.minimum}`};
  if(schema.maximum!==undefined&&value>schema.maximum)return {error:`${path} must be at most ${schema.maximum}`};
  return {value};
 }
 if(t==="boolean"){
  if(typeof value!=="boolean")return {error:path+" must be true or false"};
  return {value};
 }
 return {value};
}

/** Run one tool definition: validate, call, and turn exceptions into {error}. */
export async function runTool(tool,api,input,signal){
 if(tool.write&&api?.canEdit===false)return {error:"This needs edit access. Ask the person to sign in with an editor role."};
 const checked=validate(tool.inputSchema,input??{});
 if(checked.error)return {error:checked.error};
 try{
  const result=await tool.run(api,checked.value,signal);
  return result===undefined?{ok:true}:result;
 }catch(err){
  if(signal?.aborted)throw err;
  return {error:err?.message||"The tool failed"};
 }
}

/**
 * Register tools with the browser. `getApi` returns the planner's current state and actions.
 * Returns a cleanup function; does nothing where WebMCP is unavailable.
 */
export function registerTools(tools,getApi){
 const context=modelContext();
 if(!context?.registerTool)return ()=>{};
 const controller=new AbortController();
 for(const tool of tools){
  const {name,description,inputSchema,annotations}=tool;
  try{
   const pending=context.registerTool({name,description,inputSchema,annotations,
    execute:(input,options)=>runTool(tool,getApi(),input,options?.signal)},{signal:controller.signal});
   pending?.catch?.(()=>{});
  }catch{}
 }
 return ()=>controller.abort();
}

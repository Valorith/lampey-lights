"use client";
import {useEffect,useRef,useState} from "react";
import {I} from "./ui-kit";
import {Modal} from "./forms";
import {authCall,loadGoogle} from "../hooks/use-auth";
import {roleInfo,roleNames,roles} from "../lib/permissions.js";

const date=t=>t?new Date(t).toLocaleDateString():"—";

export function AccountButton({auth,open}){
 if(!auth.authEnabled)return null;
 if(!auth.user)return <button className="accountBtn" onClick={()=>open("signin")}><I n="lock" size={15}/><span>Sign in</span></button>;
 const initial=(auth.user.name||auth.user.email)[0].toUpperCase();
 return <button className="accountBtn signedIn" aria-label={"Account: "+auth.user.email+", "+roleNames[auth.role]} onClick={()=>open("account")}><b>{initial}</b><span>{roleNames[auth.role]}</span></button>;
}

function GoogleButton({auth,toast,done}){
 const host=useRef(null);
 useEffect(()=>{
  let live=true;
  loadGoogle().then(google=>{
   if(!live||!host.current)return;
   google.accounts.id.initialize({client_id:auth.googleClientId,ux_mode:"popup",
    callback:({credential})=>auth.signIn(credential).then(done,err=>toast(err.message,{kind:"error"}))});
   google.accounts.id.renderButton(host.current,{theme:"filled_black",size:"large",shape:"pill",text:"signin_with"});
  }).catch(err=>toast(err.message,{kind:"error"}));
  return()=>{live=false};
 },[auth,toast,done]);
 return <div className="googleBtn" ref={host}/>;
}

function Tokens({auth,toast}){
 const [list,setList]=useState(null),[name,setName]=useState("AI assistant"),[role,setRole]=useState(auth.tokenRoles.at(-1)||"viewer"),[days,setDays]=useState("90"),[fresh,setFresh]=useState(null);
 const load=()=>authCall("/api/tokens").then(d=>setList(d.tokens)).catch(e=>toast(e.message,{kind:"error"}));
 useEffect(()=>{load()},[]);// eslint-disable-line react-hooks/exhaustive-deps
 const url=location.origin+"/api/mcp";
 async function create(e){
  e.preventDefault();
  try{const t=await authCall("/api/tokens",{method:"POST",body:{name,role,days:days?Number(days):null}});setFresh(t);load()}catch(err){toast(err.message,{kind:"error"})}
 }
 const revoke=id=>authCall("/api/tokens?id="+id,{method:"DELETE"}).then(load,e=>toast(e.message,{kind:"error"}));
 const copy=text=>navigator.clipboard?.writeText(text).then(()=>toast("Copied"));
 const cli=fresh&&`claude mcp add --transport http lampey-lights ${url} --header "Authorization: Bearer ${fresh.token}"`;
 return <div className="tokens">
  {fresh?<div className="tokenFresh">
   <p><b>{fresh.name}</b> · copy this token now. It is shown only once.</p>
   <div className="tokenRow"><code>{fresh.token}</code><button onClick={()=>copy(fresh.token)}><I n="copy" size={14}/>Copy</button></div>
   <p>MCP endpoint <code>{url}</code></p>
   <div className="tokenRow"><code>{cli}</code><button onClick={()=>copy(cli)}><I n="copy" size={14}/>Copy</button></div>
   <button onClick={()=>setFresh(null)}>Done</button>
  </div>:
  <form className="tokenForm" onSubmit={create}>
   <label>Name<input value={name} maxLength={80} required onChange={e=>setName(e.target.value)}/></label>
   <label>Access<select value={role} onChange={e=>setRole(e.target.value)}>{auth.tokenRoles.map(r=><option key={r} value={r}>{roleNames[r]}</option>)}</select></label>
   <label>Expires<select value={days} onChange={e=>setDays(e.target.value)}><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option><option value="">Never</option></select></label>
   <button className="primary" type="submit"><I n="plus" size={14}/>Create token</button>
  </form>}
  <table className="tokenList"><thead><tr><th>Token</th><th>Access</th><th>Last used</th><th>Expires</th><th/></tr></thead><tbody>
   {(list||[]).filter(t=>!t.revoked).map(t=><tr key={t.id}><td>{t.name}</td><td>{roleNames[t.role]}</td><td>{date(t.last_used)}</td><td>{t.expires?date(t.expires):"Never"}</td>
    <td><button className="plain" aria-label={"Revoke "+t.name} data-tip="Revoke" onClick={()=>revoke(t.id)}><I n="trash" size={14}/></button></td></tr>)}
  </tbody></table>
  {list&&!list.some(t=>!t.revoked)&&<p className="muted">No tokens yet.</p>}
 </div>;
}

function Members({auth,toast}){
 const [list,setList]=useState(null),[email,setEmail]=useState(""),[role,setRole]=useState("editor");
 const load=()=>authCall("/api/members").then(d=>setList(d.members)).catch(e=>toast(e.message,{kind:"error"}));
 useEffect(()=>{load()},[]);// eslint-disable-line react-hooks/exhaustive-deps
 const writable=auth.can("members:write"),grantable=roles.filter(r=>auth.role==="owner"||!["admin","owner"].includes(r));
 const put=(e,r)=>authCall("/api/members",{method:"PUT",body:{email:e,role:r}}).then(load,err=>toast(err.message,{kind:"error"}));
 const remove=e=>authCall("/api/members?email="+encodeURIComponent(e),{method:"DELETE"}).then(load,err=>toast(err.message,{kind:"error"}));
 return <div className="members">
  {writable&&<form className="tokenForm" onSubmit={e=>{e.preventDefault();put(email,role).then(()=>setEmail(""))}}>
   <label>Google email<input type="email" value={email} required onChange={e=>setEmail(e.target.value)}/></label>
   <label>Role<select value={role} onChange={e=>setRole(e.target.value)}>{grantable.map(r=><option key={r} value={r}>{roleNames[r]}</option>)}</select></label>
   <button className="primary" type="submit"><I n="plus" size={14}/>Add</button>
  </form>}
  <table className="tokenList"><thead><tr><th>Member</th><th>Role</th><th>Last seen</th><th/></tr></thead><tbody>
   {(list||[]).map(m=>{const fixed=!writable||m.email===auth.user.email||(auth.role!=="owner"&&["admin","owner"].includes(m.role));
    return <tr key={m.email}><td>{m.name||m.email}<small>{m.name?m.email:""}</small></td>
     <td>{fixed?roleNames[m.role]:<select aria-label={"Role for "+m.email} value={m.role} onChange={e=>put(m.email,e.target.value)}>{grantable.map(r=><option key={r} value={r}>{roleNames[r]}</option>)}</select>}</td>
     <td>{date(m.last_seen)}</td>
     <td>{!fixed&&<button className="plain" aria-label={"Remove "+m.email} data-tip="Remove" onClick={()=>remove(m.email)}><I n="trash" size={14}/></button>}</td></tr>})}
  </tbody></table>
 </div>;
}

export function AccountDialog({auth,view,setView,close,toast}){
 if(view==="signin"||!auth.user)return <Modal title="Sign in" close={close} className="account">
  <p>Sign in with Google to edit. Signed-out visitors can view the design and play the show.</p>
  <GoogleButton auth={auth} toast={toast} done={close}/>
 </Modal>;
 const tabs=[["account","Account"],["tokens","Access tokens"],...(auth.can("members:read")?[["members","Members"]]:[])];
 return <Modal title="Account" close={close} className="account wide">
  <nav className="accountTabs" role="tablist">{tabs.map(([k,label])=><button key={k} role="tab" aria-selected={view===k} className={view===k?"on":""} onClick={()=>setView(k)}>{label}</button>)}</nav>
  {view==="account"&&<div className="accountMain">
   <p><b>{auth.user.name||auth.user.email}</b><br/><small>{auth.user.email}</small></p>
   <p>{roleNames[auth.role]} · {roleInfo[auth.role]}{!auth.user.member&&<><br/><small>Ask an admin to add your email for more access.</small></>}</p>
   <button onClick={()=>auth.signOut().then(close)}><I n="external" size={14}/>Sign out</button>
  </div>}
  {view==="tokens"&&(auth.user.member?<Tokens auth={auth} toast={toast}/>:<p>Access tokens are for members. Ask an admin to add you.</p>)}
  {view==="members"&&<Members auth={auth} toast={toast}/>}
 </Modal>;
}

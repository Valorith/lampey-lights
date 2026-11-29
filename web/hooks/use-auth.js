"use client";
import {useCallback,useEffect,useState} from "react";

// The signed-in person and what their role allows. Before sign-in is configured, everyone edits.
const open={authEnabled:false,googleClientId:"",user:null,role:"editor",permissions:["design:read","show:read","design:write","show:write"],tokenRoles:[]};

export async function authCall(path,{method="GET",body}={}){
 const res=await fetch(path,{method,cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||res.statusText);
 return data;
}

export function useAuth(){
 const [state,setState]=useState({...open,loading:true});
 const refresh=useCallback(()=>authCall("/api/auth").then(d=>setState({...open,...d,loading:false})).catch(()=>setState(s=>({...s,loading:false}))),[]);
 useEffect(()=>{refresh()},[refresh]);
 const signIn=useCallback(async credential=>{await authCall("/api/auth",{method:"POST",body:{credential}});await refresh()},[refresh]);
 const signOut=useCallback(async()=>{await authCall("/api/auth",{method:"DELETE"});window.google?.accounts?.id?.disableAutoSelect?.();await refresh()},[refresh]);
 const can=useCallback(p=>state.permissions.includes(p),[state.permissions]);
 return {...state,can,refresh,signIn,signOut};
}

// Google Identity Services, loaded on demand.
let gis=null;
export function loadGoogle(){
 gis??=new Promise((resolve,reject)=>{
  if(window.google?.accounts?.id){resolve(window.google);return}
  const s=document.createElement("script");s.src="https://accounts.google.com/gsi/client";s.async=true;
  s.onload=()=>resolve(window.google);s.onerror=()=>{gis=null;reject(new Error("Could not load Google sign-in"))};
  document.head.append(s);
 });
 return gis;
}

"use client";
import {useCallback,useEffect,useState} from "react";
import {authEnabled,googleClientId} from "../lib/auth-config.js";
import {allowed} from "../lib/permissions.js";

const viewer={authEnabled:authEnabled(),googleClientId,user:null,role:"viewer",permissions:allowed("viewer"),tokenRoles:[]};

export async function authCall(path,{method="GET",body}={}){
 const res=await fetch(path,{method,cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||res.statusText);
 return data;
}

export function useAuth(){
 const [state,setState]=useState({...viewer,loading:true});
 const refresh=useCallback(()=>authCall("/api/auth").then(d=>setState({...viewer,...d,loading:false})).catch(()=>setState({...viewer,loading:false})),[]);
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

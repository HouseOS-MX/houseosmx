"use client";

import {useEffect,useState} from "react";

export default function AtlasD2ProviderPreflightPage(){
  const [result,setResult]=useState("Running protected D2 provider preflight…");
  useEffect(()=>{
    const token=window.location.hash.slice(1);window.history.replaceState(null,"",window.location.pathname);
    if(!token){setResult(JSON.stringify({ok:false,error:"Preflight authorization is required."}));return}
    fetch("/api/system/atlas-d2-provider-preflight",{method:"POST",headers:{"x-houseos-d2-preflight-token":token,"content-type":"application/json"},body:"{}",cache:"no-store"})
      .then(async response=>({status:response.status,body:await response.json()}))
      .then(value=>setResult(JSON.stringify(value,null,2)))
      .catch(error=>setResult(JSON.stringify({ok:false,error:error instanceof Error?error.message:"Preflight request failed."},null,2)));
  },[]);
  return <main style={{padding:24,fontFamily:"monospace",whiteSpace:"pre-wrap"}}>{result}</main>;
}

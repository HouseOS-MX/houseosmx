"use client";
import { useEffect, useState } from "react";

export function AccessGate({children}:{children:React.ReactNode}){
  const [ready,setReady]=useState(false); const [unlocked,setUnlocked]=useState(false); const [pin,setPin]=useState("");
  useEffect(()=>{setUnlocked(window.sessionStorage.getItem("houseos-3.11-unlocked")==="1");setReady(true)},[]);
  const enter=()=>{if(pin.length!==4)return;window.sessionStorage.setItem("houseos-3.11-unlocked","1");setUnlocked(true)};
  if(!ready)return null;
  if(unlocked)return <>{children}</>;
  return <div className="access-gate"><section className="access-panel"><div className="brandline"><span className="mark"/>HOUSE OS <span className="build">L3.11</span></div><div className="eyebrow">Apapacho · operating access</div><h1>Enter the house.</h1><p>Use any 4-digit PIN in this prototype. Production authentication will replace this gate later.</p><div className="pin-dots">{[0,1,2,3].map(i=><span key={i} className={i<pin.length?"on":""}/>)}</div><div className="pin-grid">{[1,2,3,4,5,6,7,8,9].map(n=><button key={n} onClick={()=>pin.length<4&&setPin(pin+String(n))}>{n}</button>)}<button onClick={()=>setPin("")}>CLR</button><button onClick={()=>pin.length<4&&setPin(pin+"0")}>0</button><button onClick={enter}>ENTER</button></div></section></div>;
}

"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect,useState} from "react";
import {hasPermission,hasPropertyAccess,permissionForPath,type AccessProfile} from "@/config/access/permissions";
const PROPERTY_ID="8335835769864192";
export function RouteAccessBoundary({children}:{children:React.ReactNode}){const pathname=usePathname();const [profile,setProfile]=useState<AccessProfile|null|undefined>(undefined);useEffect(()=>{let active=true;fetch("/api/auth/access",{cache:"no-store"}).then(r=>r.json()).then(j=>{if(active)setProfile(j.ok?j.profile:null)}).catch(()=>{if(active)setProfile(null)});return()=>{active=false}},[]);if(profile===undefined)return null;const permission=permissionForPath(pathname);const allowed=!permission||Boolean(profile&&hasPermission(profile,permission)&&hasPropertyAccess(profile,PROPERTY_ID));if(allowed)return <>{children}</>;return <div className="page"><section className="card"><div className="cardhead"><h3>Access restricted</h3><span>SERVER PROFILE</span></div><p className="policy">Your authenticated House OS profile does not have {permission?.replaceAll("_"," ")} access for this property. Typing a hidden route directly does not bypass the permission model.</p><div className="actions"><Link className="btn primary" href="/">Return to your house view</Link></div></section></div>}

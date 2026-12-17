"use client";
import {useEffect} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useAccessSession} from "@/components/AccessGate";
import {canAccessProductionPath} from "@/config/access/production-route-permissions";
import {handoverHref} from "@/domain/handover-context";

// Old bookmarks must never take a restricted staff account into management views.
export default function PreviousStaffPage(){
 const {profile,verification}=useAccessSession();
 const router=useRouter();
 const target=canAccessProductionPath(profile,"/operations/overview")?"/operations/overview":handoverHref("personal");
 const allowed=verification==="AUTHENTICATED"&&canAccessProductionPath(profile,"/operations/staff-overview");
 useEffect(()=>{if(allowed)router.replace(target);},[allowed,router,target]);
 return allowed?<p className="page"><Link href={target}>Continue to {target==="/operations/overview"?"House overview":"your handover"} →</Link></p>:null;
}

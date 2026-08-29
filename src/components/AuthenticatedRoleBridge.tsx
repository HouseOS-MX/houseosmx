"use client";

import {useEffect} from "react";
import {usePathname,useRouter} from "next/navigation";
import {useAccessSession} from "@/components/AccessGate";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {UiRole} from "@/domain/types";

const roleHome:Record<UiRole,string>={
  Owner:"/owner",
  "General Manager":"/operations/overview",
  Reception:"/app",
  Cleaning:"/app",
  Bar:"/app",
  "Bar Manager":"/app",
  "Night Staff":"/app",
  Maintenance:"/app",
  Volunteer:"/app",
};

export function AuthenticatedRoleBridge(){
  const {user}=useAccessSession();
  const {state,setRole}=useHouseRuntime();
  const router=useRouter();
  const pathname=usePathname();

  useEffect(()=>{
    const sessionRole=user.role as UiRole;
    const home=roleHome[sessionRole];

    // Authenticated identity remains authoritative, but role synchronization
    // must not force every valid deep link back to the role home page.
    if(state.role!==sessionRole)setRole(sessionRole);

    // Only the root route needs a role-specific landing page. Direct links such
    // as Cloudbeds financial pulse, housekeeping, reports, tools, etc. remain
    // navigable for authenticated users instead of being replaced on mount.
    if(pathname==="/")router.replace(home);
  },[pathname,router,setRole,state.role,user.role]);

  return null;
}

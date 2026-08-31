"use client";

import {useEffect} from "react";
import {usePathname,useRouter} from "next/navigation";
import {useAccessSession} from "@/components/AccessGate";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {UiRole} from "@/domain/types";

const roleHome:Record<UiRole,string>={
  Owner:"/owner",
  "General Manager":"/operations/overview",
  "Operations Manager":"/operations/overview",
  "Front Desk Lead":"/app",
  Reception:"/app",
  "Cleaning Lead":"/operations/housekeeping",
  Cleaning:"/operations/housekeeping",
  Bar:"/operations/bar",
  "Bar Manager":"/operations/bar",
  "Night Staff":"/app",
  Maintenance:"/tools/maintenance",
  Volunteer:"/tools/training",
};

export function AuthenticatedRoleBridge(){
  const {user}=useAccessSession();
  const {state,setRole}=useHouseRuntime();
  const router=useRouter();
  const pathname=usePathname();

  useEffect(()=>{
    const sessionRole=user.role as UiRole;
    const home=roleHome[sessionRole];
    if(state.role!==sessionRole)setRole(sessionRole);
    if(pathname==="/")router.replace(home);
  },[pathname,router,setRole,state.role,user.role]);

  return null;
}

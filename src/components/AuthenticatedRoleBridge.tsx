"use client";

import {useEffect,useRef} from "react";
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
  const routedUser=useRef<string|null>(null);

  useEffect(()=>{
    const sessionRole=user.role as UiRole;
    const home=roleHome[sessionRole];

    // The authenticated identity is authoritative. The old prototype role
    // selector must never allow a staff member to become another role.
    if(state.role!==sessionRole){
      setRole(sessionRole);
      if(pathname!==home)router.replace(home);
      return;
    }

    // On the first authenticated render for this session, land the person in
    // the workspace designed for their actual role rather than preserving the
    // route used by the previous browser session.
    if(routedUser.current!==user.id){
      routedUser.current=user.id;
      if(pathname!==home)router.replace(home);
    }
  },[pathname,router,setRole,state.role,user.id,user.role]);

  return null;
}

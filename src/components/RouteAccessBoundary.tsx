"use client";
import {redirect} from "next/navigation";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {canReadMoneyData} from '@/domain/money-data-access';
import {permissionForProductionPath,canAccessProductionPath} from "@/config/access/production-route-permissions";
const PROPERTY_ID="8335835769864192";
export function RouteAccessBoundary({children}:{children:React.ReactNode}){
  const pathname=usePathname();
  const {profile}=useAccessSession();
  if(profile?.frontDeskOnly&&pathname==="/operations"&&canAccessProductionPath(profile,"/app"))redirect("/app");
  if(profile?.frontDeskOnly&&profile.deskPersonalHandover&&canAccessProductionPath(profile,"/app")){
    if(pathname==="/operations/staff-overview/handover")redirect("/app?handover=personal");
    const task=pathname.match(/^\/operations\/staff-overview\/handoff\/([^/]+)$/);
    if(task)redirect("/app?handoff="+task[1]);
  }
  const permission=permissionForProductionPath(pathname);
  // A specific Event Command resolves occurrence assignment at its server API.
  // This permits an assigned lead's deep link without granting the Events module.
  const eventCommand=/^\/operations\/events\/[^/]+$/.test(pathname);
  const allowed=canAccessProductionPath(profile,pathname,PROPERTY_ID)||Boolean(eventCommand&&profile&&!profile.frontDeskOnly&&hasPropertyAccess(profile,PROPERTY_ID));
  if(allowed)return <>{children}</>;
  return <div className="page"><section className="card"><div className="cardhead"><h3>Access restricted</h3><span>SERVER PROFILE</span></div><p className="policy">Your authenticated House OS profile does not have {permission?.replaceAll("_"," ")} access for this property. Typing a hidden route directly does not bypass the permission model.</p><div className="actions"><Link className="btn primary" href="/">Return to your house view</Link></div></section></div>;
}

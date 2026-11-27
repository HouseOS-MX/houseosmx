'use client';
import {useEffect,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useAccessSession} from './AccessGate';
import {RouteAccessBoundary} from './RouteAccessBoundary';
import {MobileNavigation} from './MobileNavigation';
import {houseNavigation} from '@/config/house-navigation';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {isStaffOverviewPath,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {apapacho} from '@/config/properties/apapacho';

import {SIDEBAR_ID,SidebarToggle,sidebarFrameClassName,useSidebarCollapse} from './SidebarCollapse';
import {loadStandardHouseRuntime} from './standard-house-runtime-loader';

function StandardWorkspace({children}:{children:ReactNode}){
 const [Workspace,setWorkspace]=useState<Awaited<ReturnType<typeof loadStandardHouseRuntime>>['default']|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{if(Workspace)return;let active=true;void loadStandardHouseRuntime().then(module=>{if(active)setWorkspace(()=>module.default)},()=>{if(active)setFailed(true)});return()=>{active=false}},[Workspace]);
 return Workspace?<Workspace>{children}</Workspace>:failed
  ?<p role="alert">The operational workspace could not load. Check your connection and reopen this page.</p>
  :<p role="status" aria-live="polite" aria-busy="true">Loading the authorized operational workspace…</p>;
}

/** Download code concurrently with access verification on standard routes. This
 * never mounts a provider or reads records, and is inert on Staff Overview. */
export function StandardWorkspaceWarmup(){
 const pathname=usePathname();
 useEffect(()=>{if(pathname&&!isStaffOverviewPath(pathname))void loadStandardHouseRuntime().catch(()=>{/* The visible route owns load failure. */})},[pathname]);
 return null;
}
/** Staff never mounts the mutable House/Tools providers or financial/background bridges. */
export function StaffOverviewRoute({children,standard}:{children:ReactNode;standard?:ReactNode}){
 const pathname=usePathname();
 return isStaffOverviewPath(pathname)?<StaffOverviewShell><RouteAccessBoundary>{children}</RouteAccessBoundary></StaffOverviewShell>:standard??<StandardWorkspace>{children}</StandardWorkspace>;
}
function StaffOverviewShell({children}:{children:ReactNode}){
 const {user,profile,logout}=useAccessSession(),pathname=usePathname();
 const {collapsed,toggle}=useSidebarCollapse();
 return <div className={`app-shell ${sidebarFrameClassName}`} data-sidebar-collapsed={collapsed}><aside className="sidebar" id={SIDEBAR_ID}><div className="sidehead"><div className="brandline"><span className="mark"/>HOUSE OS</div><span className="build">L3.11 · SHARED OPERATIONS</span></div>{houseNavigation.map(section=>{
  const rows=section.items.filter(([href])=>section.label!=='Owner'&&canAccessProductionPath(profile,href,STAFF_OVERVIEW_PROPERTY));
  return rows.length?<div key={section.label}><div className="navlabel">{section.label}</div><nav>{rows.map(([href,label,n])=><Link key={href} href={href} prefetch={false} className={pathname===href?'active':''}><span>{label}</span><small>{n}</small></Link>)}</nav></div>:null;
 })}<div className="sidebottom"><div className="avatar">{user.displayName.split(' ').map(x=>x[0]).join('').slice(0,2)}</div><div><b>{profile?.label||user.displayName}</b><span>{user.role}</span></div></div></aside><main className="main"><header className="topbar"><div className="property"><SidebarToggle collapsed={collapsed} onToggle={toggle}/><i/><div><b>{apapacho.name}</b><span>Centro Histórico · CDMX · {apapacho.bedCount} beds · {apapacho.privateRoomCount} private rooms</span></div></div><div className="topactions"><span className="btn">{user.role}</span><button className="btn" onClick={()=>void logout()}>Logout</button></div></header>{children}</main><MobileNavigation readOnlyOverview/></div>;
}

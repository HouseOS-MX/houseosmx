"use client";
import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {useAccessSession} from '@/components/AccessGate';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';

const items=[
  ["/tools","Tools"],["/tools/people","Staff setup"],["/tools/schedule","Schedule"],["/tools/calendar","House Calendar"],["/tools/events","Event Builder"],["/tools/marketing","Marketing"],["/tools/checklists","Checklist Builder"],["/tools/standards","Standard Builder"],["/tools/reports","Reports"],
  ["/tools/training","Training"],["/tools/messages","Messages"],["/tools/property","Property Brain"],["/tools/maintenance","Maintenance"],
];
export function ToolsNav(){const pathname=usePathname(),router=useRouter(),{profile}=useAccessSession();return <div className="tools-topline"><div className="tool-tabs">{items.filter(([href])=>canAccessProductionPath(profile,href)).map(([href,label])=>{const active=href==="/tools"?pathname===href:pathname.startsWith(href);return <Link className={active?"active":""} key={href} href={href} prefetch={false} onMouseEnter={()=>router.prefetch(href)} onFocus={()=>router.prefetch(href)}>{label}</Link>})}</div></div>}

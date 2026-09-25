"use client";
import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";

const items=[
  ["/tools","Tools"],["/tools/people","People"],["/tools/schedule","Schedule"],["/tools/calendar","House Calendar"],["/tools/events","Event Builder"],["/tools/marketing","Marketing"],["/tools/checklists","Checklist Builder"],["/tools/standards","Standard Builder"],["/tools/reports","Reports"],
  ["/tools/training","Training"],["/tools/messages","Messages"],["/tools/property","Property Brain"],["/tools/maintenance","Maintenance"],
];
export function ToolsNav(){const pathname=usePathname(),router=useRouter();return <div className="tools-topline"><div className="tool-tabs">{items.map(([href,label])=>{const active=href==="/tools"?pathname===href:pathname.startsWith(href);return <Link className={active?"active":""} key={href} href={href} prefetch={false} onMouseEnter={()=>router.prefetch(href)} onFocus={()=>router.prefetch(href)}>{label}</Link>})}</div><span className="tool-status published">Apapacho intake connected</span></div>}

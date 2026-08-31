"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";

const items=[
  ["/tools","Tools"],["/tools/schedule","Schedule"],["/tools/calendar","House Calendar"],["/tools/events","Event Builder"],["/tools/marketing","Marketing"],["/tools/checklists","Checklist Builder"],["/tools/standards","Standard Builder"],["/tools/reports","Reports"],
  ["/tools/training","Training"],["/tools/messages","Messages"],["/tools/property","Property Brain"],["/tools/maintenance","Maintenance"],["/tools/access","Team Access"],
];
export function ToolsNav(){const pathname=usePathname();return <div className="tools-topline"><div className="tool-tabs">{items.map(([href,label])=>{const active=href==="/tools"?pathname===href:pathname.startsWith(href);return <Link className={active?"active":""} key={href} href={href}>{label}</Link>})}</div><span className="tool-status published">Apapacho intake connected</span></div>}

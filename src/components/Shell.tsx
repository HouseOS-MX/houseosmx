"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { apapacho } from "@/config/properties/apapacho";

const links = [
  ["/operations", "Command Center"],
  ["/operations/rooms", "Living House"],
  ["/app", "Shift Execution"],
  ["/operations/events", "Event Command"],
  ["/operations/bar", "Bar Dashboard"],
  ["/operations/money", "Money Control"],
  ["/owner", "Owner"],
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brandline"><span className="mark" />HOUSE OS <span className="build">v0.1</span></div>
        <div className="navlabel">Operating System</div>
        <nav>
          {links.map(([href, label]) => <Link key={href} href={href} className={pathname === href ? "active" : ""}>{label}</Link>)}
        </nav>
        <div className="sidebottom"><div className="avatar">AP</div><div><b>{apapacho.name}</b><span>Simulation mode</span></div></div>
      </aside>
      <main>
        <header className="topbar">
          <div className="property"><i /> <div><b>{apapacho.name}</b><span>{apapacho.bedCount} BEDS · {apapacho.privateRoomCount} PRIVATE ROOMS</span></div></div>
          <span className="simtag">SIMULATION</span>
        </header>
        {children}
      </main>
    </div>
  );
}

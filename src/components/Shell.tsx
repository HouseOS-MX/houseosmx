"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { apapacho } from "@/config/properties/apapacho";

const links = [
  ["/operations/overview", "House overview", "01"],
  ["/operations/rooms", "Living house", "02"],
  ["/operations/simulation", "Simulation deck", "03"],
  ["/app", "Shift execution", "04"],
  ["/operations/handover", "Handover", "05"],
  ["/operations", "Command center", "06"],
  ["/operations/guest-care", "Guest care", "07"],
  ["/operations/guest-intelligence", "Guest intelligence", "08"],
  ["/operations/events", "Event command", "09"],
  ["/operations/bar", "Bar dashboard", "10"],
  ["/owner", "Financial health", "11"],
  ["/operations/money", "Money control", "12"],
  ["/operations/standards", "Standards + audits", "13"],
  ["/operations/audit", "Audit trail", "14"],
];

const roles = ["General Manager", "Owner", "Reception", "Cleaning", "Bar", "Bar Manager", "Night Staff", "Maintenance", "Volunteer"];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidehead"><div className="brandline"><span className="mark" />HOUSE OS</div><span className="build">v0.1 → 3.11</span></div>
        <div className="navlabel">House system</div>
        <nav>
          {links.map(([href, label, number]) => <Link key={href} href={href} className={pathname === href ? "active" : ""}><span>{label}</span><small>{number}</small></Link>)}
        </nav>
        <div className="sidebottom"><div className="avatar">AP</div><div><b>{apapacho.name}</b><span>Simulation mode</span></div></div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="property"><i /> <div><b>{apapacho.name}</b><span>{apapacho.bedCount} BEDS · {apapacho.privateRoomCount} PRIVATE ROOMS</span></div></div>
          <div className="topactions">
            <select className="role-select" defaultValue="General Manager" aria-label="Role">{roles.map(role => <option key={role}>{role}</option>)}</select>
            <button className="btn">Cash</button><button className="btn">Payment</button><button className="btn">Guest Request</button><button className="btn">Guest Issue</button><button className="btn primary">Exception</button>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}

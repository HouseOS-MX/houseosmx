import {TeamExperiencePanel} from "@/components/TeamExperiencePanel";
import type { Metadata } from "next";
import "./card-layout.css";
import "./globals.css";
import "./design-tokens.css";
import "./mobile-navigation.css";
import "./living.css";
import "./overview311.css";
import "./housekeeping.css";
import "./housekeeping-density.css";
import "./turnover-progress.css";
import "./front-desk311.css";
import "./owner311.css";
import "./guest-intelligence-311.css";
import "./quick-actions.css";
import "./access.css";
import "./strict311.css";
import "./parity-fixes.css";
import "./tools.css";
import "./calendar-week.css";
import "./bar-report-items.css";
import "./schedule-tools.css";
import "./intake-tools.css";
import "./room-status.css";
import "./sidebar-tools.css";
import "./atlas.css";
import { AccessGate } from "@/components/AccessGate";


import {StaffOverviewRoute,StandardWorkspaceWarmup} from "@/components/StaffOverviewRoute";

export const metadata: Metadata = { title:"House OS", description:"Configurable hospitality operating system" };
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><StandardWorkspaceWarmup/><AccessGate><TeamExperiencePanel/><StaffOverviewRoute>{children}</StaffOverviewRoute></AccessGate></body></html>}


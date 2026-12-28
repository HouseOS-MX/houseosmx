import {CounterReminder} from '@/components/CounterReminder';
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
import { AuthenticatedRoleBridge } from "@/components/AuthenticatedRoleBridge";
import { HouseRuntimeProvider } from "@/components/HouseRuntime";
import { ToolsRuntimeProvider } from "@/components/ToolsRuntime";
import { OperatingSpineBridge } from "@/components/OperatingSpineBridge";
import { OperatingDayRolloverBridge } from "@/components/OperatingDayRolloverBridge";
import { OperatingModeBadge } from "@/components/OperatingModeBadge";
import { SharedInfrastructureBridge } from "@/components/SharedInfrastructureBridge";
import { HousekeepingCoverageBridge } from "@/components/HousekeepingCoverageBridge";
import { TurnoverProgressBridge } from "@/components/TurnoverProgressBridge";
import { BirthdayCoverageBridge } from "@/components/BirthdayCoverageBridge";
import {DashboardStartup,DashboardSecondary} from '@/lib/front-desk-startup';
import {FrontDeskBirthdaySource} from "@/components/FrontDeskBirthdaySource";
import { GuestMomentsRoute } from "@/components/GuestMomentsRoute";
import { NationalityUnknownBridge } from "@/components/NationalityUnknownBridge";
import { TomorrowLookAheadBridge } from "@/components/TomorrowLookAheadBridge";
import { FinancialHealthBridge } from "@/components/FinancialHealthBridge";
import { Wave2Bridge } from "@/components/Wave2Bridge";

import { Wave3Bridge } from "@/components/Wave3Bridge";
import { FrontDeskAutomationBridge } from "@/components/FrontDeskAutomationBridge";
import { MobileNavigation } from "@/components/MobileNavigation";
import { Shell } from "@/components/Shell";
import {AtlasPanel} from "@/components/AtlasPanel";
import {RouteAccessBoundary} from "@/components/RouteAccessBoundary";
import {TruthMigration} from "@/components/TruthMigration";

import {StaffOverviewRoute} from "@/components/StaffOverviewRoute";

export const metadata: Metadata = { title:"House OS", description:"Configurable hospitality operating system" };
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><AccessGate><TeamExperiencePanel/><StaffOverviewRoute standard={<DashboardStartup><HouseRuntimeProvider><TruthMigration/><OperatingModeBadge/><OperatingDayRolloverBridge/><ToolsRuntimeProvider><FrontDeskBirthdaySource><AuthenticatedRoleBridge/><OperatingSpineBridge/><SharedInfrastructureBridge/><FrontDeskAutomationBridge/><Shell><RouteAccessBoundary>{children}</RouteAccessBoundary></Shell><AtlasPanel/><DashboardSecondary><HousekeepingCoverageBridge/><TurnoverProgressBridge/><BirthdayCoverageBridge/><GuestMomentsRoute/><NationalityUnknownBridge/><TomorrowLookAheadBridge/><FinancialHealthBridge/><Wave2Bridge/><Wave3Bridge/></DashboardSecondary><MobileNavigation/></FrontDeskBirthdaySource></ToolsRuntimeProvider></HouseRuntimeProvider></DashboardStartup>}>{children}</StaffOverviewRoute><CounterReminder/></AccessGate></body></html>}


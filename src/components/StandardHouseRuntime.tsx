'use client';
import type {ReactNode} from 'react';
import { AuthenticatedRoleBridge } from "@/components/AuthenticatedRoleBridge";
import { HouseRuntimeProvider } from "@/components/HouseRuntime";
import { ToolsRuntimeProvider } from "@/components/ToolsRuntime";
import { OperatingSpineBridge } from "@/components/OperatingSpineBridge";
import { OperatingDayRolloverBridge } from "@/components/OperatingDayRolloverBridge";
import { OperatingModeBadge } from "@/components/OperatingModeBadge";
import { SharedInfrastructureBridge } from "@/components/SharedInfrastructureBridge";
import { HousekeepingCoverageBridge } from "@/components/HousekeepingCoverageBridge";
import { TurnoverProgressBridge } from "@/components/TurnoverProgressBridge";
import { BarReportItemsBridge } from "@/components/BarReportItemsBridge";
import { BarAlcoholDashboardBridge } from "@/components/BarAlcoholDashboardBridge";
import { BarHourlyMixDashboardBridge } from "@/components/BarHourlyMixDashboardBridge";
import { BirthdayCoverageBridge } from "@/components/BirthdayCoverageBridge";
import {FrontDeskBirthdaySource} from "@/components/FrontDeskBirthdaySource";
import { GuestMomentsBridge } from "@/components/GuestMomentsBridge";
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

/** The existing standard workspace, loaded only for its routes. Provider order and
 * lifetime remain unchanged; Staff Overview never initializes this tree. */
export default function StandardHouseRuntime({children}:{children:ReactNode}){return <HouseRuntimeProvider><TruthMigration/><OperatingModeBadge/><OperatingDayRolloverBridge/><ToolsRuntimeProvider><FrontDeskBirthdaySource><AuthenticatedRoleBridge/><OperatingSpineBridge/><SharedInfrastructureBridge/><FrontDeskAutomationBridge/><Shell><RouteAccessBoundary>{children}</RouteAccessBoundary></Shell><AtlasPanel/><HousekeepingCoverageBridge/><TurnoverProgressBridge/><BarReportItemsBridge/><BarAlcoholDashboardBridge/><BarHourlyMixDashboardBridge/><BirthdayCoverageBridge/><GuestMomentsBridge/><NationalityUnknownBridge/><TomorrowLookAheadBridge/><FinancialHealthBridge/><Wave2Bridge/><Wave3Bridge/><MobileNavigation/></FrontDeskBirthdaySource></ToolsRuntimeProvider></HouseRuntimeProvider>;}

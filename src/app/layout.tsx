import type { Metadata } from "next";
import "./card-layout.css";
import "./globals.css";
import "./mobile-navigation.css";
import "./living.css";
import "./overview311.css";
import "./housekeeping.css";
import "./owner311.css";
import "./guest-intelligence-311.css";
import "./quick-actions.css";
import "./access.css";
import "./strict311.css";
import "./parity-fixes.css";
import "./tools.css";
import "./schedule-tools.css";
import "./intake-tools.css";
import "./room-status.css";
import "./sidebar-tools.css";
import { AccessGate } from "@/components/AccessGate";
import { AuthenticatedRoleBridge } from "@/components/AuthenticatedRoleBridge";
import { HouseRuntimeProvider } from "@/components/HouseRuntime";
import { ToolsRuntimeProvider } from "@/components/ToolsRuntime";
import { OperatingSpineBridge } from "@/components/OperatingSpineBridge";
import { SharedInfrastructureBridge } from "@/components/SharedInfrastructureBridge";
import { MobileNavigation } from "@/components/MobileNavigation";
import { Shell } from "@/components/Shell";
import {TruthMigration} from "@/components/TruthMigration";

export const metadata: Metadata = { title:"House OS", description:"Configurable hospitality operating system" };

export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="en"><body><AccessGate><HouseRuntimeProvider><TruthMigration/><ToolsRuntimeProvider><AuthenticatedRoleBridge/><OperatingSpineBridge/><SharedInfrastructureBridge/><Shell>{children}</Shell><MobileNavigation/></ToolsRuntimeProvider></HouseRuntimeProvider></AccessGate></body></html>;
}

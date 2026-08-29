import type { Metadata } from "next";
import "./card-layout.css";
import "./globals.css";
import "./living.css";
import "./overview311.css";
import "./owner311.css";
import "./guest-intelligence-311.css";
import "./quick-actions.css";
import "./access.css";
import "./strict311.css";
import "./parity-fixes.css";
import { AccessGate } from "@/components/AccessGate";
import { HouseRuntimeProvider } from "@/components/HouseRuntime";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = { title:"House OS", description:"Configurable hospitality operating system" };

export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="en"><body><AccessGate><HouseRuntimeProvider><Shell>{children}</Shell></HouseRuntimeProvider></AccessGate></body></html>;
}

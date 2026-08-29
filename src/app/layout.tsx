import type { Metadata } from "next";
import "./card-layout.css";
import "./globals.css";
import "./living.css";
import "./quick-actions.css";
import { HouseRuntimeProvider } from "@/components/HouseRuntime";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "House OS",
  description: "Configurable hospitality operating system",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <HouseRuntimeProvider>
          <Shell>{children}</Shell>
        </HouseRuntimeProvider>
      </body>
    </html>
  );
}

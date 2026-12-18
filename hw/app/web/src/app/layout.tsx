import type { ReactNode } from "react";
import NavBar from "@/components/NavBar";
import BuildStamp from "@/components/BuildStamp";

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: "0 auto", padding: "0 16px", maxWidth: 1400 }}>
        <NavBar />
        {children}
        <BuildStamp />
      </body>
    </html>
  );
}

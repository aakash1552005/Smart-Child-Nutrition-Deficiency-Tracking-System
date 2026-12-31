import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/app/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Karnataka CNIT Portal · Clinical Nutrition Intelligence",
  description:
    "Smart Public Nutrition Deficiency Tracking System — WHO LMS anthropometry, calibrated risk prediction, and district intervention command center.",
  manifest: "/manifest.webmanifest",
  other: {
    "mobile-web-app-capable": "yes",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "CNIT Portal",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d9488",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased selection:bg-teal-500/30 selection:text-teal-100">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

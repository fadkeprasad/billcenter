import "./globals.css";
import type { ReactNode } from "react";
import { IBM_Plex_Sans, Space_Grotesk } from "next/font/google";

const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display" });
const body = IBM_Plex_Sans({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-body" });

export const metadata = {
  title: "Billcenter",
  description: "Track bills automatically from Gmail."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={`gradient-bg ${display.variable} ${body.variable}`}>
        <div className="min-h-screen">
          {children}
        </div>
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Michroma, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import { BRAND, HERO, LINKS } from "@/lib/content";
import "./globals.css";

const michroma = Michroma({ subsets: ["latin"], weight: "400", variable: "--font-michroma", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-grotesk", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains", display: "swap" });

const name = BRAND.name.charAt(0) + BRAND.name.slice(1).toLowerCase();
const title = `${name} · Sealed bug bounties for AI agents`;
// absolute URLs for share cards; set NEXT_PUBLIC_SITE_URL to the real domain at build time
const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3700";
export const metadata: Metadata = {
  metadataBase: new URL(site),
  title, description: HERO.sub,
  openGraph: { type: "website", title, description: HERO.sub, siteName: name, url: "/" },
  twitter: { card: "summary_large_image", title, description: HERO.sub, ...(LINKS.xHandle ? { site: LINKS.xHandle, creator: LINKS.xHandle } : {}) }
};
export const viewport: Viewport = { themeColor: "#08090b", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${michroma.variable} ${grotesk.variable} ${jetbrains.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: "var d=document.documentElement;d.classList.add('js');if(matchMedia('(min-width: 1200px) and (min-height: 640px) and (hover: hover) and (pointer: fine)').matches)d.classList.add('canvas')" }} /></head>
      <body>{children}</body>
    </html>
  );
}

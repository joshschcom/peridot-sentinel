import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { InstallProvider } from "@/components/pwa/install";
import { Providers } from "@/components/providers";
import { BRAND } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: `${BRAND.name} — ${BRAND.positioning}`, template: `%s · ${BRAND.name}` },
  description: `${BRAND.name}: ${BRAND.positioning.toLowerCase()}. ${BRAND.supporting} Experimental software on X Layer testnet with test tokens; not audited, not a financial product.`,
  applicationName: BRAND.name,
  manifest: "/manifest.webmanifest",
  icons: {icon:"/icons/sentinel-192.png",apple:"/icons/sentinel-192.png"},
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

/**
 * Applies a stored theme choice before first paint. With no stored choice nothing is set
 * and CSS follows the system preference (color-scheme: light dark).
 */
const themeScript = `try{var t=localStorage.getItem("peridot-theme");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;document.querySelectorAll('meta[name="theme-color"]').forEach(m=>m.content=t==="light"?"#ffffff":"#0a0a0a")}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <InstallProvider><Providers>{children}</Providers></InstallProvider>
      </body>
    </html>
  );
}

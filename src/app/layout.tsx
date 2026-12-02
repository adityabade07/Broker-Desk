import "./globals.css";
import type { Metadata, Viewport } from "next";
export const metadata: Metadata = { title: "Broker Desk", description: "Property inventory and vacancy management", applicationName: "Broker Desk", appleWebApp: { capable: true, title: "Broker Desk", statusBarStyle: "default" }, icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" }, other: { "apple-mobile-web-app-capable": "yes", "mobile-web-app-capable": "yes" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#0e5a57" }, { media: "(prefers-color-scheme: dark)", color: "#10171b" }] };
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en-IN"><body>{children}</body></html>; }

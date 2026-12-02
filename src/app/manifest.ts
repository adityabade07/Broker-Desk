import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "Broker Desk", short_name: "Broker Desk", description: "Property inventory and vacancy management", start_url: "/", display: "standalone", background_color: "#f4f3ee", theme_color: "#0e5a57",
    icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}

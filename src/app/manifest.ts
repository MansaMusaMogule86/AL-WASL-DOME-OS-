import type { MetadataRoute } from "next";

/** PWA manifest, served at /manifest.webmanifest (Next.js file convention). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Al Wasl Dome — Sports Management",
    short_name: "Al Wasl Dome",
    start_url: "/en/app",
    scope: "/",
    display: "standalone",
    background_color: "#101010",
    theme_color: "#101010",
    icons: [
      { src: "/branding/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/branding/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}

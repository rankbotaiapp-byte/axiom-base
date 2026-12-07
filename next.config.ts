import type { NextConfig } from "next";
import path from "node:path";

/** Same-origin phone carousel + embed storefronts (landing-v2 nests iframes). */
const FRAME_SAME_ORIGIN_HEADERS = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
] as const;

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  serverExternalPackages: ["pg", "@electric-sql/pglite", "sharp"],
  turbopack: {
    root: process.cwd(),
    resolveAlias: {
      "@tanstack/react-start": path.resolve("./src/lib/tanstack-start-shim.ts"),
      "@tanstack/react-start/server": path.resolve("./src/lib/tanstack-start-server-shim.ts"),
    },
  },
  webpack: (config) => {
    const start = path.resolve("./node_modules/@tanstack/react-start/index.js");
    const startServer = path.resolve("./node_modules/@tanstack/react-start/server/index.js");
    config.resolve.alias = {
      ...config.resolve.alias,
      "@tanstack/react-start/server$": startServer,
      "@tanstack/react-start/server": startServer,
      "@tanstack/react-start$": start,
      "@tanstack/react-start": start,
    };
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".js", ".ts", ".tsx"],
    };
    return config;
  },
  trailingSlash: false,
  skipTrailingSlashRedirect: true,
  async redirects() {
    const missionLock = [
      "abyssal-ocean",
      "aether",
      "apex-launch-control",
      "assistant-studio",
      "axiom-studio",
      "character-studio",
      "coastal-otter",
      "companion",
      "content-creator",
      "private-protection",
    ].map((path) => ({
      source: `/${path}`,
      destination: "/",
      permanent: false,
    }));
    return [
      ...missionLock,
      { source: "/axiom/companion", destination: "/", permanent: false },
      { source: "/axiom/studio", destination: "/master", permanent: false },
      {
        source: "/demo/auto-repair.mp4",
        destination: "/demo/auto-repair",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/showcase/:dir/:page", destination: "/showcase/:dir/:page/index.html" },
      { source: "/showcase/:dir", destination: "/showcase/:dir/index.html" },
      { source: "/media/axiom-noir-hero-panel.svg", destination: "/axiom/landing/axiom-noir-hero-panel.svg" },
    ];
  },
  async headers() {
    return [
      {
        source: "/media/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      { source: "/landing-v2.html", headers: [...FRAME_SAME_ORIGIN_HEADERS] },
      { source: "/demos/:path*", headers: [...FRAME_SAME_ORIGIN_HEADERS] },
      { source: "/rogue-river-fishing", headers: [...FRAME_SAME_ORIGIN_HEADERS] },
      { source: "/rogue-hunting-guides", headers: [...FRAME_SAME_ORIGIN_HEADERS] },
    ];
  },
};

export default nextConfig;

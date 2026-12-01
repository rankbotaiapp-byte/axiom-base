import type { MetadataRoute } from "next";

/**
 * Served at /robots.txt. Without this file the `[shopSlug]` catch-all treats
 * "robots.txt" as a shop slug and renders the 404 page.
 *
 * Keep /privacy and /terms explicitly allowed: carriers (Twilio A2P 10DLC)
 * crawl them during campaign vetting.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/privacy", "/terms"],
        disallow: ["/master", "/admin", "/api/", "/onboard", "/preview"],
      },
    ],
    host: "https://www.rankbotapp.com",
  };
}

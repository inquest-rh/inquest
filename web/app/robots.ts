import type { MetadataRoute } from "next";

export const dynamic = "force-static";
const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3700";

// Everyone may read the site, AI crawlers included; /api is data, not pages.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: "/api/" }], sitemap: `${site}/sitemap.xml`, host: site };
}

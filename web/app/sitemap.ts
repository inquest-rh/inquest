import type { MetadataRoute } from "next";

export const dynamic = "force-static";
const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3700";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: `${site}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${site}/app/open`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${site}/app/post`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${site}/app/workers`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${site}/app/arbiter`, lastModified: now, changeFrequency: "monthly", priority: 0.5 }
  ];
}

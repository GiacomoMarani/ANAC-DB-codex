import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/anac-api/", "/import"] },
    sitemap: "https://tender-ai-db.vercel.app/sitemap.xml",
  }
}

import type { MetadataRoute } from "next"

const DISALLOW = ["/api/", "/anac-api/"]

// Crawler di motori di ricerca e assistenti AI ammessi esplicitamente.
// "*" li ammetterebbe già: l'elenco rende la scelta visibile e copre i token di opt-out
// (Google-Extended, Applebot-Extended) che alcuni siti negano di default.
const CRAWLER_AMMESSI = [
  // Motori di ricerca
  "Googlebot", "Bingbot", "Applebot", "DuckDuckBot",
  // Ricerca e risposte dei modelli AI (citazioni con link)
  "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User",
  // Addestramento e grounding dei modelli (Gemini, Apple, OpenAI, Anthropic, Common Crawl)
  "Google-Extended", "Applebot-Extended", "GPTBot", "ClaudeBot", "CCBot",
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: CRAWLER_AMMESSI, allow: "/", disallow: DISALLOW },
      { userAgent: "*", allow: "/", disallow: DISALLOW },
    ],
    sitemap: "https://tender-ai-db.vercel.app/sitemap.xml",
    host: "https://tender-ai-db.vercel.app",
  }
}

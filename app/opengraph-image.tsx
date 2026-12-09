import { ImageResponse } from "next/og"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

export const alt = "Tender AI DB — Gare d'appalto pubbliche"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function OpengraphImage() {
  const logo = await readFile(join(process.cwd(), "public", "logo.jpg"))
  const logoSrc = `data:image/jpeg;base64,${logo.toString("base64")}`

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: "#E2862A",
          padding: 64,
          gap: 56,
        }}
      >
        <img src={logoSrc} width={440} height={440} style={{ borderRadius: 24 }} />
        <div style={{ display: "flex", flexDirection: "column", flex: 1, color: "#3A1F0F" }}>
          <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1 }}>Tender AI DB</div>
          <div style={{ fontSize: 40, marginTop: 28, lineHeight: 1.25 }}>
            Gare d&apos;appalto pubbliche italiane ed europee
          </div>
          <div style={{ fontSize: 28, marginTop: 28, opacity: 0.8 }}>ANAC · TED Europa · Analisi AI</div>
        </div>
      </div>
    ),
    size,
  )
}

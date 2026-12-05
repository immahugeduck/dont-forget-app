import { describe, expect, it } from "vitest"
// @ts-ignore - plain .mjs config file, no types
import nextConfig from "../next.config.mjs"

type Rule = { source: string; headers: { key: string; value: string }[] }

async function headerMap() {
  const rules = await (nextConfig as unknown as { headers: () => Promise<Rule[]> }).headers()
  const all = rules.find((r) => r.source === "/(.*)")
  if (!all) throw new Error("no catch-all header rule")
  return new Map<string, string>(all.headers.map((h) => [h.key, h.value]))
}

describe("security headers", () => {
  it("sends the enforced baseline headers on every route", async () => {
    const h = await headerMap()
    expect(h.get("X-Frame-Options")).toBe("DENY")
    expect(h.get("X-Content-Type-Options")).toBe("nosniff")
    expect(h.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin")
    expect(h.get("Permissions-Policy")).toContain("camera=()")
  })

  it("starts CSP in report-only mode so nothing can break, and forbids framing", async () => {
    const h = await headerMap()
    expect(h.has("Content-Security-Policy")).toBe(false)
    const csp = h.get("Content-Security-Policy-Report-Only")!
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
  })
})

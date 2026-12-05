/**
 * The weather route follows a URL that api.weather.gov hands back ("forecast").
 * Only follow it if it really points at api.weather.gov over https, so a
 * tampered or unexpected upstream response can never make our server fetch an
 * internal or third-party address (SSRF hardening).
 */
export function isNwsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false
  try {
    const u = new URL(value)
    return u.protocol === "https:" && u.hostname === "api.weather.gov" && !u.username && !u.password && (u.port === "" || u.port === "443")
  } catch {
    return false
  }
}

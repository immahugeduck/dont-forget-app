import { describe, expect, it } from "vitest"
import { isNwsUrl } from "@/lib/nws-url"

describe("isNwsUrl", () => {
  it("accepts real api.weather.gov forecast URLs", () => {
    expect(isNwsUrl("https://api.weather.gov/gridpoints/IND/55,70/forecast")).toBe(true)
    expect(isNwsUrl("https://api.weather.gov:443/gridpoints/IND/55,70/forecast")).toBe(true)
  })

  it("rejects anything else", () => {
    for (const bad of [
      "http://api.weather.gov/gridpoints/IND/55,70/forecast",
      "https://api.weather.gov.evil.com/x",
      "https://evil.com/api.weather.gov",
      "https://user:pw@api.weather.gov/x",
      "https://api.weather.gov:8443/x",
      "http://169.254.169.254/latest/meta-data/",
      "https://localhost/x",
      "//api.weather.gov/x",
      "not a url",
      "",
      undefined,
      null,
      42,
    ]) {
      expect(isNwsUrl(bad)).toBe(false)
    }
  })
})

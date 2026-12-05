import { afterEach, describe, expect, it, vi } from "vitest"

// logError must never use caller-controlled text (the `source` can come from the
// browser via /api/errors) as the console format string: "%s", "%d", "%o" etc.
// in it would be interpreted (CodeQL js/tainted-format-string).
vi.mock("@/lib/db", () => ({ pool: { query: vi.fn().mockResolvedValue({ rows: [] }) } }))

afterEach(() => vi.restoreAllMocks())

describe("logError console output", () => {
  it("passes a constant format string and keeps hostile text as plain arguments", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const { logError } = await import("@/lib/error-log")
    await logError("client/%s%s%s%d%o", "boom %s")
    expect(spy).toHaveBeenCalledTimes(1)
    const [format, ...args] = spy.mock.calls[0]
    expect(format).toBe("[%s] %s")
    expect(args[0]).toBe("client/%s%s%s%d%o")
    expect(args[1]).toBe("boom %s")
  })
})

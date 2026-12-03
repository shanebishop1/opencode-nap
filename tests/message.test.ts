import { describe, expect, it } from "bun:test"
import { nappedAt } from "../src/message.js"

// Tue 14 Nov 2023, 22:13:20 UTC.
const TIME = 1_700_000_000_000

describe("nappedAt", () => {
  it("says the weekday and time in the given locale and time zone", () => {
    expect(nappedAt(TIME, "en-US", "UTC")).toBe("Napped Tue 10:13 PM")
    expect(nappedAt(TIME, "en-GB", "UTC")).toBe("Napped Tue 22:13")
    expect(nappedAt(TIME, "en-US", "Asia/Tokyo")).toBe("Napped Wed 7:13 AM")
  })

  it("still gives the time when the time zone cannot be used", () => {
    expect(nappedAt(TIME, "en-US", "Not/A_Zone")).toMatch(/^Napped \d\d:\d\d$/)
  })
})

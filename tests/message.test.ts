import { describe, expect, it } from "bun:test"
import { localeFromEnv, nappedAt } from "../src/message.js"

// Tue 14 Nov 2023, 22:13:20 UTC.
const TIME = 1_700_000_000_000

describe("nappedAt", () => {
  it("says the weekday and time in the given locale and time zone", () => {
    expect(nappedAt(TIME, "en-US", "UTC")).toBe("Napped Tue 10:13 PM")
    expect(nappedAt(TIME, "en-GB", "UTC")).toBe("Napped Tue 22:13")
    expect(nappedAt(TIME, "en-US", "Asia/Tokyo")).toBe("Napped Wed 7:13 AM")
  })

  it("uses the default locale, with the weekday, when the locale cannot be used", () => {
    expect(nappedAt(TIME, "not a locale!", "UTC")).toMatch(/^Napped \S+ \d/)
  })

  it("still gives the weekday and time when the time zone cannot be used", () => {
    expect(nappedAt(TIME, "en-US", "Not/A_Zone")).toMatch(/^Napped (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d\d:\d\d$/)
  })

  it("prints no garbage for a time that is not one", () => {
    expect(nappedAt(Number.NaN)).toBe("Napped")
  })

  it("prints just the word for a time outside what a Date can hold", () => {
    expect(nappedAt(8.64e15 + 1)).toBe("Napped")
  })

  it("follows LC_ALL, then LC_TIME, then LANG", () => {
    const at = (env: NodeJS.ProcessEnv) => nappedAt(TIME, localeFromEnv(env), "UTC")
    expect(at({ LC_ALL: "en_GB.UTF-8", LC_TIME: "de_DE.UTF-8", LANG: "ja_JP.UTF-8" })).toBe("Napped Tue 22:13")
    expect(at({ LC_TIME: "de_DE.UTF-8", LANG: "ja_JP.UTF-8" })).toBe("Napped Di., 22:13")
    expect(at({ LANG: "ja_JP.UTF-8" })).toBe(`Napped ${new Intl.DateTimeFormat("ja-JP", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(TIME)}`)
    expect(at({ LANG: "sr_RS.UTF-8@latin" })).toBe(`Napped ${new Intl.DateTimeFormat("sr-Latn-RS", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(TIME)}`)
  })
})

describe("localeFromEnv", () => {
  it("reads LC_ALL, then LC_TIME, then LANG, as a BCP 47 tag", () => {
    expect(localeFromEnv({ LC_ALL: "fr_FR.UTF-8", LC_TIME: "de_DE", LANG: "ja_JP" })).toBe("fr-FR")
    expect(localeFromEnv({ LC_ALL: "", LC_TIME: "de_DE@euro", LANG: "ja_JP" })).toBe("de-DE")
    expect(localeFromEnv({ LANG: "en_GB.UTF-8" })).toBe("en-GB")
    expect(localeFromEnv({ LANG: "sr_RS.UTF-8@latin" })).toBe("sr-Latn-RS")
    expect(localeFromEnv({ LANG: "sr_RS@cyrillic" })).toBe("sr-Cyrl-RS")
    expect(localeFromEnv({ LANG: "uz_UZ.UTF-8@latin" })).toBe("uz-Latn-UZ")
    expect(localeFromEnv({ LANG: "de_DE@euro" })).toBe("de-DE")
    expect(localeFromEnv({ LANG: "en_US@constructor" })).toBe("en-US")
  })

  it("leaves unset, C and POSIX to the default", () => {
    for (const env of [{}, { LANG: "C" }, { LANG: "C.UTF-8" }, { LC_ALL: "POSIX" }]) expect(localeFromEnv(env)).toBeUndefined()
  })
})

import { describe, expect, it } from "bun:test"
import { localeFromEnv, nappedAt } from "../src/message.js"

// Tue 14 Nov 2023, 22:13:20 UTC.
const TIME = 1_700_000_000_000

/**
 * Checks a nap time by its parts: ICU's punctuation and spacing differ
 * between versions and platforms ("Di., 22:13" on Linux, "Di. 22:13" on
 * macOS, a narrow no-break space before "PM"), so only those are left loose.
 */
function expectNapped(text: string, parts: { weekday: string; time: string; period?: "AM" | "PM" }) {
  expect(text).toStartWith("Napped ")
  expect(text).toContain(parts.weekday)
  expect(text).toContain(parts.time)
  if (parts.period) expect(text).toMatch(new RegExp(`${parts.time}\\s${parts.period}`))
  else expect(text).not.toMatch(/AM|PM/)
}

describe("nappedAt", () => {
  it("says the weekday and time in the given locale and time zone", () => {
    expectNapped(nappedAt(TIME, "en-US", "UTC"), { weekday: "Tue", time: "10:13", period: "PM" })
    expectNapped(nappedAt(TIME, "en-GB", "UTC"), { weekday: "Tue", time: "22:13" })
    expectNapped(nappedAt(TIME, "en-US", "Asia/Tokyo"), { weekday: "Wed", time: "7:13", period: "AM" })
  })

  it("uses the default locale, with the weekday, when the locale cannot be used", () => {
    // The default locale is whatever the platform says, so only the shape is fixed.
    expect(nappedAt(TIME, "not a locale!", "UTC")).toMatch(/^Napped \S+.*\d/)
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
    // English, German, Japanese and Serbian name Tuesday differently, so the
    // weekday shows which locale was used.
    const english = at({ LC_ALL: "en_GB.UTF-8", LC_TIME: "de_DE.UTF-8", LANG: "ja_JP.UTF-8" })
    expectNapped(english, { weekday: "Tue", time: "22:13" })
    const german = at({ LC_TIME: "de_DE.UTF-8", LANG: "ja_JP.UTF-8" })
    expectNapped(german, { weekday: "Di", time: "22:13" })
    expect(german).not.toContain("Tue")
    const japanese = at({ LANG: "ja_JP.UTF-8" })
    expectNapped(japanese, { weekday: "火", time: "22:13" })
    // Serbian in Latin letters, not Cyrillic.
    const serbian = at({ LANG: "sr_RS.UTF-8@latin" })
    expectNapped(serbian, { weekday: "uto", time: "22:13" })
    expect(serbian).not.toMatch(/[\u0400-\u04ff]/)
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

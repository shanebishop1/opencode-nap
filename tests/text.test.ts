import { describe, expect, it } from "bun:test"
import { capBytes, replaceControls, sanitizeText, screenText, takeWidth, textWidth } from "../src/text.js"

const ESC = "\x1b"

describe("sanitizeText", () => {
  it("replaces control characters, ESC and C1 with spaces", () => {
    expect(sanitizeText(`a${ESC}[31mred\x07\x00\tb\nc\x9bd\x7f`)).toBe("a [31mred b c d")
    expect(sanitizeText(`${ESC}]0;x\x07`)).toBe("]0;x")
    expect(sanitizeText("plain title")).toBe("plain title")
    expect(sanitizeText(undefined)).toBe("")
  })
})

describe("replaceControls", () => {
  it("turns each control character into one space and keeps everything else", () => {
    expect(replaceControls(`  a${ESC}\x07\x9c\x7fb 😀 é  `)).toBe("  a    b 😀 é  ")
  })
})

describe("capBytes", () => {
  it("keeps text within the bytes and cuts the rest between code points, with an ellipsis", () => {
    expect(capBytes("short", 10)).toBe("short")
    expect(capBytes("0123456789", 10)).toBe("0123456789")
    expect(capBytes("0123456789a", 10)).toBe("0123456…")
    expect(capBytes("😀😀😀", 10)).toBe("😀…")
    expect(capBytes("é".repeat(10), 9)).toBe("ééé…")
    expect(capBytes("abc", 2)).toBe("")
  })

  it("bounds screen text to a few hundred bytes", () => {
    expect(Buffer.byteLength(screenText("😀".repeat(1_000)))).toBeLessThanOrEqual(512)
    expect(screenText("😀".repeat(1_000))).toBe(`${"😀".repeat(127)}…`)
    expect(Buffer.byteLength(screenText("e" + "\u0301".repeat(75_000)))).toBeLessThanOrEqual(512)
  })
})

describe("textWidth", () => {
  it("counts wide characters twice and combining marks not at all", () => {
    expect(textWidth("abc")).toBe(3)
    expect(textWidth("日本語")).toBe(6)
    expect(textWidth("🙂")).toBe(2)
    expect(textWidth("é")).toBe(1)
    expect(textWidth("…")).toBe(1)
  })
})

describe("takeWidth", () => {
  it("keeps text that fits and ends a cut with an ellipsis within the width", () => {
    expect(takeWidth("short", 5)).toBe("short")
    expect(takeWidth("a longer title", 8)).toBe("a longe…")
    expect(takeWidth("日本語のタイトル", 7)).toBe("日本語…")
    expect(takeWidth("trailing space ok", 9)).toBe("trailing…")
  })

  it("returns nothing when there is no room", () => {
    expect(takeWidth("title", 0)).toBe("")
    expect(takeWidth("title", -3)).toBe("")
  })
})

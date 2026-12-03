import { describe, expect, it } from "bun:test"
import { fromInts, type Color } from "../src/color.js"
import type { Frame, FrameSpan } from "../src/frame.js"
import { FRAME_CARD_BUDGET, frameCard, type FrameCardResult } from "../src/frame-card.js"
import { defaultPalette } from "../src/palette.js"
import { controlCharacters, playCard, withoutSequences } from "./grid.js"

const base = defaultPalette.background
const fg = fromInts(210, 210, 210)
const panel = fromInts(110, 60, 10)
const facts = { title: "Fix the flaky test", napped: "Napped Tue 10:13 PM" }

const span = (text: string, overrides: Partial<FrameSpan> = {}): FrameSpan =>
  ({ text, width: text.length, fg, bg: base, bold: false, ...overrides })

/** A frame of blank rows on the theme background, with `rows` written over the top. */
function frameOf(width: number, height: number, rows: FrameSpan[][] = []): Frame {
  return Array.from({ length: height }, (_, index) => {
    const row = rows[index] ?? []
    const used = row.reduce((sum, item) => sum + item.width, 0)
    return used < width ? [...row, span(" ".repeat(width - used))] : row
  })
}

const cardOf = (result: FrameCardResult): string => (result.ok ? result.card : "")
const reasonOf = (result: FrameCardResult): string => (result.ok ? "ok" : result.reason)
const rgb = (color: Color) => [color.r, color.g, color.b].map(value => Math.round(value * 255)).join(",")
const rowsOf = (grid: ReturnType<typeof playCard>) => grid.cells.map((_, row) => grid.text(row).trim())

describe("frameCard", () => {
  const frame = frameOf(80, 24, [
    [span("hello world"), span(" "), span("bold", { bold: true })],
    [span("  "), span("panel", { bg: panel }), span("   ")],
  ])
  const card = cardOf(frameCard(frame, defaultPalette, facts))
  const grid = playCard(card, 80, 24)

  it("keeps the frame's text where it was", () => {
    expect(grid.text(0)).toBe("hello world bold")
    expect(grid.text(1)).toBe("  panel")
  })

  it("moves text colours 60% and backgrounds 40% of the way to the theme's background", () => {
    // 210 + (10 - 210) * 0.6 = 90; 110 + (10 - 110) * 0.4 = 70, 60 - 20 = 40, 10.
    expect(grid.cells[0][0].fg).toBe("90,90,90")
    expect(grid.cells[1][2].bg).toBe("70,40,10")
    expect(grid.cells[0][12].bold).toBe(true)
    expect(grid.cells[23][79].bg).toBe(rgb(base))
  })

  it("centres the dialog with the session, when it napped and the shared nap message", () => {
    const text = rowsOf(grid)
    const heading = text.indexOf("OpenCode is sleeping")
    expect(heading).toBeGreaterThan(0)
    expect(text.slice(heading, heading + 6)).toEqual([
      "OpenCode is sleeping", "Fix the flaky test", "Napped Tue 10:13 PM", "",
      "Napping to save memory. Press any key or click to wake.", "Sessions keep running in the background.",
    ])
    expect(grid.cells[heading + 1].find(cell => cell.char === "F")).toMatchObject({ fg: "238,238,238", bold: false })
    expect(grid.cells[heading + 2].find(cell => cell.char === "N")?.fg).toBe("128,128,128")
    // Rows 1 to 15 of 24, columns 8 to 70 of 80: the scene, the text and the padding.
    expect(grid.cells[1][8].bg).not.toBe(rgb(base))
    expect(grid.cells[15][70].bg).toBe(grid.cells[1][8].bg)
    expect(grid.cells[1][7].bg).toBe(rgb(base))
    expect(grid.cells[0][8].bg).toBe(rgb(base))
    expect(grid.cells[16][8].bg).toBe(rgb(base))
    expect(grid.cursorVisible).toBe(false)
    expect(grid.autowrap).toBe(false)
  })

  it("leaves out a missing session title", () => {
    const text = rowsOf(playCard(cardOf(frameCard(frameOf(80, 24), defaultPalette, { ...facts, title: undefined })), 80, 24))
    const heading = text.indexOf("OpenCode is sleeping")
    expect(text[heading + 1]).toBe("Napped Tue 10:13 PM")
  })

  it("puts the moon above the heading, and leaves it out on a short screen", () => {
    const moonRow = "███    ·      ·       z"
    const textAt = (height: number) => rowsOf(playCard(cardOf(frameCard(frameOf(80, height), defaultPalette, facts)), 80, height))
    const has = (rows: string[]) => rows.findIndex(row => row.includes(moonRow))
    const tall = textAt(24)
    expect(has(tall)).toBeGreaterThan(0)
    expect(has(tall)).toBeLessThan(tall.indexOf("OpenCode is sleeping"))
    expect(has(textAt(14))).toBe(-1)
    expect(has(textAt(15))).toBeGreaterThan(0)
    expect(textAt(8)).toContain("OpenCode is sleeping")
  })

  it("splits the message on a narrow screen and gives up when the dialog cannot fit", () => {
    const narrow = playCard(cardOf(frameCard(frameOf(52, 10), defaultPalette, facts)), 52, 10)
    expect(rowsOf(narrow)).toEqual(expect.arrayContaining(["Napping to save memory.", "Press any key or click to wake."]))
    expect(reasonOf(frameCard(frameOf(51, 10), defaultPalette, facts))).toBe("no room for the dialog")
    expect(reasonOf(frameCard(frameOf(80, 7), defaultPalette, facts))).toBe("no room for the dialog")
  })

  it("places every span at its own cell, so a wide character shifts nothing after it", () => {
    const wide = frameOf(80, 24, [[span("漢字", { width: 4 }), span("x", { bold: true })]])
    const out = cardOf(frameCard(wide, defaultPalette, facts))
    expect(out).toContain("\x1b[1;5H")
  })

  it("sends no control character from the frame's text or the session title", () => {
    const hostile = frameOf(80, 24, [[span("a\x1b]0;owned\x07b\x9b")]])
    const out = cardOf(frameCard(hostile, defaultPalette, { ...facts, title: "t\x1b[2Jx" }))
    expect(controlCharacters(withoutSequences(out))).toEqual([])
    expect(withoutSequences(out)).toContain("t [2Jx")
  })

  it("is refused on a transparent theme, whose real background is unknown", () => {
    const clear = { ...base, a: 0 }
    expect(reasonOf(frameCard(frameOf(80, 24), { ...defaultPalette, background: clear }, facts))).toBe("transparent theme background")
  })

  it("is refused on a screen over the budget", () => {
    const colour = (index: number) => fromInts(index % 256, (index >> 8) % 256, 7)
    const busy = Array.from({ length: 60 }, (_, row) =>
      Array.from({ length: 300 }, (_, col) => span("x", { fg: colour(row * 300 + col), bg: colour(row * 300 + col + 1) })))
    expect(FRAME_CARD_BUDGET).toBe(96 * 1024)
    expect(reasonOf(frameCard(busy, defaultPalette, facts))).toBe("over the size budget")
  })
})

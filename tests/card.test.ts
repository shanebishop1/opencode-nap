import { describe, expect, it } from "bun:test"
import { napCard, plainCard, type CardInput } from "../src/card.js"
import { fromInts } from "../src/color.js"
import { defaultPalette, readPalette } from "../src/palette.js"
import { controlCharacters, playCard, withoutSequences } from "./grid.js"
import { fakeTheme } from "./fakes.js"

const input = (width: number, height: number, overrides: Partial<CardInput> = {}): CardInput => ({
  size: { width, height },
  palette: defaultPalette,
  title: "Fix the flaky test",
  directory: "/home/shane/work/app",
  home: "/home/shane",
  version: "2.2.4",
  napped: NAPPED,
  ...overrides,
})

const screen = (width: number, height: number, overrides: Partial<CardInput> = {}) =>
  playCard(napCard(input(width, height, overrides)), width, height)

const rows = (grid: ReturnType<typeof playCard>) => grid.cells.map((_, row) => grid.text(row))

const MESSAGE = "Napping to save memory. Press any key or click to wake."
const DETAIL = "Sessions keep running in the background."
const NAPPED = "Napped Tue 10:13 PM"
const MOON = "███    ·      ·       z"
const has = (grid: ReturnType<typeof playCard>, text: string) => rows(grid).some(row => row.includes(text))

describe("napCard", () => {
  it("writes exactly these escapes on a small terminal", () => {
    const card = napCard(input(42, 11, { title: "Fix", directory: "/work/app", home: "/home/x" }))
    expect(card).toBe(
      "\x1b[?7l\x1b[0;48;2;10;10;10m\x1b[2J" +
      "\x1b[3;21H\x1b[0;1;38;2;238;238;238;48;2;10;10;10mFix" +
      "\x1b[4;18H\x1b[0;38;2;128;128;128;48;2;10;10;10m/work/app" +
      `\x1b[5;13H${NAPPED}` +
      "\x1b[7;11HNapping to save memory." +
      "\x1b[8;7HPress any key or click to wake." +
      `\x1b[9;2H${DETAIL}` +
      "\x1b[0m\x1b[?25l",
    )
  })

  describe("layout at 120 by 36", () => {
    const grid = screen(120, 36)

    it("centres the moon and stars from row 9, muted stars and the moon in the text colour", () => {
      expect(grid.text(8).trim()).toBe("·   + *    ·      *      ·     +     ·      *  ·  +")
      expect(grid.text(11)).toContain(MOON)
      expect(grid.text(13).trim()).toBe("*     ·           ▀▀██▄▄     ·      z   ·   *")
      expect(grid.text(7)).toBe("")
      const moon = grid.text(11).indexOf("███")
      expect(grid.cells[11][moon].fg).toBe("238,238,238")
      expect(grid.cells[11][grid.text(11).indexOf("·")].fg).toBe("128,128,128")
    })

    it("centres the logo four rows tall from row 16, below a blank row", () => {
      expect(grid.text(14)).toBe("")
      expect(rows(grid).slice(15, 19).map(row => row.trimEnd())).toEqual([
        `${" ".repeat(74)}▄`,
        `${" ".repeat(41)}█▀▀█ █▀▀█ █▀▀█ █▀▀▄ █▀▀▀ █▀▀█ █▀▀█ █▀▀█`,
        `${" ".repeat(41)}█  █ █  █ █▀▀▀ █  █ █    █  █ █  █ █▀▀▀`,
        `${" ".repeat(41)}▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀`,
      ])
    })

    it("centres the session title in bold under the logo, then the directory, when it napped and the message, muted", () => {
      expect(grid.text(19)).toBe("")
      expect(grid.text(20)).toBe(`${" ".repeat(51)}Fix the flaky test`)
      expect(grid.cells[20][51]).toMatchObject({ fg: "238,238,238", bold: true })
      expect(grid.text(21)).toBe(`${" ".repeat(55)}~/work/app`)
      expect(grid.text(22)).toBe(`${" ".repeat(51)}${NAPPED}`)
      expect(grid.text(23)).toBe("")
      expect(grid.text(24)).toBe(`${" ".repeat(33)}${MESSAGE}`)
      expect(grid.text(25)).toBe(`${" ".repeat(40)}${DETAIL}`)
      for (const row of [21, 22, 24, 25]) expect(grid.cells[row].find(cell => cell.char !== " ")?.fg).toBe("128,128,128")
    })

    it("shows the version at the bottom right and nothing else", () => {
      expect(grid.text(34)).toBe(`${" ".repeat(113)}2.2.4`)
      expect(rows(grid).filter(Boolean)).toHaveLength(16)
    })

    it("hides the cursor and turns autowrap off", () => {
      expect(grid.cursorVisible).toBe(false)
      expect(grid.autowrap).toBe(false)
    })

    it("keeps the theme's background everywhere that nothing is drawn", () => {
      expect(grid.cells[0][0].bg).toBe("10,10,10")
      expect(grid.cells[35][119].bg).toBe("10,10,10")
    })
  })

  describe("the logo as OpenCode's logo component draws it", () => {
    const grid = screen(120, 36)

    it("draws the left half muted and plain and the right half bold", () => {
      expect(grid.cells[16][41]).toMatchObject({ char: "█", fg: "128,128,128", bold: false })
      expect(grid.cells[16][61]).toMatchObject({ char: "█", fg: "238,238,238", bold: true })
    })

    it("tints the shadow a quarter of the way from the background to each half's colour", () => {
      // 10 + (128 - 10) / 4 = 39.5 and 10 + (238 - 10) / 4 = 67.
      expect(grid.cells[17][42]).toMatchObject({ char: " ", bg: "40,40,40" })
      expect(grid.cells[17][62]).toMatchObject({ char: " ", bg: "67,67,67", bold: true })
      // `^` is a half block in the text colour on the shadow.
      expect(grid.cells[17][77]).toMatchObject({ char: "▀", fg: "238,238,238", bg: "67,67,67" })
      // `~` is a half block in the shadow colour on the plain background.
      expect(grid.cells[18][57]).toMatchObject({ char: "▀", fg: "40,40,40", bg: "10,10,10" })
    })
  })

  describe("breakpoints", () => {
    const logoOf = (grid: ReturnType<typeof playCard>, count: number) => {
      const lines = rows(grid)
      return lines.slice(lines.findIndex(row => row.includes("█▀▀█")) - 1, lines.length).slice(0, count).map(row => row.trim())
    }

    it("leaves out the logo first, then the moon, on a shorter screen", () => {
      const at = (height: number) => [has(screen(80, height), MOON), has(screen(80, height), "█▀▀█"), has(screen(80, height), NAPPED)]
      expect(at(24)).toEqual([true, true, true])
      expect(at(21)).toEqual([true, true, true])
      expect(at(20)).toEqual([true, false, true])
      expect(at(13)).toEqual([true, false, true])
      expect(at(12)).toEqual([false, false, true])
      expect(at(6)).toEqual([false, false, true])
      expect(napCard(input(80, 5))).toBe(plainCard("Fix the flaky test", NAPPED, { width: 80, height: 5 }))
    })

    it("needs a row less without a session title", () => {
      expect(rows(screen(80, 5, { title: undefined })).join("\n")).toContain(NAPPED)
    })

    it("stacks the halves and splits the message below 44 columns", () => {
      const grid = screen(43, 24)
      expect(logoOf(grid, 8)).toEqual([
        "", "█▀▀█ █▀▀█ █▀▀█ █▀▀▄", "█  █ █  █ █▀▀▀ █  █", "▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀▀▀▀",
        "▄", "█▀▀▀ █▀▀█ █▀▀█ █▀▀█", "█    █  █ █  █ █▀▀▀", "▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀",
      ])
      expect(has(grid, MOON)).toBe(true)
      expect(rows(grid).map(row => row.trim())).toEqual(expect.arrayContaining(["Napping to save memory.", "Press any key or click to wake.", DETAIL]))
    })

    it("shows the version only from 64 columns and 14 rows", () => {
      expect(rows(screen(64, 24)).join("\n")).toContain("2.2.4")
      expect(rows(screen(63, 24)).join("\n")).not.toContain("2.2.4")
      expect(rows(screen(120, 13)).join("\n")).not.toContain("2.2.4")
    })

    it("centres what fits in the rows above the footer", () => {
      expect(rows(screen(80, 24)).findIndex(row => row.includes(MOON))).toBe(5)
      expect(rows(screen(80, 12)).findIndex(row => row.includes("Fix the flaky test"))).toBe(3)
    })
  })

  describe("theme", () => {
    it("takes its colours from the live theme tokens", () => {
      const theme = { ...fakeTheme(), background: { base: fromInts(20, 30, 40) } }
      const grid = screen(120, 36, { palette: readPalette(theme) })
      expect(grid.cells[0][0].bg).toBe("20,30,40")
      // 20 + (128 - 20) / 4 = 47.
      expect(grid.cells[17][42].bg).toBe("47,55,62")
    })

    it("leaves the terminal's own background alone when the theme's is transparent", () => {
      const transparent = { ...defaultPalette.background, a: 0 }
      const card = napCard(input(120, 36, { palette: { ...defaultPalette, background: transparent } }))
      expect(card.startsWith("\x1b[?7l\x1b[0m\x1b[2J")).toBe(true)
      expect(playCard(card, 120, 36).cells[0][0].bg).toBeUndefined()
    })
  })

  describe("untrusted text", () => {
    it("sends no control character or sequence of the title, directory or version", () => {
      const hostile = `a${"\x1b"}[2J${"\x1b"}]0;owned\x07\r\nb\x9b\x00`
      const card = napCard(input(120, 36, { title: hostile, directory: `/tmp/${hostile}`, version: hostile }))
      expect(controlCharacters(withoutSequences(card))).toEqual([])
      expect(withoutSequences(card)).toContain("a [2J ]0;owned b")
    })

    it("cuts a long directory to the screen, keeping its end", () => {
      const location = rows(screen(100, 36, { directory: `/${"d".repeat(200)}/app` })).find(row => row.includes("app")) ?? ""
      expect(location.trim().startsWith("…/app")).toBe(true)
      expect(location.length).toBeLessThanOrEqual(98)
    })

    it("cuts a long title to the screen", () => {
      const title = rows(screen(60, 36, { title: "t".repeat(100) })).find(row => row.includes("ttt")) ?? ""
      expect(title.trim()).toBe(`${"t".repeat(55)}…`)
    })

    it("shows nothing for a missing title, directory or version", () => {
      const grid = screen(120, 36, { title: undefined, directory: undefined, version: undefined })
      const text = rows(grid).map(row => row.trim())
      const logoEnd = text.lastIndexOf("▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀")
      expect(text.slice(logoEnd + 1, logoEnd + 6)).toEqual(["", NAPPED, "", MESSAGE, DETAIL])
      expect(grid.text(34)).toBe("")
    })
  })

  describe("fallback", () => {
    it("prints the plain text when the size is unknown or too small", () => {
      expect(napCard(input(120, 36, { size: undefined }))).toBe(plainCard("Fix the flaky test", NAPPED))
      expect(napCard(input(41, 36))).toBe(plainCard("Fix the flaky test", NAPPED, { width: 41, height: 36 }))
      expect(napCard(input(80, 4))).toBe(plainCard("Fix the flaky test", NAPPED, { width: 80, height: 4 }))
    })

    it("uses OpenCode's default theme when no palette could be read", () => {
      expect(napCard(input(80, 24, { palette: undefined }))).toBe(napCard(input(80, 24)))
    })
  })
})

describe("huge text", () => {
  const titles = { long: "a".repeat(150_000), marks: "e" + "\u0301".repeat(75_000) }
  for (const [name, title] of Object.entries(titles)) {
    it(`keeps the screen small with a ${name} title, narrow or wide`, () => {
      for (const [width, height] of [[40, 24], [42, 11], [80, 24], [200, 50]]) {
        const card = napCard(input(width, height, { title, directory: `/${title}`, version: title }))
        expect(Buffer.byteLength(card)).toBeLessThan(8 * 1024)
        expect(withoutSequences(card)).toContain(NAPPED)
      }
      expect(Buffer.byteLength(plainCard(title, NAPPED))).toBeLessThan(1024)
    })
  }

  it("keeps the home screen small with the longest title and path on a huge terminal", () => {
    const texts = { ascii: "a", cjk: "漢", emoji: "😀", marks: "\u0301" }
    for (const char of Object.values(texts)) {
      for (const [width, height] of [[200, 50], [1_000, 300], [8_000, 500]]) {
        const card = napCard(input(width, height, { title: char.repeat(10_000), directory: `/${char.repeat(10_000)}`, version: char.repeat(10_000) }))
        expect(withoutSequences(card)).toContain(NAPPED)
        expect(Buffer.byteLength(card)).toBeLessThan(16 * 1024)
      }
    }
  })
})

describe("plainCard", () => {
  it("cuts each line to a known width and keeps when it napped and how to wake on a short screen", () => {
    const at = (width: number, height: number, title = "Fix the flaky test") => {
      const card = plainCard(title, NAPPED, { width, height })
      // Autowrap off first, so a line drawn wider than counted cannot wrap.
      expect(card.startsWith("\x1b[?7l")).toBe(true)
      return card.slice("\x1b[?7l".length).split("\r\n")
    }
    expect(at(80, 5)).toEqual(["Fix the flaky test", NAPPED, MESSAGE])
    expect(at(31, 5)).toEqual(["Fix the flaky test", NAPPED, "Napping to save memory.", "Press any key or click to wake."])
    expect(at(31, 3)).toEqual([NAPPED, "Napping to save memory.", "Press any key or click to wake."])
    expect(at(31, 2)).toEqual([NAPPED, "Press any key or click to wake."])
    expect(at(31, 1)).toEqual(["Press any key or click to wake."])
    expect(at(12, 2)).toEqual(["Napped Tue…", "Press any k…"])
    expect(at(80, 3, "")).toEqual([NAPPED, MESSAGE])
  })

  it("is the title and when it napped, each on its own line, above the message", () => {
    expect(plainCard("Fix the flaky test", NAPPED)).toBe(`Fix the flaky test\r\n${NAPPED}\r\n${MESSAGE}\r\n`)
    expect(plainCard("", NAPPED)).toBe(`${NAPPED}\r\n${MESSAGE}\r\n`)
  })
})

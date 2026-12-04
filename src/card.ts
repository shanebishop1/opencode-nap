import { footerRows, versionPlacements } from "./card-footer.js"
import { lineWidth, logoLines } from "./card-logo.js"
import { sceneLines } from "./card-scene.js"
import { defaultPalette, type Palette } from "./palette.js"
import { NAP_DETAIL, NAP_MESSAGE } from "./message.js"
import { abbreviateHome, truncatePath } from "./path.js"
import { paint, type Placement, type Span } from "./screen.js"
import { screenPath, screenText, takeWidth, textWidth } from "./text.js"

export interface CardInput {
  size: { width: number; height: number } | undefined
  /** The live theme's colours, or undefined for OpenCode's default theme. */
  palette: Palette | undefined
  title: string | undefined
  directory: string | undefined
  home: string
  version: string | undefined
  /** When the window napped, from nappedAt. */
  napped: string
}

// The longest message line and its padding; narrower gets the plain text.
const MIN_WIDTH = 42
const MAX_VERSION_WIDTH = 16
const MAX_SKY_WIDTH = 120

/** Where Yoga puts a child of `inner` cells centred in a column that starts at `start`. */
const centered = (start: number, outer: number, inner: number): number => Math.round(start + (outer - inner) / 2)

/**
 * What a terminal too small for the home screen shows: the title, when it
 * napped and the message, a line each. On a known size each line is cut to
 * the width, and lines are left out, title first, so the time and how to wake
 * still fit. Autowrap is off while they print, so a line the terminal draws
 * wider than counted cannot wrap and scroll; the stub turns it back on.
 */
export function plainCard(title: string | undefined, napped: string, size?: { width: number; height: number }): string {
  const shownTitle = screenText(title)
  const when = screenText(napped)
  if (!size) return `${shownTitle ? `${shownTitle}\r\n` : ""}${when}\r\n${NAP_MESSAGE.join(" ")}\r\n`
  const joined = NAP_MESSAGE.join(" ")
  const [napping, wake] = NAP_MESSAGE
  // Least needed first.
  const lines = [shownTitle, ...(textWidth(joined) <= size.width ? [joined] : [napping, wake])]
  lines.splice(1, 0, when)
  const kept = lines.filter(Boolean)
  for (const drop of [shownTitle, napping, when]) {
    if (kept.length <= size.height) break
    const at = kept.indexOf(drop)
    if (drop && at >= 0) kept.splice(at, 1)
  }
  return `\x1b[?7l${kept.slice(-Math.max(1, size.height)).map(line => takeWidth(line, size.width)).join("\r\n")}`
}

// The moon and stars, OpenCode's logo, then the session, when it napped and
// the nap message, centred with a blank row between each part. A screen too
// short for all of it loses the logo first, then the moon.
function homeCard(input: CardInput, palette: Palette): string | undefined {
  if (!input.size || input.size.width < MIN_WIDTH) return undefined
  const { width, height } = input.size
  const inset = width < 44 ? 1 : 2
  const contentWidth = width - 2 * inset
  // The message takes one line where it fits and two where it does not.
  const joined = NAP_MESSAGE.join(" ")
  const message = textWidth(joined) <= contentWidth ? [joined, NAP_DETAIL] : [...NAP_MESSAGE, NAP_DETAIL]
  const title = takeWidth(screenText(input.title), contentWidth)
  const directory = truncatePath(abbreviateHome(screenPath(input.directory), input.home), contentWidth)
  const muted = (text: string): Span[] => [{ text: takeWidth(text, contentWidth), style: { fg: palette.muted } }]
  const text: Span[][] = [
    ...(title ? [[{ text: title, style: { fg: palette.text, bold: true } }]] : []),
    ...(directory ? [muted(directory)] : []),
    muted(screenText(input.napped)),
    [],
    ...message.map(muted),
  ]
  // The stars spread as wide as the text, up to a point, so a long path on a
  // very wide terminal cannot make the screen large.
  const scene = sceneLines(palette, Math.min(MAX_SKY_WIDTH, Math.max(...text.map(lineWidth))))
  const logo = logoLines(width, height, palette)
  const room = height - footerRows(width, height)
  for (const art of [[scene, logo], [scene], []]) {
    const blocks = [...art.filter(block => block.length > 0), text]
    const rows = blocks.reduce((sum, block) => sum + block.length + 1, -1)
    if (rows > room) continue
    const placements: Placement[] = []
    let row = Math.round((room - rows) / 2)
    for (const block of blocks) {
      // The art is centred as a whole, the text line by line.
      const blockWidth = Math.max(...block.map(lineWidth))
      for (const spans of block) {
        const used = block === text ? lineWidth(spans) : blockWidth
        if (spans.length > 0) placements.push({ row, col: centered(inset, contentWidth, used), spans })
        row++
      }
      row++
    }
    placements.push(...versionPlacements(width, height, takeWidth(screenText(input.version), MAX_VERSION_WIDTH), palette))
    return paint(placements, palette.background)
  }
  return undefined
}

/** The nap screen as one string for the stub to print, built from the terminal size and theme at nap time. */
export function napCard(input: CardInput): string {
  return homeCard(input, input.palette ?? defaultPalette) ?? plainCard(input.title, input.napped, input.size)
}

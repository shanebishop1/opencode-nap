import type { Palette } from "./palette.js"
import type { Span } from "./screen.js"
import { textWidth } from "./text.js"

// A crescent moon among stars, with z's rising from it. Half blocks are square pixels.
const SCENE = [
  " ·      *      ·     +     ·   ",
  "       ▄▄██▀▀      ·     ·    Z",
  " ·    ▄██ ·     +     *      · ",
  "      ███    ·      ·       z  ",
  "*     ▀██  *      ·     +      ",
  "       ▀▀██▄▄     ·      z   · ",
]
const STARS = /^[·*+]$/u

const SCENE_WIDTH = textWidth(SCENE[0])

// The sky beside the scene has one star in each run of SPACING cells, at a
// spot picked by a fixed hash, so no two touch and every nap shows the same sky.
const STAR_CHARS = ["·", "·", "·", "*", "+"]
const SPACING = 4
function star(row: number, col: number): string {
  const hash = (cell: number) => {
    const mixed = Math.imul(row + 1, 0x9e3779b1) ^ Math.imul(cell + 1, 0x85ebca6b)
    return Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d) >>> 0
  }
  // Rows are staggered so the runs do not line up in columns.
  const shifted = col + row * 3
  const run = Math.floor(shifted / SPACING)
  const chosen = hash(run)
  // About one run in six is left dark.
  if (chosen % 6 === 0 || shifted % SPACING !== (chosen >>> 4) % (SPACING - 1)) return " "
  return STAR_CHARS[(chosen >>> 8) % STAR_CHARS.length]
}
// Blank cells kept between the scene and the stars beside it.
const STAR_GAP = 2

/** The scene centred in `width` cells with stars out to its edges: stars muted, the moon and the z's in the text colour. */
export function sceneLines(palette: Palette, width: number): Span[][] {
  const left = Math.max(0, Math.floor((width - SCENE_WIDTH) / 2))
  const right = Math.max(0, width - SCENE_WIDTH - left)
  const sky = (row: number, from: number, length: number) =>
    Array.from({ length }, (_, index) => {
      const col = from + index
      return col >= left - STAR_GAP && col < left + SCENE_WIDTH + STAR_GAP ? " " : star(row, col)
    }).join("")
  return SCENE.map((scene, row) => {
    const spans: Span[] = []
    for (const char of sky(row, 0, left) + scene + sky(row, left + SCENE_WIDTH, right)) {
      const fg = char === " " ? undefined : STARS.test(char) ? palette.muted : palette.text
      const last = spans[spans.length - 1]
      if (last && (char === " " || last.style?.fg === fg)) last.text += char
      else spans.push({ text: char, style: { fg } })
    }
    return spans
  })
}

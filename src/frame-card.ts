import { lineWidth } from "./card-logo.js"
import { sceneLines } from "./card-scene.js"
import { channel, tint, type Color } from "./color.js"
import type { Frame } from "./frame.js"
import { NAP_DETAIL, NAP_MESSAGE } from "./message.js"
import type { Palette } from "./palette.js"
import { paint, type Placement, type Span, type Style } from "./screen.js"
import { replaceControls, sanitizeText, takeWidth, textWidth } from "./text.js"

// How far each colour of the frame moves toward the theme's background.
const DIM = { fg: 0.6, bg: 0.4 }
// How far the dialog's background moves from the theme's background toward its text.
const DIALOG_LIFT = 0.08
/**
 * The largest screen the stub is handed, in bytes. It goes in one environment
 * variable, and Linux takes at most 128 KiB per variable; a bigger frame gets
 * the home card.
 */
export const FRAME_CARD_BUDGET = 96 * 1024

const HEADING = "OpenCode is sleeping"
const PAD_X = 4
const PAD_Y = 1
// Cells kept clear of the dialog at each side of the screen.
const MARGIN = 2

export interface FrameCardInput {
  title: string | undefined
  /** When the window napped, from nappedAt. */
  napped: string
}

export type FrameCardResult = { ok: true; card: string } | { ok: false; reason: string }

const same = (a: Color, b: Color): boolean =>
  channel(a.r) === channel(b.r) && channel(a.g) === channel(b.g) && channel(a.b) === channel(b.b)

/** The frame's cells, dimmed, as placements. Blank runs on the theme's background are left to the fill. */
function framePlacements(frame: Frame, palette: Palette): Placement[] {
  const base = palette.background
  const placements: Placement[] = []
  frame.forEach((spans, row) => {
    let col = 0
    for (const span of spans) {
      const at = col
      col += span.width
      const bg = span.bg.a > 0 ? tint(span.bg, base, DIM.bg) : undefined
      const plain = !bg || same(bg, base)
      const text = replaceControls(plain ? span.text.trimEnd() : span.text)
      if (!text) continue
      const style: Style = { fg: tint(span.fg, base, DIM.fg), bold: span.bold }
      if (bg) style.bg = bg
      // Each span starts at its own cell, so one the terminal draws at another
      // width than OpenTUI counted cannot shift the spans after it.
      placements.push({ row, col: at, spans: [{ text, style }] })
    }
  })
  return placements
}

// The dialog's lines: the scene where it fits, as wide as the text, then the
// heading, the session, when it napped and the message.
function dialogLines(room: number, palette: Palette, input: FrameCardInput, withScene: boolean): Span[][] {
  const joined = NAP_MESSAGE.join(" ")
  const message = textWidth(joined) <= room ? [joined, NAP_DETAIL] : [...NAP_MESSAGE, NAP_DETAIL]
  const title = takeWidth(sanitizeText(input.title), room)
  const napped = takeWidth(sanitizeText(input.napped), room)
  const width = Math.max(textWidth(HEADING), textWidth(title), textWidth(napped), ...message.map(textWidth))
  return [
    ...(withScene ? [...sceneLines(palette, width), []] : []),
    [{ text: HEADING, style: { fg: palette.text, bold: true } }],
    ...(title ? [[{ text: title, style: { fg: palette.text } }]] : []),
    [{ text: napped, style: { fg: palette.muted } }],
    [],
    ...message.map(text => [{ text, style: { fg: palette.muted } }]),
  ]
}

/**
 * The dialog, centred near the top so it covers little of the frame, on a
 * background lifted a little from the theme's. The scene is left out when it
 * does not fit; undefined when the rest does not either.
 */
function dialogPlacements(width: number, height: number, palette: Palette, input: FrameCardInput): Placement[] | undefined {
  const room = width - 2 * MARGIN - 2 * PAD_X
  const bg = tint(palette.background, palette.text, DIALOG_LIFT)
  for (const withScene of [true, false]) {
    const lines = dialogLines(room, palette, input, withScene)
    const inner = Math.max(...lines.map(lineWidth))
    const boxWidth = inner + 2 * PAD_X
    const boxHeight = lines.length + 2 * PAD_Y
    if (inner > room || boxHeight > height) continue
    const left = Math.floor((width - boxWidth) / 2)
    // One row down from the top, or flush with it when the screen has no row to spare.
    const top = Math.min(1, height - boxHeight)
    return Array.from({ length: boxHeight }, (_, index) => {
      const spans = lines[index - PAD_Y] ?? []
      const used = lineWidth(spans)
      const offset = Math.floor((inner - used) / 2)
      return {
        row: top + index,
        col: left,
        spans: [
          { text: " ".repeat(PAD_X + offset), style: { bg } },
          ...spans.map(span => ({ text: span.text, style: { bg, ...span.style } })),
          { text: " ".repeat(PAD_X + inner - offset - used), style: { bg } },
        ],
      }
    })
  }
  return undefined
}

/**
 * The nap screen from the TUI's last frame: the frame dimmed toward the
 * theme's background with the nap dialog near its top. Refused on a
 * transparent theme, whose real background is the terminal's and unknown,
 * when the dialog does not fit, or when the screen is over the budget.
 */
export function frameCard(frame: Frame, palette: Palette, input: FrameCardInput): FrameCardResult {
  if (palette.background.a === 0) return { ok: false, reason: "transparent theme background" }
  const height = frame.length
  const width = frame[0]?.reduce((sum, span) => sum + span.width, 0) ?? 0
  const dialog = dialogPlacements(width, height, palette, input)
  if (!dialog) return { ok: false, reason: "no room for the dialog" }
  const card = paint([...framePlacements(frame, palette), ...dialog], palette.background)
  return Buffer.byteLength(card) <= FRAME_CARD_BUDGET ? { ok: true, card } : { ok: false, reason: "over the size budget" }
}

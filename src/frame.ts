import { readColor, type Color } from "./color.js"
import { isObject, read } from "./read.js"

/** A run of cells in one style, as OpenTUI's renderer last drew it. */
export interface FrameSpan {
  text: string
  /** Cells it covers, which can differ from its character count (wide and combined characters). */
  width: number
  fg: Color
  bg: Color
  bold: boolean
}

/** The screen as rows of spans, each row exactly the terminal's width. */
export type Frame = FrameSpan[][]

// OpenTUI's TextAttributes.BOLD.
const BOLD = 1

function readSpan(span: unknown): FrameSpan | undefined {
  if (!isObject(span)) return undefined
  const { text, width, attributes } = span
  const fg = readColor(span.fg)
  const bg = readColor(span.bg)
  if (typeof text !== "string" || !Number.isInteger(width) || (width as number) < 0 || !fg || !bg) return undefined
  return { text, width: width as number, fg, bg, bold: typeof attributes === "number" && (attributes & BOLD) !== 0 }
}

export type FrameResult = { ok: true; frame: Frame } | { ok: false; reason: string }

// Reading the frame walks every cell, and no screen past about 300 by 100
// fits the card's budget, so a bigger one is refused before it is read.
const MAX_CELLS = 30_000

/**
 * Reads the frame the renderer last drew. Refused, with the reason, when the
 * renderer has no readable frame or it is not the terminal's size, so a stale
 * or partial frame is never shown.
 */
export function captureFrame(renderer: unknown, size: { width: number; height: number } | undefined): FrameResult {
  const refuse = (reason: string): FrameResult => ({ ok: false, reason })
  try {
    if (!size) return refuse("unknown terminal size")
    if (size.width * size.height > MAX_CELLS) return refuse("screen too large")
    const buffer = read(renderer, "currentRenderBuffer")
    if (!isObject(buffer) || typeof buffer.getSpanLines !== "function") return refuse("missing renderer.currentRenderBuffer.getSpanLines")
    if (buffer.width !== size.width || buffer.height !== size.height) return refuse("frame not the terminal's size")
    const lines: unknown = buffer.getSpanLines()
    if (!Array.isArray(lines) || lines.length !== size.height) return refuse("frame not the terminal's size")
    const frame: Frame = []
    for (const line of lines) {
      const spans = isObject(line) && Array.isArray(line.spans) ? line.spans.map(readSpan) : [undefined]
      if (spans.some(span => !span)) return refuse("unreadable frame")
      const row = spans as FrameSpan[]
      if (row.reduce((sum, span) => sum + span.width, 0) !== size.width) return refuse("frame not the terminal's size")
      frame.push(row)
    }
    return { ok: true, frame }
  } catch {
    return refuse("reading the frame failed")
  }
}

import { napCard, plainCard } from "./card.js"
import { captureFrame } from "./frame.js"
import { frameCard, type FrameCardInput, type FrameCardResult } from "./frame-card.js"
import type { Log } from "./log.js"
import { localeFromEnv, nappedAt } from "./message.js"
import { readPalette, type Palette } from "./palette.js"
import type { SessionFacts } from "./park.js"
import type { NapProcess } from "./process.js"
import { read } from "./read.js"

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

interface HostCardOptions {
  /** Whether to try the TUI's last screen, dimmed under the nap dialog. */
  showLastScreen: boolean
  log: Log
}

function lastScreen(context: unknown, size: ReturnType<NapProcess["terminalSize"]>, palette: Palette | undefined, input: FrameCardInput): FrameCardResult {
  // Decided before the frame is read: the frame is dimmed toward the theme's
  // background, so it needs a theme that says what that background is.
  if (!palette) return { ok: false, reason: "unreadable theme" }
  if (palette.background.a === 0) return { ok: false, reason: "transparent theme background" }
  try {
    const frame = captureFrame(read(context, "renderer"), size)
    return frame.ok ? frameCard(frame.frame, palette, input) : frame
  } catch {
    return { ok: false, reason: "building the screen failed" }
  }
}

/**
 * The nap screens for this window, to try in order, from the live theme and
 * the terminal's current size. The home card always comes last; with
 * showLastScreen, the TUI's last screen comes before it when it can be shown.
 * Anything unreadable falls back, so a card never stops a nap.
 */
export function hostCards(context: unknown, proc: NapProcess, session: SessionFacts, options: HostCardOptions): string[] {
  const title = text(session.title)
  const napped = nappedAt(proc.now(), localeFromEnv(proc.env()))
  try {
    const size = proc.terminalSize()
    const palette = readPalette(read(context, "theme"))
    const home = napCard({
      size,
      palette,
      title,
      directory: text(session.directory) ?? proc.start.cwd,
      home: proc.home,
      version: text(read(context, "app.version")),
      napped,
    })
    if (!options.showLastScreen) return [home]
    const last = lastScreen(context, size, palette, { title, napped })
    if (last.ok) return [last.card, home]
    options.log.once(`last screen not shown: ${last.reason}`)
    return [home]
  } catch {
    return [plainCard(title, napped)]
  }
}

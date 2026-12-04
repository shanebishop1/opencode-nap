// C0, DEL and C1 are all single UTF-16 units, so a plain regex finds them.
// eslint-disable-next-line no-control-regex -- these are the characters it removes.
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g

/** Turns C0, DEL and C1 characters (including ESC) into spaces. */
export const replaceControls = (text: string): string => text.replace(CONTROLS, " ")

// Control characters become spaces, then runs of spaces collapse, so text can
// never send a terminal sequence.
export function sanitizeText(text: string | undefined): string {
  return replaceControls(text ?? "")
    .replace(/ {2,}/g, " ")
    .trim()
}

/** The start of `text` within `max` UTF-8 bytes, cut between code points and ending in an ellipsis. */
export function capBytes(text: string, max: number): string {
  if (Buffer.byteLength(text) <= max) return text
  // No room for the ellipsis.
  if (max < 3) return ""
  let bytes = 0
  let end = 0
  for (const char of text) {
    const size = Buffer.byteLength(char)
    // Three bytes are kept for the ellipsis.
    if (bytes + size > max - 3) break
    bytes += size
    end += char.length
  }
  return `${text.slice(0, end)}…`
}

// Text shown on a nap screen is cut to this many bytes before it is laid
// out, as an invisible character takes no cells but still takes bytes.
const MAX_TEXT_BYTES = 512
// A path can be long, but no longer than this.
const MAX_PATH_BYTES = 4096

/** Text from the session or OpenCode, bounded and made safe for a nap screen. */
export const screenText = (text: string | undefined): string => sanitizeText(capBytes(text ?? "", MAX_TEXT_BYTES))

/** A path for a nap screen, bounded and made safe. */
export const screenPath = (text: string | undefined): string => sanitizeText(capBytes(text ?? "", MAX_PATH_BYTES))

// Combining marks and format characters such as the zero width joiner.
const ZERO_WIDTH = /^[\p{M}\p{Cf}]$/u
const DOUBLE_WIDTH = /^(?:\p{Extended_Pictographic}|[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦\u{20000}-\u{3fffd}])$/u

// A cautious count of terminal cells: when unsure it counts too many.
const charWidth = (char: string): number => (ZERO_WIDTH.test(char) ? 0 : DOUBLE_WIDTH.test(char) ? 2 : 1)

export const textWidth = (text: string): number => Array.from(text).reduce((sum, char) => sum + charWidth(char), 0)

/** The start of `text` that fits in `max` cells, ending in an ellipsis when cut. */
export function takeWidth(text: string, max: number): string {
  if (textWidth(text) <= max) return text
  let kept = ""
  for (const char of text) {
    if (textWidth(kept + char) > max - 1) break
    kept += char
  }
  return max < 1 ? "" : `${kept.trimEnd()}…`
}

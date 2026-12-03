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

import { isObject, read } from "./read.js"
import { replaceControls } from "./text.js"

// OpenTUI refuses a title that does not fit a 4096-byte packet with its OSC framing.
const MAX_TITLE_BYTES = 4091

const fits = (title: string): boolean => Buffer.byteLength(title) <= MAX_TITLE_BYTES

/**
 * Reports each title the renderer sets, since OpenTUI cannot read one back.
 * The cleanup stops the reports, and restores the setter unless another
 * plugin has wrapped it since.
 */
export function watchTerminalTitle(renderer: unknown, onTitle: (title: string) => void): (() => void) | undefined {
  if (!isObject(renderer)) return
  try {
    const original = renderer.setTerminalTitle
    if (typeof original !== "function") return
    const own = Object.getOwnPropertyDescriptor(renderer, "setTerminalTitle")
    let report: ((title: string) => void) | undefined = onTitle
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const result = Reflect.apply(original, this, args)
      const title = args[0]
      if (report && this === renderer && typeof title === "string" && fits(title)) report(title)
      return result
    }
    renderer.setTerminalTitle = wrapped
    return () => {
      // First, so a wrapper stacked on top of this one stops reporting too.
      report = undefined
      if (renderer.setTerminalTitle !== wrapped) return
      if (own) Object.defineProperty(renderer, "setTerminalTitle", own)
      else delete renderer.setTerminalTitle
    }
  } catch {
    // A renderer without a writable setter can still nap.
    return undefined
  }
}

type TitleSetting = "enabled" | "disabled" | "unknown"

/**
 * OpenCode's terminal title setting. The plugin context has no TUI config,
 * but the toggle command's title says which way it would switch. The command
 * is listed only where it can run, so it may be missing.
 */
export function terminalTitleSetting(context: unknown): TitleSetting {
  try {
    const keymap = read(context, "keymap")
    if (!isObject(keymap) || typeof keymap.commands !== "function") return "unknown"
    const list: unknown = keymap.commands()
    if (!Array.isArray(list)) return "unknown"
    const toggle = read(list.find(command => (read(command, "id") ?? read(command, "name")) === "terminal.title.toggle"), "title")
    if (toggle === "Disable terminal title") return "enabled"
    if (toggle === "Enable terminal title") return "disabled"
    return "unknown"
  } catch {
    return "unknown"
  }
}

const DEFAULT_SESSION_TITLE = /^(New session|Child session) - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

// The text, cut to `max - 3` code points and an ellipsis when it has more
// than `max`, without splitting all of a long text into code points.
function firstChars(text: string, max: number): string {
  const chars: string[] = []
  for (const char of text) {
    if (chars.length === max) return chars.slice(0, max - 3).join("") + "…"
    chars.push(char)
  }
  return text
}

// A plugin route's name is not cut by OpenCode, but a title too long for
// OpenTUI would be dropped, so it is cut well within the limit.
const MAX_PLUGIN_NAME = 200

/**
 * OpenCode's title for a route, as its route title effect builds it, except
 * that titles are cut between code points rather than UTF-16 units.
 */
function routeTitle(route: unknown, sessionTitle: unknown): string {
  if (read(route, "type") === "plugin") {
    const name = read(route, "name")
    return typeof name === "string" && name ? `OC | ${firstChars(name, MAX_PLUGIN_NAME)}` : "OpenCode"
  }
  if (typeof sessionTitle !== "string" || !sessionTitle || DEFAULT_SESSION_TITLE.test(sessionTitle)) return "OpenCode"
  return `OC | ${firstChars(sessionTitle, 40)}`
}

export interface NapTitleInput {
  setting: TitleSetting
  /** The last title the renderer set, when one was seen. */
  live: string | undefined
  route: unknown
  sessionTitle: unknown
}

/**
 * The title the nap sets again, or an empty string for none. OpenCode sets
 * its first title before the plugin starts, so after a wake none is seen and
 * the route's title stands in, but only while titles are known to be on.
 */
export function napTitle(input: NapTitleInput): string {
  if (input.setting === "disabled") return ""
  const title = input.live ?? (input.setting === "enabled" ? routeTitle(input.route, input.sessionTitle) : "")
  const clean = replaceControls(title)
  return fits(clean) ? clean : ""
}

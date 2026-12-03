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

export type TitleSetting = "enabled" | "disabled" | "unknown"

/**
 * OpenCode's terminal title setting. The plugin context has no TUI config,
 * but the toggle command's title says which way it would switch. The command
 * is listed only where it can run, so it may be missing.
 */
export function terminalTitleSetting(context: unknown): TitleSetting {
  try {
    const commands: unknown = read(context, "keymap.commands")
    if (typeof commands !== "function") return "unknown"
    const list: unknown = commands()
    if (!Array.isArray(list)) return "unknown"
    const toggle = read(list.find(command => read(command, "id") === "terminal.title.toggle"), "title")
    if (toggle === "Disable terminal title") return "enabled"
    if (toggle === "Enable terminal title") return "disabled"
    return "unknown"
  } catch {
    return "unknown"
  }
}

const DEFAULT_SESSION_TITLE = /^(New session|Child session) - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/** OpenCode's title for a route, as its route title effect builds it. */
function routeTitle(route: unknown, sessionTitle: unknown): string {
  if (read(route, "type") === "plugin") {
    const name = read(route, "name")
    return typeof name === "string" && name ? `OC | ${name}` : "OpenCode"
  }
  if (typeof sessionTitle !== "string" || !sessionTitle || DEFAULT_SESSION_TITLE.test(sessionTitle)) return "OpenCode"
  const chars = Array.from(sessionTitle)
  return `OC | ${chars.length > 40 ? chars.slice(0, 37).join("") + "…" : sessionTitle}`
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

// What every nap screen says: the logo card, the frame's dialog and the plain line.
export const NAP_MESSAGE = ["Napping to save memory.", "Press any key or click to wake."]
export const NAP_DETAIL = "Sessions keep running in the background."

// POSIX locale modifiers that name a script, as BCP 47 script subtags.
const SCRIPTS = new Map([["latin", "Latn"], ["cyrillic", "Cyrl"]])

/**
 * The locale for times, from LC_ALL, LC_TIME or LANG as a BCP 47 tag, such as
 * de-DE for de_DE.UTF-8. Undefined for unset, C and POSIX, which mean the
 * default. OpenCode's runtime does not read these itself.
 */
export function localeFromEnv(env: NodeJS.ProcessEnv): string | undefined {
  const raw = env.LC_ALL || env.LC_TIME || env.LANG
  const name = raw?.replace(/[.@].*$/, "")
  if (!name || name === "C" || name === "POSIX") return undefined
  // A script modifier such as sr_RS@latin names the script; others are dropped.
  const script = SCRIPTS.get(raw?.match(/@([^.]*)/)?.[1] ?? "")
  const [language, ...rest] = name.split("_")
  return [language, ...(script ? [script] : []), ...rest].join("-")
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const twoDigits = (value: number): string => String(value).padStart(2, "0")

/**
 * When the window napped, in the given locale and time zone, such as
 * "Napped Thu 2:41 PM". The weekday tells a nap from yesterday apart.
 */
export function nappedAt(time: number, locale?: string, timeZone?: string): string {
  // A time outside what a Date can hold, such as NaN, has nothing to show.
  if (Number.isNaN(new Date(time).getTime())) return "Napped"
  for (const tag of [locale, undefined]) {
    try {
      const format = new Intl.DateTimeFormat(tag, { weekday: "short", hour: "numeric", minute: "2-digit", timeZone })
      return `Napped ${format.format(time)}`
    } catch {
      // A locale or time zone Intl refuses: try the default, then plain local time.
    }
  }
  const date = new Date(time)
  return `Napped ${WEEKDAYS[date.getDay()]} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
}

// What every nap screen says: the logo card, the frame's dialog and the plain line.
export const NAP_MESSAGE = ["Napping to save memory.", "Press any key or click to wake."]
export const NAP_DETAIL = "Sessions keep running in the background."

/**
 * When the window napped, in the user's locale and time zone, such as
 * "Napped Thu 2:41 PM". The weekday tells a nap from yesterday apart.
 */
export function nappedAt(time: number, locale?: string, timeZone?: string): string {
  try {
    const format = new Intl.DateTimeFormat(locale, { weekday: "short", hour: "numeric", minute: "2-digit", timeZone })
    return `Napped ${format.format(time)}`
  } catch {
    // An unusable locale or time zone still gets the local hour and minute.
    return `Napped ${new Date(time).toTimeString().slice(0, 5)}`
  }
}

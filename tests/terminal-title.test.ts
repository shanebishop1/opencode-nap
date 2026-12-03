import { describe, expect, it } from "bun:test"
import { napTitle, terminalTitleSetting, watchTerminalTitle, type NapTitleInput } from "../src/terminal-title.js"

const session = { type: "session", sessionID: "ses_a" }
const title = (input: Partial<NapTitleInput>) => napTitle({ setting: "enabled", live: undefined, route: session, sessionTitle: "Fix it", ...input })
const withToggle = (toggle: unknown) => ({ keymap: { commands: () => [{ id: "app.exit", title: "Exit" }, { id: "terminal.title.toggle", title: toggle }] } })

describe("terminalTitleSetting", () => {
  it("reads the setting from the toggle command's title", () => {
    expect(terminalTitleSetting(withToggle("Disable terminal title"))).toBe("enabled")
    expect(terminalTitleSetting(withToggle("Enable terminal title"))).toBe("disabled")
  })

  it("finds the toggle by name as well as id, and calls commands on the keymap", () => {
    expect(terminalTitleSetting({ keymap: { commands: () => [{ name: "terminal.title.toggle", title: "Disable terminal title" }] } })).toBe("enabled")
    const keymap = {
      list: [{ id: "terminal.title.toggle", title: "Enable terminal title" }],
      commands(this: { list: unknown[] }) { return this.list },
    }
    expect(terminalTitleSetting({ keymap })).toBe("disabled")
  })

  it("is unknown without a readable toggle", () => {
    expect(terminalTitleSetting(withToggle("Titel ausschalten"))).toBe("unknown")
    expect(terminalTitleSetting({ keymap: { commands: () => [{ id: "app.exit" }] } })).toBe("unknown")
    expect(terminalTitleSetting({ keymap: { commands: () => "x" } })).toBe("unknown")
    expect(terminalTitleSetting({ keymap: { commands: () => { throw new Error("gone") } } })).toBe("unknown")
    expect(terminalTitleSetting({})).toBe("unknown")
    expect(terminalTitleSetting(undefined)).toBe("unknown")
  })
})

describe("napTitle", () => {
  it("sets nothing while titles are off, whatever was seen", () => {
    expect(title({ setting: "disabled", live: "OC | Fix it" })).toBe("")
    expect(title({ setting: "disabled" })).toBe("")
  })

  it("keeps the title seen last, and an empty one means none", () => {
    expect(title({ live: "Custom" })).toBe("Custom")
    expect(title({ setting: "unknown", live: "Custom" })).toBe("Custom")
    expect(title({ live: "" })).toBe("")
  })

  it("stands in OpenCode's route title only when titles are known to be on", () => {
    expect(title({})).toBe("OC | Fix it")
    expect(title({ setting: "unknown" })).toBe("")
  })

  it("builds the route title the way OpenCode does", () => {
    for (const [sessionTitle, expected] of [
      [undefined, "OpenCode"],
      ["", "OpenCode"],
      ["New session - 2026-11-27T10:00:00.000Z", "OpenCode"],
      ["Child session - 2026-11-27T10:00:00.000Z", "OpenCode"],
      ["a".repeat(40), `OC | ${"a".repeat(40)}`],
      ["a".repeat(41), `OC | ${"a".repeat(37)}…`],
    ]) {
      expect(title({ sessionTitle })).toBe(expected!)
    }
    expect(title({ route: { type: "home" } })).toBe("OC | Fix it")
    expect(title({ route: { type: "plugin", id: "x", name: "Review" } })).toBe("OC | Review")
    expect(title({ route: { type: "plugin", id: "x" } })).toBe("OpenCode")
  })

  it("cuts a long session title between code points", () => {
    expect(title({ sessionTitle: "😀".repeat(40) })).toBe(`OC | ${"😀".repeat(40)}`)
    expect(title({ sessionTitle: "😀".repeat(41) })).toBe(`OC | ${"😀".repeat(37)}…`)
  })

  it("cuts a huge plugin name so the title still fits", () => {
    expect(title({ route: { type: "plugin", id: "x", name: "🧪".repeat(1_100) } })).toBe(`OC | ${"🧪".repeat(197)}…`)
  })

  it("turns control characters into spaces and drops a title OpenTUI would refuse", () => {
    expect(title({ live: "a\x1b]0;b\x07c\x9c" })).toBe("a ]0;b c ")
  })
})

describe("watchTerminalTitle", () => {
  const renderer = () => {
    const calls: string[] = []
    const target = { setTerminalTitle(title: string) { calls.push(title) } }
    return { target, calls }
  }

  it("reports titles set on the renderer and restores the setter on cleanup", () => {
    const { target, calls } = renderer()
    const seen: string[] = []
    const stop = watchTerminalTitle(target, title => seen.push(title))!
    target.setTerminalTitle("one")
    const detached = target.setTerminalTitle
    detached("not the renderer")
    expect(calls).toEqual(["one", "not the renderer"])
    expect(seen).toEqual(["one"])
    stop()
    expect(Object.hasOwn(target, "setTerminalTitle")).toBe(true)
    target.setTerminalTitle("after")
    expect(seen).toEqual(["one"])
  })

  it("puts a prototype setter back by removing its own copy", () => {
    class Renderer { setTerminalTitle() {} }
    const target = new Renderer()
    const stop = watchTerminalTitle(target, () => {})!
    expect(Object.hasOwn(target, "setTerminalTitle")).toBe(true)
    stop()
    expect(Object.hasOwn(target, "setTerminalTitle")).toBe(false)
  })

  it("does not keep a title over OpenTUI's limit", () => {
    const { target } = renderer()
    const seen: string[] = []
    watchTerminalTitle(target, title => seen.push(title))
    target.setTerminalTitle("é".repeat(2_045))
    target.setTerminalTitle("é".repeat(2_046))
    expect(seen.map(title => title.length)).toEqual([2_045])
  })

  it("keeps a wrapper added before it when cleaning up", () => {
    const { target, calls } = renderer()
    const original = target.setTerminalTitle
    const earlier = function (this: unknown, title: string) { calls.push("earlier"); original.call(this, title) }
    target.setTerminalTitle = earlier
    const seen: string[] = []
    const stop = watchTerminalTitle(target, title => seen.push(title))!
    stop()
    expect(target.setTerminalTitle).toBe(earlier)
    target.setTerminalTitle("x")
    expect(seen).toEqual([])
    expect(calls).toEqual(["earlier", "x"])
  })

  it("stops reporting under a wrapper added after it, and leaves that wrapper in place", () => {
    const { target, calls } = renderer()
    const seen: string[] = []
    const stop = watchTerminalTitle(target, title => seen.push(title))!
    const ours = target.setTerminalTitle
    const later = function (this: unknown, title: string) { calls.push("later"); ours.call(this, title) }
    target.setTerminalTitle = later
    target.setTerminalTitle("before")
    stop()
    target.setTerminalTitle("after")
    expect(target.setTerminalTitle).toBe(later)
    expect(seen).toEqual(["before"])
    expect(calls).toEqual(["later", "before", "later", "after"])
  })

  it("does nothing for a renderer without a setter", () => {
    expect(watchTerminalTitle({}, () => {})).toBeUndefined()
    expect(watchTerminalTitle(undefined, () => {})).toBeUndefined()
    expect(watchTerminalTitle(Object.freeze({ setTerminalTitle() {} }), () => {})).toBeUndefined()
  })
})

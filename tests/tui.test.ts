import { describe, expect, it } from "bun:test"
import type { GuardFacts } from "../src/guards.js"
import { napCard, plainCard } from "../src/card.js"
import { nappedAt } from "../src/message.js"
import { readPalette } from "../src/palette.js"
import { buildStubExec } from "../src/stub.js"
import { startNap } from "../src/tui.js"
import { withoutSequences } from "./grid.js"
import { fakeContext, fakeLog, fakeProcess, fakeTheme, settle, SERVER_URL, SESSION_ID } from "./fakes.js"

const IDLE_MS = 60_000
const options = { idleMinutes: IDLE_MS / 60_000 }

type Setup = {
  args?: string[]
  facts?: Partial<GuardFacts>
  options?: unknown
  edit?: (context: ReturnType<typeof fakeContext>) => void
}

async function start(setup: Setup = {}) {
  const fake = fakeProcess({ args: setup.args, facts: setup.facts })
  const context = fakeContext(fake.stdin)
  setup.edit?.(context)
  const log = fakeLog()
  const cleanup = startNap(context, "options" in setup ? setup.options : options, log, fake.proc)
  await settle()
  const listeners = () => context.renderer.count() + context.renderer.keyInput.count() + fake.stdin.count()
  return { fake, context, log, cleanup, listeners }
}

const messages = (log: ReturnType<typeof fakeLog>) => log.entries.map(entry => entry.message)
const cardOf = (fake: ReturnType<typeof fakeProcess>) => fake.execs[0].env.OPENCODE_NAP_CARD!
const titleOf = (fake: ReturnType<typeof fakeProcess>) => fake.execs[0].env.OPENCODE_NAP_TITLE

describe("startNap", () => {
  it("ac-idle-nap: execs the stub with the wake command line and the TUI's environment once idle", async () => {
    const { fake, log } = await start()
    expect(messages(log)).toEqual(["watching"])

    await fake.advance(IDLE_MS - 1_000)
    expect(fake.execs).toHaveLength(0)
    await fake.advance(6_000)

    expect(fake.execs).toHaveLength(1)
    const expected = buildStubExec({
      card: napCard({
        size: { width: 120, height: 36 },
        palette: readPalette(fakeTheme()),
        title: "Fix the flaky test",
        directory: "/work/project",
        home: "/home/shane",
        version: "2.2.4",
        napped: nappedAt(fake.now()),
      }),
      wakeOnFocus: false,
      opencodePath: "/opt/opencode/bin/opencode",
      args: ["--server", SERVER_URL, "-s", SESSION_ID],
    })
    expect(fake.execs[0]).toEqual({ file: "/bin/sh", argv: expected.argv, env: { PATH: "/usr/bin", OPENCODE_PASSWORD: "secret", ...expected.env } })
    expect(log.entries.find(entry => entry.message === "napping")?.detail).toEqual({
      rule: "idle",
      route: { type: "session", sessionID: SESSION_ID },
    })
  })

  it("ac-home-route: naps on a non-session route without -s or a title", async () => {
    const { fake } = await start({ edit: context => { context.route = { type: "home" } } })
    await fake.advance(IDLE_MS + 5_000)
    expect(fake.execs[0].argv.slice(4)).toEqual(["keys", "/opt/opencode/bin/opencode", "", "", "--server", SERVER_URL])
    const card = cardOf(fake)
    expect(withoutSequences(card)).toContain("Press any key or click to wake.")
    expect(withoutSequences(card)).toContain("/work/project")
  })

  describe("the nap card falls back instead of stopping the nap", () => {
    const napCardOf = async (setup: Setup) => {
      const { fake } = await start(setup)
      await fake.advance(IDLE_MS + 5_000)
      return cardOf(fake)
    }
    const white = { r: 1, g: 1, b: 1, a: 1 }
    const withFrame = (width: number, height: number, setup: Setup = {}): Setup => ({
      options: { ...options, showLastScreen: true },
      ...setup,
      edit: context => {
        const row = (text: string) => ({ spans: [{ text: text.padEnd(width), width, fg: white, bg: white, attributes: 0 }] })
        const lines = Array.from({ length: height }, (_, index) => row(index === 0 ? "last frame" : ""))
        Object.assign(context.renderer, { currentRenderBuffer: { width, height, getSpanLines: () => lines } })
        setup.edit?.(context)
      },
    })

    it("shows the home screen with the moon, the logo, the session and when it napped by default", async () => {
      const { fake } = await start()
      await fake.advance(IDLE_MS + 5_000)
      const card = withoutSequences(cardOf(fake))
      for (const text of ["▄▄██▀▀", "█▀▀█", "Fix the flaky test", "/work/project", nappedAt(fake.now()), "Press any key or click to wake."]) {
        expect(card).toContain(text)
      }
    })

    it("does not read the last frame unless showLastScreen is on", async () => {
      let read = false
      const { fake } = await start({ edit: context => {
        Object.assign(context.renderer, { currentRenderBuffer: { width: 120, height: 36, getSpanLines: () => { read = true; return [] } } })
      } })
      await fake.advance(IDLE_MS + 5_000)
      expect(read).toBe(false)
      expect(withoutSequences(cardOf(fake))).toContain("█▀▀█")
    })

    it("with showLastScreen, shows the TUI's last frame under the nap dialog, and keeps the home screen to retry", async () => {
      const { fake } = await start(withFrame(120, 36))
      fake.state.execveError = new Error("E2BIG")
      await fake.advance(IDLE_MS + 5_000)
      const [last, home] = fake.execs.map(exec => withoutSequences(exec.env.OPENCODE_NAP_CARD!))
      for (const text of ["last frame", "▄▄██▀▀", "Fix the flaky test", nappedAt(fake.now()), "Press any key or click to wake."]) {
        expect(last).toContain(text)
      }
      expect(home).not.toContain("last frame")
      expect(home).toContain("█▀▀█")
    })

    it("with showLastScreen, uses the home screen and says why when the frame cannot be shown", async () => {
      for (const [setup, reason] of [
        [withFrame(100, 36), "frame not the terminal's size"],
        [withFrame(120, 36, { edit: context => { context.theme = { ...fakeTheme(), background: { base: { ...white, a: 0 } } } } }), "transparent theme background"],
        [withFrame(120, 36, { edit: context => {
          Object.defineProperty(context.renderer, "currentRenderBuffer", { get: () => { throw new Error("gone") } })
        } }), "reading the frame failed"],
      ] as const) {
        const { fake, log } = await start(setup)
        await fake.advance(IDLE_MS + 5_000)
        expect(fake.execs).toHaveLength(1)
        const card = withoutSequences(cardOf(fake))
        expect(card).not.toContain("last frame")
        expect(card).toContain("Press any key or click to wake.")
        expect(messages(log)).toContain(`last screen not shown: ${reason}`)
      }
    })

    it("with showLastScreen, never reads the frame on a transparent or unreadable theme", async () => {
      for (const [theme, reason] of [
        [{ ...fakeTheme(), background: { base: { ...white, a: 0 } } }, "transparent theme background"],
        [undefined, "unreadable theme"],
      ] as const) {
        let read = false
        const { fake, log } = await start({ options: { ...options, showLastScreen: true }, edit: context => {
          context.theme = theme
          Object.assign(context.renderer, { currentRenderBuffer: { width: 120, height: 36, getSpanLines: () => { read = true; return [] } } })
        } })
        await fake.advance(IDLE_MS + 5_000)
        expect(read).toBe(false)
        expect(withoutSequences(cardOf(fake))).toContain("█▀▀█")
        expect(messages(log)).toContain(`last screen not shown: ${reason}`)
      }
    })

    it("with showLastScreen, still uses the home screen when drawing the frame throws", async () => {
      // Rows whose spans cannot be walked, which only drawing the frame does.
      class Unwalkable<T> extends Array<T> {
        [Symbol.iterator](): ArrayIterator<T> { throw new Error("gone") }
      }
      const { fake, log } = await start(withFrame(120, 36, { edit: context => {
        const span = { text: " ".repeat(120), width: 120, fg: white, bg: white, attributes: 0 }
        const lines = Array.from({ length: 36 }, () => ({ spans: Unwalkable.from([span]) }))
        Object.assign(context.renderer, { currentRenderBuffer: { width: 120, height: 36, getSpanLines: () => lines } })
      } }))
      await fake.advance(IDLE_MS + 5_000)
      expect(fake.execs).toHaveLength(1)
      expect(withoutSequences(cardOf(fake))).toContain("█▀▀█")
      expect(messages(log)).toContain("last screen not shown: building the screen failed")
    })

    it("says when it napped in the locale LC_ALL, LC_TIME or LANG names", async () => {
      const { fake } = await start()
      const env = fake.proc.env
      fake.proc.env = () => ({ ...env(), LANG: "de_DE.UTF-8" })
      await fake.advance(IDLE_MS + 5_000)
      expect(withoutSequences(cardOf(fake))).toContain(nappedAt(fake.now(), "de-DE"))
      expect(nappedAt(fake.now(), "de-DE")).not.toBe(nappedAt(fake.now(), "en-US"))
    })

    it("uses OpenCode's default colours when the theme cannot be read", async () => {
      const card = await napCardOf({ edit: context => { context.theme = undefined } })
      expect(card).toContain(";48;2;10;10;10m")
      expect(withoutSequences(card)).toContain("Press any key or click to wake.")
    })

    it("uses the plain text when the terminal size is unknown", async () => {
      const { fake } = await start()
      fake.state.size = undefined
      await fake.advance(IDLE_MS + 5_000)
      expect(cardOf(fake)).toBe(plainCard("Fix the flaky test", nappedAt(fake.now())))
    })

    it("uses the plain text when reading the host throws", async () => {
      const { fake } = await start({ edit: context => { Object.defineProperty(context, "app", { get: () => { throw new Error("gone") } }) } })
      await fake.advance(IDLE_MS + 5_000)
      expect(cardOf(fake)).toBe(plainCard("Fix the flaky test", nappedAt(fake.now())))
    })
  })

  describe("the terminal title", () => {
    const withSetter = (setting?: "Enable terminal title" | "Disable terminal title") => (context: ReturnType<typeof fakeContext>) => {
      Object.assign(context.renderer, { setTerminalTitle: () => {} })
      if (setting) Object.assign(context, { keymap: { commands: () => [{ id: "terminal.title.toggle", title: setting }] } })
    }
    const setTitle = (context: ReturnType<typeof fakeContext>, title: string) =>
      (context.renderer as unknown as { setTerminalTitle(title: string): void }).setTerminalTitle(title)

    it("sets the last successful renderer title again and restores the setter on cleanup", async () => {
      const fake = fakeProcess()
      const context = fakeContext(fake.stdin)
      const setter = function (this: unknown, title: string) {
        expect(this).toBe(context.renderer)
        if (title === "rejected") throw new Error(title)
      }
      const renderer = Object.assign(context.renderer, { setTerminalTitle: setter })
      const cleanup = startNap(context, options, fakeLog(), fake.proc)
      renderer.setTerminalTitle("first")
      renderer.setTerminalTitle("Live  title")
      expect(() => renderer.setTerminalTitle("rejected")).toThrow("rejected")
      await fake.advance(IDLE_MS + 5_000)
      expect(titleOf(fake)).toBe("Live  title")
      cleanup()
      expect(renderer.setTerminalTitle).toBe(setter)
    })

    it("stands in the route's title after a wake only while titles are known to be on", async () => {
      const on = await start({ edit: withSetter("Disable terminal title") })
      const unknown = await start({ edit: withSetter() })
      await on.fake.advance(IDLE_MS + 5_000)
      await unknown.fake.advance(IDLE_MS + 5_000)
      expect(titleOf(on.fake)).toBe("OC | Fix the flaky test")
      expect(titleOf(unknown.fake)).toBe("")
      expect(messages(unknown.log)).toContain("terminal title setting unknown")
    })

    it("forgets a title seen before titles were turned off, even when a later nap cannot read the setting", async () => {
      let lookups = 0
      const { fake, context } = await start({ edit: context => {
        Object.assign(context.renderer, { setTerminalTitle: () => {} })
        Object.assign(context, { keymap: { commands: () => {
          lookups++
          // The first nap finds titles off, then input arrives before its exec.
          if (lookups > 1) return []
          context.renderer.keyInput.emit("keypress", { name: "a" })
          return [{ id: "terminal.title.toggle", title: "Enable terminal title" }]
        } } })
      } })
      setTitle(context, "OC | previous")
      await fake.advance(IDLE_MS + 5_000)
      expect(lookups).toBe(1)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(2 * IDLE_MS)
      expect(lookups).toBe(2)
      expect(titleOf(fake)).toBe("")
    })

    it("sets none when OpenCode cleared it or titles are off, even after one was seen", async () => {
      const cleared = await start({ edit: withSetter("Disable terminal title") })
      setTitle(cleared.context, "")
      const disabled = await start({ edit: withSetter("Enable terminal title") })
      setTitle(disabled.context, "OC | Fix the flaky test")
      for (const { fake } of [cleared, disabled]) {
        await fake.advance(IDLE_MS + 5_000)
        expect(titleOf(fake)).toBe("")
      }
    })
  })

  it("ac-focus-wake: a nap taken while unfocused wakes on focus, whichever rule took it", async () => {
    const away = await start()
    away.context.renderer.emit("blur")
    await away.fake.advance(IDLE_MS + 5_000)
    expect(away.fake.execs[0].argv[4]).toBe("focus")

    const here = await start()
    here.context.renderer.emit("focus")
    await here.fake.advance(IDLE_MS + 5_000)
    expect(here.fake.execs[0].argv[4]).toBe("keys")
  })

  it("ac-focus-startup: a focus report received before setup still selects the correct wake mode", async () => {
    for (const focused of [false, true]) {
      const { fake, cleanup } = await start({ edit: context => { Object.assign(context.renderer, { _terminalFocusState: focused }) } })
      await fake.advance(IDLE_MS + 5_000)
      expect(fake.execs[0].argv[4]).toBe(focused ? "keys" : "focus")
      cleanup()
    }
  })

  it("ac-focus-reload: reloading while unfocused keeps focus-wake without another blur report", async () => {
    const { fake, context, cleanup } = await start()
    Object.assign(context.renderer, { _terminalFocusState: false })
    context.renderer.emit("blur")
    cleanup()
    const stop = startNap(context, options, fakeLog(), fake.proc)
    await fake.advance(IDLE_MS + 5_000)
    expect(fake.execs[0].argv[4]).toBe("focus")
    stop()
    expect(context.renderer.count() + context.renderer.keyInput.count() + fake.stdin.count()).toBe(0)
  })

  it("ac-focus-startup: follows focus changes while the server info request is pending", async () => {
    for (const refocus of [false, true]) {
      const fake = fakeProcess()
      const context = fakeContext(fake.stdin)
      let answer!: (value: { pid: unknown; version: string }) => void
      context.client.server.info = () => new Promise(resolve => { answer = resolve })
      const cleanup = startNap(context, options, fakeLog(), fake.proc)
      // No snapshot: even older renderers must not lose reports during setup.
      context.renderer.emit("blur")
      await fake.advance(5_000)
      if (refocus) context.renderer.emit("focus")
      expect(fake.execs).toHaveLength(0)
      answer({ pid: 200, version: "2.2.4" })
      await fake.advance(IDLE_MS + 5_000)
      expect(fake.execs[0].argv[4]).toBe(refocus ? "keys" : "focus")
      cleanup()
    }
  })

  it("ac-service-attach: a window on the background service naps with its registration and server version", async () => {
    const { fake } = await start({ args: ["-s", SESSION_ID] })
    await fake.advance(IDLE_MS + 5_000)
    expect(fake.execs[0].argv.slice(4)).toEqual([
      "keys", "/opt/opencode/bin/opencode", "/home/shane/.local/state/opencode/service.json", "2.2.4", "-s", SESSION_ID,
    ])
  })

  it("makes a relative directory argument absolute", async () => {
    const { fake } = await start({ args: ["--server", SERVER_URL, "project"] })
    await fake.advance(IDLE_MS + 5_000)
    expect(fake.execs[0].argv.slice(8)).toEqual(["--server", SERVER_URL, "/work/project", "-s", SESSION_ID])
  })

  it("ac-exec-fails: an execve with the last screen that throws is tried once with the home screen", async () => {
    const { fake, log } = await start({ options: { ...options, showLastScreen: true }, edit: context => {
      const lines = Array.from({ length: 36 }, () => ({ spans: [{ text: " ".repeat(120), width: 120, fg: fakeTheme().text.base, bg: fakeTheme().background.base, attributes: 0 }] }))
      Object.assign(context.renderer, { currentRenderBuffer: { width: 120, height: 36, getSpanLines: () => lines } })
    } })
    fake.state.execveError = Object.assign(new Error("E2BIG, Argument list too long 'secret screen text'"), { code: "E2BIG" })
    await fake.advance(IDLE_MS + 5_000)
    expect(fake.execs).toHaveLength(2)
    // The last screen has no logo; the home screen does.
    expect(fake.execs[0].env.OPENCODE_NAP_CARD).not.toContain("█▀▀█")
    expect(fake.execs[1].env.OPENCODE_NAP_CARD).toContain("█▀▀█")
    expect(messages(log)).toEqual(["watching", "terminal title setting unknown", "napping", "last screen not shown: exec failed", "off: exec failed"])
    // Only the code is logged, never what the runtime put in the message.
    expect(log.entries.find(entry => entry.message === "last screen not shown: exec failed")?.detail).toEqual({ error: "E2BIG" })
    expect(log.entries.find(entry => entry.message === "off: exec failed")?.detail).toEqual({ error: "E2BIG" })
    expect(JSON.stringify(log.entries)).not.toContain("secret screen text")
  })

  it("ac-exec-fails: an execve that throws turns the plugin off without a retry", async () => {
    const { fake, log, listeners } = await start()
    fake.state.execveError = Object.assign(new Error("EACCES"), { code: "EACCES" })

    await fake.advance(IDLE_MS + 5_000)
    await fake.advance(10 * IDLE_MS)

    expect(fake.execs).toHaveLength(1)
    expect(log.entries.filter(entry => entry.message === "off: exec failed")).toEqual([
      { message: "off: exec failed", detail: { error: "EACCES" } },
    ])
    expect(fake.timers.size).toBe(0)
    expect(listeners()).toBe(0)
  })

  it("ac-input-resets: a key press, paste or mouse report restarts the idle time", async () => {
    for (const send of [
      (context: ReturnType<typeof fakeContext>) => context.renderer.keyInput.emit("keypress", { name: "a" }),
      (context: ReturnType<typeof fakeContext>) => context.renderer.keyInput.emit("paste", { bytes: new Uint8Array([120]) }),
      (context: ReturnType<typeof fakeContext>) => context.renderer.stdin.emit("data", Buffer.from("\x1b[<35;10;10M")),
    ]) {
      const { fake, context } = await start()
      await fake.advance(IDLE_MS - 10_000)
      send(context)
      await fake.advance(IDLE_MS - 5_000)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(10_000)
      expect(fake.execs).toHaveLength(1)
    }
  })

  it("ac-focus-not-input: focus reports and the access-time bump they cause do not restart the idle time", async () => {
    // With and without a focus option that leaves the plain idle rule in charge.
    for (const setup of [{}, { options: { ...options, blurIdleMinutes: 5 } }]) {
      const { fake, context } = await start(setup)
      const startedAt = fake.now()
      await fake.advance(IDLE_MS - 10_000)
      for (const report of ["\x1b[O", "\x1b[I"]) {
        // In OpenCode's order: the read bumps the access time, then the
        // renderer, which listened first, sees the chunk before the plugin.
        fake.setAtime(Math.floor(fake.now() / 1_000) * 1_000)
        context.renderer.emit(report === "\x1b[O" ? "blur" : "focus")
        fake.stdin.emit("data", Buffer.from(report))
        await fake.advance(2_000)
      }
      await fake.advance(IDLE_MS - (fake.now() - startedAt) + 5_000)
      expect(fake.execs).toHaveLength(1)
    }
  })

  it("counts an access-time bump the renderer did not see, such as typing into an external editor", async () => {
    const { fake } = await start()
    await fake.advance(IDLE_MS - 10_000)
    fake.setAtime(fake.now())
    await fake.advance(IDLE_MS - 5_000)
    expect(fake.execs).toHaveLength(0)
    await fake.advance(10_000)
    expect(fake.execs).toHaveLength(1)
  })

  it("never naps while the renderer is suspended for an external editor, and naps once it resumes", async () => {
    const { fake, context, log } = await start()
    context.renderer.controlState = "explicit_suspended"
    await fake.advance(10 * IDLE_MS)
    expect(fake.execs).toHaveLength(0)
    expect(messages(log)).toEqual(["watching", "nap deferred: the terminal is handed to another program"])
    context.renderer.controlState = "auto_started"
    await fake.advance(5_000)
    expect(fake.execs).toHaveLength(1)
  })

  describe("focus rules", () => {
    const napRule = (log: ReturnType<typeof fakeLog>) => log.entries.find(entry => entry.message === "napping")?.detail.rule

    it("ac-nap-on-blur: naps 2 seconds after the window loses focus, without waiting for the next check", async () => {
      const { fake, context, log } = await start({ options: { ...options, napOnBlur: true } })
      // Mid-way through a five-second check interval.
      await fake.advance(11_000)
      context.renderer.emit("blur")
      await fake.advance(1_999)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(1)
      expect(fake.execs).toHaveLength(1)
      expect(napRule(log)).toBe("blur")
    })

    it("ac-blur-debounce: regaining focus within 2 seconds does not nap", async () => {
      const { fake, context, log } = await start({ options: { ...options, napOnBlur: true } })
      await fake.advance(10_000)
      context.renderer.emit("blur")
      await fake.advance(1_500)
      context.renderer.emit("focus")
      await fake.advance(IDLE_MS - 12_000)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(5_000)
      expect(napRule(log)).toBe("idle")
    })

    it("ac-blur-idle: naps an unfocused window after blurIdleMinutes, before idleMinutes", async () => {
      const { fake, context, log } = await start({ options: { idleMinutes: 10, blurIdleMinutes: 1 } })
      context.renderer.emit("blur")
      await fake.advance(IDLE_MS - 1_000)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(6_000)
      expect(fake.execs).toHaveLength(1)
      expect(napRule(log)).toBe("blurIdle")
    })

    it("ac-blur-idle: losing focus after blurIdleMinutes of idle naps at once", async () => {
      const { fake, context, log } = await start({ options: { idleMinutes: 10, blurIdleMinutes: 1 } })
      context.renderer.emit("focus")
      await fake.advance(2 * IDLE_MS)
      expect(fake.execs).toHaveLength(0)
      context.renderer.emit("blur")
      await fake.advance(0)
      expect(fake.execs).toHaveLength(1)
      expect(napRule(log)).toBe("blurIdle")
    })

    it("ac-focus-unknown: with no focus event, only idleMinutes naps", async () => {
      const { fake, log } = await start({ options: { idleMinutes: 1, napOnBlur: true, blurIdleMinutes: 0.1 } })
      await fake.advance(IDLE_MS - 1_000)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(6_000)
      expect(fake.execs).toHaveLength(1)
      expect(napRule(log)).toBe("idle")
    })

    it("ac-focus-defaults: with neither option set, losing focus changes nothing", async () => {
      const { fake, context, log } = await start({ options: { idleMinutes: 1 } })
      context.renderer.emit("blur")
      await fake.advance(IDLE_MS - 1_000)
      expect(fake.execs).toHaveLength(0)
      await fake.advance(6_000)
      expect(fake.execs).toHaveLength(1)
      expect(napRule(log)).toBe("idle")
    })
  })

  describe("ac-refuse: logs the reason once and never naps", () => {
    const cases: Array<[string, Setup, string]> = [
      ["Windows", { facts: { platform: "win32" } }, "Windows is not supported"],
      ["no execve", { facts: { hasExecve: false } }, "process.execve is not available"],
      ["off the main thread", { facts: { isMainThread: false } }, "not on the main thread"],
      ["--standalone", { args: ["--standalone"] }, "started with --standalone: the server runs in this process"],
      ["server pid is the TUI's", { edit: context => { context.serverPid = 100 } }, "the server runs in this process"],
      ["server pid unknown", { edit: context => { context.serverPid = "200" } }, "the server pid is unknown"],
      ["server info fails", { edit: context => { context.client.server.info = async () => { throw new Error("down") } } }, "the server pid is unknown"],
      ["no TTY", { facts: { stdinIsTTY: false } }, "stdin and stdout must be a terminal"],
      ["no /bin/sh", { facts: { shExecutable: false } }, "/bin/sh is not executable"],
      ["disabled", { options: { enabled: false } }, "disabled in options"],
    ]
    for (const [name, setup, reason] of cases) {
      it(name, async () => {
        const { fake, log, listeners } = await start(setup)
        await fake.advance(10 * IDLE_MS)
        expect(log.entries).toEqual([{ message: "refused", detail: { reason } }])
        expect(fake.execs).toHaveLength(0)
        expect(fake.timers.size).toBe(0)
        expect(listeners()).toBe(0)
      })
    }
  })

  it("ac-unknown-args: a subcommand or unknown flag logs once and never naps", async () => {
    for (const [args, reason] of [
      [["run"], 'subcommand "run" is not allowed'],
      [["--frobnicate"], 'unknown argument "--frobnicate"'],
    ] as const) {
      const { fake, log } = await start({ args: [...args] })
      await fake.advance(10 * IDLE_MS)
      expect(log.entries).toEqual([{ message: "refused", detail: { reason } }])
      expect(fake.execs).toHaveLength(0)
    }
  })

  it("invalid options turn the plugin off with one log line", async () => {
    const { fake, log, listeners } = await start({ options: { idleMinutes: 0 } })
    await fake.advance(10 * IDLE_MS)
    expect(log.entries).toEqual([
      { message: "off: invalid options", detail: { message: 'invalid option "idleMinutes": must be a number greater than 0' } },
    ])
    expect(fake.execs).toHaveLength(0)
    expect(listeners()).toBe(0)
  })

  describe("ac-fail-safe: a missing internal turns the plugin off", () => {
    const removals: Array<[string, (context: any) => void]> = [
      ["ui.router.current", context => { delete context.ui.router.current }],
      ["client.server.info", context => { context.client.server = {} }],
      ["data.session.get", context => { context.data.session.get = "nope" }],
      ["renderer.on/off", context => { context.renderer.off = undefined }],
      ["renderer.keyInput.on/off", context => { delete context.renderer.keyInput }],
      ["renderer.controlState", context => { context.renderer.controlState = undefined }],
      ["renderer.stdin", context => { context.renderer.stdin = {} }],
    ]
    for (const [name, remove] of removals) {
      it(name, async () => {
        const { fake, log } = await start({ edit: remove })
        await fake.advance(10 * IDLE_MS)
        expect(log.entries).toEqual([{ message: "off: missing OpenCode internal", detail: { name } }])
        expect(fake.execs).toHaveLength(0)
        expect(fake.timers.size).toBe(0)
      })
    }
  })

  describe("ac-fail-safe: an internal that throws at runtime turns the plugin off", () => {
    const breakages: Array<[string, (context: any) => void]> = [
      ["the route lookup throws", context => { context.ui.router.current = () => { throw new Error("router gone") } }],
      ["the route has an unexpected shape", context => { context.route = "session" }],
      ["the title lookup throws", context => { context.data.session.get = () => { throw new Error("no data") } }],
    ]
    for (const [name, breakIt] of breakages) {
      it(name, async () => {
        const { fake, log, listeners } = await start({ edit: breakIt })
        await fake.advance(IDLE_MS + 5_000)
        await fake.advance(10 * IDLE_MS)
        expect(messages(log)).toEqual(["watching", "off: runtime error"])
        expect(fake.execs).toHaveLength(0)
        expect(fake.timers.size).toBe(0)
        expect(listeners()).toBe(0)
      })
    }

    it("the access time read throws", async () => {
      const { fake, log } = await start()
      fake.state.atimeError = new Error("EBADF")
      await fake.advance(IDLE_MS + 5_000)
      expect(messages(log)).toEqual(["watching", "off: runtime error"])
      expect(fake.execs).toHaveLength(0)
    })
  })

  it("skips a nap whose command line cannot be built, logs once and tries again", async () => {
    const { fake, log, context } = await start({ edit: context => { context.route = { type: "session", sessionID: "-x" } } })
    await fake.advance(IDLE_MS + 30_000)
    expect(fake.execs).toHaveLength(0)
    expect(messages(log).filter(message => message.startsWith("nap skipped"))).toEqual([
      'nap skipped: cannot build the wake command line: invalid session id "-x"',
    ])
    context.route = { type: "session", sessionID: SESSION_ID }
    await fake.advance(5_000)
    expect(fake.execs).toHaveLength(1)
  })

  it("cleanup removes the timer and every listener", async () => {
    const { fake, cleanup, listeners } = await start()
    // Idle (3), focus (2) and the draft's focused-editor tracking (1).
    expect(listeners()).toBe(6)
    expect(fake.timers.size).toBe(1)
    cleanup()
    expect(listeners()).toBe(0)
    expect(fake.timers.size).toBe(0)
    await fake.advance(10 * IDLE_MS)
    expect(fake.execs).toHaveLength(0)
  })

  it("cleanup before the server answers never starts the loop", async () => {
    const fake = fakeProcess()
    const context = fakeContext(fake.stdin)
    const log = fakeLog()
    const cleanup = startNap(context, options, log, fake.proc)
    cleanup()
    await fake.advance(10 * IDLE_MS)
    expect(log.entries).toEqual([])
    expect(fake.stdin.count() + context.renderer.count()).toBe(0)
  })
})

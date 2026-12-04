export type ProcessInfo = { pid: number; ppid: number; rss: number; args: string }

const PS_TIMEOUT_MS = 10_000
const PS_ATTEMPTS = 3

// Not Bun.$: in Bun 1.3.9 a $`...`.quiet().text() whose output passes 64 KB
// can never settle, and `ps -A` on a busy machine prints well over that.
// Every attempt is bounded too, so a stuck ps fails the test, not hangs it.
async function ps(): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const child = Bun.spawn(["ps", "-A", "-o", "pid=,ppid=,rss=,args="], { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<undefined>(done => { timer = setTimeout(done, PS_TIMEOUT_MS) })
    const result = await Promise.race([Promise.all([new Response(child.stdout).text(), child.exited]), timedOut])
      .finally(() => clearTimeout(timer))
    if (result?.[1] === 0) return result[0]
    if (!result) child.kill("SIGKILL")
    if (attempt >= PS_ATTEMPTS) {
      throw new Error(result ? `ps exited with ${result[1]}` : `ps did not finish in ${PS_TIMEOUT_MS} ms, ${PS_ATTEMPTS} times`)
    }
  }
}

export const listProcesses = async (): Promise<ProcessInfo[]> =>
  (await ps())
    .split("\n")
    .map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .map(match => ({ pid: Number(match[1]), ppid: Number(match[2]), rss: Number(match[3]), args: match[4] }))

/** The given pids and every descendant of them. */
export function descendants(processes: ProcessInfo[], roots: number[]): Set<number> {
  const found = new Set(roots)
  for (let grew = true; grew;) {
    grew = false
    for (const info of processes) {
      if (found.has(info.ppid) && !found.has(info.pid)) {
        found.add(info.pid)
        grew = true
      }
    }
  }
  return found
}

/** A process and its descendants: their resident memory, and the leader's command line and own memory. */
export async function processTree(pid: number): Promise<{ leader: string; leaderRssKiB: number; rssKiB: number; count: number; members: ProcessInfo[] }> {
  const processes = await listProcesses()
  const family = descendants(processes, [pid])
  const members = processes.filter(info => family.has(info.pid))
  return {
    leader: processes.find(info => info.pid === pid)?.args ?? "",
    leaderRssKiB: processes.find(info => info.pid === pid)?.rss ?? 0,
    rssKiB: members.reduce((total, info) => total + info.rss, 0),
    count: members.length,
    members,
  }
}

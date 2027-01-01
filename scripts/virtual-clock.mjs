// virtual-clock.mjs — a clock that moves only when a wait ends, for the offline checks.
//
// "How far apart were these requests?" asked on the real clock is answered by
// the machine too: a busy one fails the check with nothing wrong. Here time
// stands still while code runs, and jumps to the end of the earliest wait
// (setTimeout) once nothing else is left to run. The answer is then the same
// on every machine, and half an hour passes at once.
//
//   const sentAt = await onVirtualClock(async (clock) => {
//     await provider.getTipHeight()
//     clock.put(-30 * 60_000) // the device's clock is put back; no time passes
//     await provider.getTipHeight()
//     return clock.elapsed()
//   })
//
// Date.now() is the device's clock, which starts at the time the caller reads
// and which clock.put() moves. clock.elapsed() is the time that has really
// passed, in ms, which nothing but a wait moves. clock.waits lists every wait
// asked for, in ms.
//
// "Nothing else left to run" is ten turns of the event loop with no wait
// ending: enough for any chain of promises here. Not for code that waits for
// something outside JavaScript (crypto.subtle, a file): the clock can't know
// it is under way, and moves on without it. A check of such code polls for
// what it expects instead.
//
// Only Date.now, setTimeout and clearTimeout are this clock's. new Date(),
// performance.now, setInterval and AbortSignal.timeout stay the machine's, so
// a deadline set by the last never passes here. A wait left when the check
// ends is dropped. Code that goes on asking for waits of no time ends in an
// error, not in a run that hangs.
//
// Used by check-failover, check-bitcore, check-amounts and check-pending.

export async function onVirtualClock(run) {
  const real = { now: Date.now, set: globalThis.setTimeout, clear: globalThis.clearTimeout }
  const start = Date.now()
  let elapsed = 0
  let moved = 0
  let made = 0
  let waiting = []
  const waits = []
  Date.now = () => start + moved + elapsed
  globalThis.setTimeout = (fn, ms = 0, ...args) => {
    const timer = { ref: () => timer, unref: () => timer }
    waits.push(ms)
    waiting.push({ timer, at: elapsed + Math.max(0, ms), made: made++, fire: () => fn(...args) })
    return timer
  }
  globalThis.clearTimeout = (timer) => {
    if (waiting.some((w) => w.timer === timer)) waiting = waiting.filter((w) => w.timer !== timer)
    else real.clear(timer)
  }
  const clock = { elapsed: () => elapsed, put: (ms) => (moved += ms), waits }
  try {
    let over = false
    let still = 0 // waits ended one after another with no time passing
    const result = (async () => run(clock))().finally(() => (over = true))
    result.catch(() => {}) // read below
    for (let idle = 0; !over; ) {
      // whatever waits for no timer runs first
      for (let k = 0; k < 10 && !over; k++) await new Promise((r) => setImmediate(r))
      if (over) break
      const next = waiting.sort((a, b) => a.at - b.at || a.made - b.made).shift()
      if (next === undefined) {
        if (++idle > 1_000) throw new Error('virtual clock: no wait is left, and the check has not ended')
        continue
      }
      idle = 0
      still = next.at > elapsed ? 0 : still + 1
      if (still > 10_000) throw new Error('virtual clock: 10,000 waits ended and no time has passed: something waits for a moment that is already here')
      elapsed = Math.max(elapsed, next.at)
      next.fire()
    }
    return await result
  } finally {
    Date.now = real.now
    globalThis.setTimeout = real.set
    globalThis.clearTimeout = real.clear
  }
}

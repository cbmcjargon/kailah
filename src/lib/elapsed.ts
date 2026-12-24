// How long ago something happened, for the two timers that guard the screen:
// the idle auto-lock (Shell.tsx) and the recovery phrase's 60 seconds
// (SettingsModal.tsx).
//
// Two clocks can say. The device's (Date.now) can be put back while the
// wallet is open, and both timers then ran longer by as much: half an hour's
// change kept the phrase on screen for half an hour (review 2026-12-23). The
// page's own (performance.now) never goes back, but may stand still while the
// device sleeps. Whichever says more counts: too early costs an unlock, too
// late leaves a wallet open.
//
//   stopwatch(): () => number   — starts now; what it returns gives the ms since

export function stopwatch(): () => number {
  const at = Date.now()
  const tick = performance.now()
  return () => Math.max(Date.now() - at, performance.now() - tick)
}

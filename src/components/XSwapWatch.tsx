// Keeps time for the status check of the wallet's swaps, with no swap screen
// open: the dashboard mounts this once, and it renders nothing.
//
// While the status check still follows a record (lib/xswaplog.ts
// followedXSwaps: every unfinished swap, and one that couldn't be found or
// paid nothing until a later check has confirmed that ending), the page is
// visible and the wallet is in real mode, it calls lib/xswap.ts pollXSwaps,
// which asks the swap network where the swaps stand and moves their records
// on. Activity rows, the progress screen and a transaction's details all read
// the same records, so they update by themselves. When a swap reaches an
// ending, `onSettled` tells the dashboard, which refreshes the cards the
// coins may have arrived on.
//
// It follows records whether or not swaps are switched on (xswapcfg.ts
// xswapOn): a swap that was sent is followed to its end, and the check needs
// no fee name. With no followed record it loads nothing and asks nothing.
//
// Chunks: lib/xswap.ts, the one module that calls the swap network, is
// reached only through import() here, so it stays out of the chunk the
// unlocked wallet loads (CLAUDE.md, "First load is code-split").
//
// Pace: none of its own. pollXSwaps paces every swap by that swap's age,
// spreads a long list over several calls, asks a coin's own data service as
// rarely as that service's budget needs, and answers with `next`: how long
// until a swap is due again, or null when none will be in this unlock. This
// component only keeps that time:
//   - one check when it mounts. Locking unmounts the dashboard and this with
//     it, so that is one check at every unlock, which is when a swap that is
//     otherwise left alone (not found, or over 30 days old) is asked about;
//   - the next check `next` later; with null, no timer at all;
//   - a check at once when the list shows a swap no check has been told of:
//     one just recorded, here or in another window, or one a fresh review put
//     back to "sent". Nothing else in the list brings a check forward. The
//     status check's own writes must not: with many swaps due it asks about
//     a few and wants the next call some seconds later, and a call at once
//     would put every question to the servers in one burst.
// One check at a time. A check that fails (the chunk didn't load, storage
// couldn't be read) changes nothing and is tried again in 30 seconds. Nothing
// runs while the page is hidden: a check that came due meanwhile runs when
// the page shows again. A check still out at a lock writes nothing (its
// writes carry the unlock they began under).
//
// The coin's own data service is a different matter from the swap network's
// servers: pollXSwaps asks it one thing ("has this payment ever reached its
// own network?"), through `txSeen` below, and decides itself how often. The
// one rule kept here is the dashboard's: a network the wallet hides is never
// asked anything, so for one of those the answer is "couldn't tell" and the
// swap waits as it is.
import { useEffect, useRef } from 'react'
import type { NetMode } from '../lib/types'
import type { XSwapFrom } from '../lib/xswapcfg'
import type { XSwapRecord, XSwapState } from '../lib/xswaplog'
import { getClient } from '../lib/api'
import { CHAINS } from '../lib/networks'
import { storeSession } from '../lib/securestore'
import { xswapFinished } from '../lib/xswaplog'
import { useFollowedXSwaps } from './useXSwaps'

interface XSwapWatchProps {
  mode: NetMode
  /**
   * The Bitcoin-style networks this wallet shows now. "Did this payment ever
   * reach its own network?" is asked of a coin's data service only for one of
   * these: a hidden network is never asked anything (CLAUDE.md, "Networks
   * shown"), and its swap simply waits as it is until the network shows again.
   */
  shown: readonly string[]
  /**
   * A swap just reached an ending (paid, returned, part of each, nothing
   * paid, or not found). It can be called twice for one swap, days apart: a
   * swap that couldn't be found, or paid nothing, may still turn out paid or
   * returned. So it must be safe to call again for the same swap.
   */
  onSettled: (row: XSwapRecord) => void
}

/** a check from before the list changed is still out: look again this soon */
const BUSY_RETRY_MS = 5_000
/** a check that failed before it could say when to come back is tried again this soon */
const FAILED_RETRY_MS = 30_000
/**
 * No timer is set further out than this. A browser runs a timer longer than
 * about 24 days at once, which would turn one long wait into a loop; and a
 * check that comes early costs nothing, since pollXSwaps asks only about
 * swaps that are due.
 */
const LONGEST_WAIT_MS = 24 * 60 * 60_000

export default function XSwapWatch({ mode, shown, onSettled }: XSwapWatchProps) {
  const followed = useFollowedXSwaps()
  const waiting = followed.length > 0

  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled
  const shownRef = useRef(shown)
  shownRef.current = shown
  // one check at a time, across restarts of the effect below
  const busyRef = useRef(false)
  // makes a check due at once, while the effect below runs
  const wakeRef = useRef<(() => void) | null>(null)
  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!waiting || mode !== 'real') return
    let stopped = false
    let timer: number | null = null
    // when the next check is due (ms). 0: at once. Infinity: not until something wakes this
    let dueAt = 0
    // how long the wait until then was when it was set. A clock put back since
    // makes it no longer: put back an hour, a swap's status went unasked for
    // that hour once the page had been left and shown again (review 2026-12-24)
    let wait = 0
    const due = (inMs: number): void => {
      wait = inMs
      dueAt = Date.now() + inMs
    }

    // One status check. Resolves when to come back, as pollXSwaps says it.
    const check = async (): Promise<number | null> => {
      // taken before anything is asked: an answer that arrives after a lock lands nowhere
      const session = storeSession()
      const { pollXSwaps } = await import('../lib/xswap')
      const { changed, next } = await pollXSwaps(
        {
          // a throw reads as "couldn't tell": the record stays as it is
          txSeen: (from: XSwapFrom, txid: string) => {
            if (!shownRef.current.includes(from)) {
              return Promise.reject(new Error('That network is hidden, so it was not asked.'))
            }
            return getClient(CHAINS[from]).txSeen(txid)
          },
        },
        session,
      )
      if (!aliveRef.current) return next
      for (const row of changed) if (xswapFinished(row.state)) onSettledRef.current(row)
      return next
    }

    // (Re)set the one timer for `dueAt`. While the page is hidden there is
    // none: the visibility listener sets it again when the page shows.
    const arm = (): void => {
      if (timer !== null) window.clearTimeout(timer)
      timer = null
      if (stopped || document.visibilityState !== 'visible') return
      if (dueAt === Infinity) return
      // Further off than it was ever set for: the clock was put back. Counted
      // from now, or a page looked at for less than `wait` at a time would
      // start that wait over at every look until the clock caught up.
      if (dueAt - Date.now() > wait) due(wait)
      timer = window.setTimeout(turn, Math.min(LONGEST_WAIT_MS, Math.max(0, dueAt - Date.now())))
    }
    const turn = (): void => {
      timer = null
      if (stopped || document.visibilityState !== 'visible') return
      if (busyRef.current) {
        due(BUSY_RETRY_MS)
        arm()
        return
      }
      busyRef.current = true
      // Nothing more is due until this check says so. A swap that appears
      // while it is out sets `dueAt` again (wake), and that is kept below.
      dueAt = Infinity
      check()
        .then((next) => next ?? Infinity)
        .catch(() => FAILED_RETRY_MS)
        .then((next) => {
          busyRef.current = false
          if (Date.now() + next < dueAt) due(next)
          arm()
        })
    }
    wakeRef.current = () => {
      due(0)
      arm()
    }

    document.addEventListener('visibilitychange', arm)
    arm()
    return () => {
      stopped = true
      wakeRef.current = null
      if (timer !== null) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', arm)
    }
  }, [waiting, mode])

  // Which swaps a check has been told of, and in what state. One that is new
  // to this list, or back in "sent" after another state (a fresh review is
  // sending a swap the wallet had called not found), wants a check at once.
  // The status check never does either to a row, so its own writes pass here
  // without bringing the next check forward.
  const toldRef = useRef(new Map<string, XSwapState>())
  useEffect(() => {
    const told = toldRef.current
    const now = new Map<string, XSwapState>()
    let fresh = false
    for (const row of followed) {
      const key = `${row.from}:${row.txid}`
      const was = told.get(key)
      if (was === undefined || (row.state === 'sent' && was !== 'sent')) fresh = true
      now.set(key, row.state)
    }
    toldRef.current = now
    if (fresh) wakeRef.current?.()
  }, [followed])

  return null
}

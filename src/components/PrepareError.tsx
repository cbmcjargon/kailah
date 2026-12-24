import { useRef } from 'react'
import { dismissLanded, type Pending } from '../lib/pending'
import { IconBack, IconWarning } from './Icons'

interface PrepareErrorProps {
  /** headline for an ordinary failure ("Couldn't prepare this transaction", "Swap not signed") */
  title: string
  message: string
  /**
   * Set when the failure is EarlierSendLanded: an attempt whose broadcast had
   * failed went through after all. The user can then send again on purpose.
   */
  landed?: Pending
  onBack: () => void
  /** re-run the same preparation once the notice is dismissed; without it, go back */
  onSendAgain?: () => void
  /** what the button that does so says, where "Send again anyway" would be the wrong word ("Swap anyway") */
  againLabel?: string
  /** a way forward for an ordinary failure ("Replace it" for a send still waiting) */
  action?: { label: string; run: () => void }
}

/**
 * A cross-chain swap's payment is marked as one in the in-flight ledger. It
 * can turn up as the landed attempt on the swap screen and on that coin's
 * send form alike (both wait for the same account's attempts), and "Your
 * earlier send went through" would call a swap a send.
 */
const wasSwap = (landed: Pending): boolean => landed.kind === 'utxo' && landed.swap === true

/**
 * The prepare-error step of every send, swap and stake form. For a landed
 * earlier attempt (bug audit 2026-10-27, BH1) it explains that a new send
 * would pay a second time and asks before allowing one.
 */
export default function PrepareError({
  title,
  message,
  landed,
  onBack,
  onSendAgain,
  againLabel,
  action,
}: PrepareErrorProps) {
  // A second click while the first was still being stored prepared the same
  // swap twice, and the later review could take the place of the first one's
  // "Swapped" (review 2026-12-24).
  const answered = useRef(false)
  const headline =
    landed === undefined ? title : wasSwap(landed) ? 'Your earlier swap went through' : 'Your earlier send went through'
  return (
    <div className="stack">
      <div className="warning-box" role="alert">
        <IconWarning size={20} />
        <div>
          <strong>{headline}</strong>
          <p>{message}</p>
        </div>
      </div>
      {landed === undefined && action !== undefined ? (
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            <IconBack size={16} />
            Back
          </button>
          <button type="button" className="btn btn-secondary" onClick={action.run}>
            {action.label}
          </button>
        </div>
      ) : landed === undefined ? (
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          <IconBack size={16} />
          Back
        </button>
      ) : (
        <div className="btn-row">
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            <IconBack size={16} />
            Back
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              if (answered.current) return
              answered.current = true
              // forgotten first: the next prepare reads the ledger again
              const go = onSendAgain ?? onBack
              void dismissLanded(landed)
                .then(go, go)
                .then(() => {
                  answered.current = false
                })
            }}
          >
            {onSendAgain !== undefined ? (againLabel ?? 'Send again anyway') : 'OK, continue'}
          </button>
        </div>
      )}
    </div>
  )
}

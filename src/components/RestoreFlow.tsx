import { useState } from 'react'
import { isValidMnemonic, unknownWords } from '../lib/keys'
import { createVault } from '../lib/vault'
import { IconBack } from './Icons'
import PasswordForm from './PasswordForm'
import { normalizeMnemonic } from './ui'

interface RestoreFlowProps {
  onComplete: (mnemonic: string) => void
  onBack: () => void
}

/** Every phrase length BIP39 defines; 15, 18 and 21 words read "Not a valid phrase" before (bug audit 2026-10-27, BL37). */
export const PHRASE_LENGTHS: readonly number[] = [12, 15, 18, 21, 24]

/**
 * What the form says under a phrase that isn't valid, or null: while it is
 * valid, and while it is short of a full length (it may be on its way to a
 * longer phrase). A word that isn't on the list is named, with the one word
 * it begins when it has four letters or more; it only said "check spelling
 * and order", so one misspelling in 24 words meant rechecking all 24 (audit
 * 2026-12-16, r2journeys-4). When every word is on the list the checksum is
 * what failed: a word is wrong or out of order, or words are missing. (The
 * checksum lets about one wrong list word in sixteen through: the wallet's
 * first real-mode scan says so when it finds nothing anywhere, netprefs.ts
 * autoPickNote.)
 */
export function phraseProblem(normalized: string): string | null {
  const count = normalized === '' ? 0 : normalized.split(' ').length
  // judged at a full length, not on the way to a longer phrase
  if (count <= 24 && !PHRASE_LENGTHS.includes(count)) return null
  if (PHRASE_LENGTHS.includes(count) && isValidMnemonic(normalized)) return null
  const unknown = unknownWords(normalized)
  if (unknown.length > 0) {
    const [first] = unknown
    const more = unknown.length - 1
    // a lookalike letter or an invisible character would show as a list word
    const odd = /[^a-z]/.test(first.word) ? ': it has a character other than the letters a to z' : ''
    return (
      `Word ${first.position}, “${first.word}”, isn’t a recovery-phrase word${odd}.` +
      (first.suggestion !== undefined ? ` Did you mean “${first.suggestion}”?` : '') +
      (more > 0 ? ` ${more} more ${more === 1 ? 'word isn’t' : 'words aren’t'} either.` : '')
    )
  }
  if (count > 24) return 'Not a valid phrase — check spelling and order'
  return 'Every word is on the list, but they don’t make a valid phrase. A word may be wrong or out of order, or words may be missing.'
}

export default function RestoreFlow({ onComplete, onBack }: RestoreFlowProps) {
  const [raw, setRaw] = useState('')
  const [step, setStep] = useState<'phrase' | 'password'>('phrase')

  const normalized = normalizeMnemonic(raw)
  const wordCount = normalized === '' ? 0 : normalized.split(' ').length
  const valid = PHRASE_LENGTHS.includes(wordCount) && isValidMnemonic(normalized)
  const problem = phraseProblem(normalized)

  return (
    <div className="onboard-screen">
      <div className="onboard-nav">
        <button
          type="button"
          className="icon-btn"
          aria-label="Back"
          onClick={() => (step === 'phrase' ? onBack() : setStep('phrase'))}
        >
          <IconBack />
        </button>
        <span className="step-caption">Step {step === 'phrase' ? 1 : 2} of 2</span>
      </div>

      {step === 'phrase' && (
        <div className="stack">
          <h1 className="screen-title">Restore from phrase</h1>
          <p className="text-secondary">
            Enter your recovery phrase (12 to 24 words), separated by spaces. Order matters.
          </p>
          <label className="field">
            <span className="field-label">Recovery phrase</span>
            <textarea
              className="input phrase-input mono"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={4}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="wave shrimp lunar …"
            />
          </label>
          <div className="phrase-status" aria-live="polite">
            <span className="text-tertiary">
              {wordCount} {wordCount === 1 ? 'word' : 'words'}
            </span>
            {valid && <span className="status-ok">Valid phrase</span>}
            {problem !== null && <span className="status-bad">{problem}</span>}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!valid}
            onClick={() => setStep('password')}
          >
            Continue
          </button>
        </div>
      )}

      {step === 'password' && (
        <div className="stack">
          <h1 className="screen-title">Set a password</h1>
          <PasswordForm
            submitLabel="Restore wallet"
            busyLabel="Encrypting…"
            onSubmit={async (password) => {
              await createVault(normalized, password)
              onComplete(normalized)
            }}
          />
        </div>
      )}
    </div>
  )
}

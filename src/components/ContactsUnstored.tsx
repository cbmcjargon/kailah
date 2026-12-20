import { useState } from 'react'
import { storeContactsAgain } from '../lib/contacts'
import { useContactsUnstored } from './useContacts'
import { IconWarning } from './Icons'

/**
 * Shown where contacts are changed, when the browser refused to store the
 * last change (its storage is full, or it is refusing writes): the change is
 * on screen but will not survive a lock. Saying "saved" and losing it would
 * be worse than saying so. Try again stores the book as this window shows
 * it, with what other windows stored meanwhile (storeContactsAgain); saving
 * the contact again couldn't, as the book already held it (audit 2026-12-16,
 * r2storage-3).
 */
export default function ContactsUnstored() {
  const unstored = useContactsUnstored()
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)
  if (!unstored) return null
  const retry = () => {
    if (busy) return
    setBusy(true)
    setRefused(false)
    void storeContactsAgain()
      .then((stored) => setRefused(!stored))
      .catch(() => setRefused(true))
      .finally(() => setBusy(false))
  }
  return (
    <div className="warning-box" role="alert">
      <IconWarning size={20} />
      <div>
        <strong>This browser didn&rsquo;t store that change</strong>
        <p>
          It shows for now, but it will be gone when the wallet locks. The browser&rsquo;s storage for
          this wallet is full or switched off. Free some space, then try again.
        </p>
        {refused && <p>It still wasn&rsquo;t stored.</p>}
        <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={retry}>
          {busy ? 'Trying…' : 'Try again'}
        </button>
      </div>
    </div>
  )
}

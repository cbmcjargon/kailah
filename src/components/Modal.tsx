import { useEffect, useId, useRef, type ReactNode } from 'react'
import { IconClose } from './Icons'

interface ModalProps {
  title: string
  onClose: () => void
  /** when false, Esc / backdrop / X are all disabled (e.g. during broadcast) */
  canDismiss?: boolean
  children: ReactNode
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Stacked modals (e.g. Settings + the real-mode confirm) each register a
// document-level keydown listener; without coordination one Esc closes both
// and the two focus traps fight over Tab. This module-level stack lets only
// the topmost modal handle keyboard events.
const modalStack: symbol[] = []

/**
 * Joins that stack until leave(); top() says whether the caller is the
 * topmost. A modal's loading screen joins it too (ChunkBoundary's
 * ModalPending), so one Esc closes only what is on top.
 */
export function joinModalStack(): { top: () => boolean; leave: () => void } {
  const token = Symbol('modal')
  modalStack.push(token)
  return {
    top: () => modalStack[modalStack.length - 1] === token,
    leave: () => {
      const i = modalStack.indexOf(token)
      if (i !== -1) modalStack.splice(i, 1)
    },
  }
}

// The page behind stops scrolling while any modal is open: counted, never a
// value each modal captured and put back. Two that unmount together (a lock
// takes Settings and the real-mode confirm over it at once) put theirs back
// in tree order, Settings' first, so the confirm's captured "hidden" won and
// the page stayed unscrollable until a reload (audit 2026-12-16, shell-5).
let openModals = 0

/**
 * Accessible modal: role=dialog, aria-modal, focus trap, Esc + backdrop
 * dismissal (unless canDismiss=false), focus restore on close. Renders as a
 * centered card on desktop and a bottom sheet on small screens (CSS).
 */
export default function Modal({ title, onClose, canDismiss = true, children }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const canDismissRef = useRef(canDismiss)
  canDismissRef.current = canDismiss

  useEffect(() => {
    const layer = joinModalStack()
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current

    const focusables = (): HTMLElement[] => {
      if (!dialog) return []
      return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
    }

    const first = focusables()[0]
    if (first) first.focus()
    else dialog?.focus()

    const onKeyDown = (e: KeyboardEvent) => {
      if (!layer.top()) return
      if (e.key === 'Escape') {
        if (canDismissRef.current) {
          e.stopPropagation()
          onCloseRef.current()
        }
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      const active = document.activeElement
      const inside = dialog !== null && active !== null && dialog.contains(active)
      if (e.shiftKey) {
        if (!inside || active === firstItem) {
          e.preventDefault()
          lastItem.focus()
        }
      } else if (!inside || active === lastItem) {
        e.preventDefault()
        firstItem.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    if (openModals++ === 0) document.body.style.overflow = 'hidden'
    return () => {
      layer.leave()
      document.removeEventListener('keydown', onKeyDown, true)
      if (--openModals === 0) document.body.style.overflow = ''
      previouslyFocused?.focus()
    }
  }, [])

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && canDismissRef.current) onCloseRef.current()
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2 className="modal-title" id={titleId}>
            {title}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close"
            disabled={!canDismiss}
          >
            <IconClose />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

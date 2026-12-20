// Loading and failure states for code-split chunks (src/engines). A chunk can
// fail to load (offline, or a deploy replaced it while this page was open);
// that must end in a message with a way out, never a blank screen. The way
// out is a fresh page load, which comes back up on the lock screen.
import { Component, useEffect, useRef, type ReactNode } from 'react'
import Modal, { joinModalStack } from './Modal'
import { Spinner } from './Icons'

interface ChunkBoundaryProps {
  /** shown instead of the children once anything below has thrown */
  fallback: ReactNode
  /** called once anything below has thrown (the shell zeroes the wallet's keys) */
  onError?: () => void
  children: ReactNode
}

/** Error boundary around lazily loaded UI. React logs the error itself. */
export default class ChunkBoundary extends Component<ChunkBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(): void {
    this.props.onError?.()
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export function reloadPage(): void {
  location.reload()
}

/**
 * Suspense fallback while a modal's chunk loads: a backdrop and spinner that
 * stay invisible for the first 300ms (CSS), so a fast load shows only the
 * modal itself. It takes the focus and the keys as a modal would: Esc or a
 * tap on the backdrop gives up, and Tab stays on it. The focus used to stay
 * on the page behind, where Tab walked the controls hidden under the
 * backdrop and Esc did nothing (audit 2026-12-16, shell-9). As it goes it
 * gives the focus back, before the modal that replaces it looks for it
 * (React runs an unmount's cleanup before the next mount's effect), so
 * closing that modal still returns to the button that opened it.
 */
export function ModalPending({ onClose }: { onClose: () => void }) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const layer = joinModalStack()
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    overlayRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (!layer.top()) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
      } else if (e.key === 'Tab') {
        e.preventDefault() // nothing to move to while it loads
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      layer.leave()
      document.removeEventListener('keydown', onKeyDown, true)
      previouslyFocused?.focus()
    }
  }, [])
  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      className="modal-overlay chunk-pending"
      role="status"
      aria-label="Loading"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <Spinner size={28} />
    </div>
  )
}

/** Boundary fallback for a screen inside an open modal whose chunk failed to load. */
export function ChunkFailed() {
  return (
    <div className="stack">
      <p className="form-error" role="alert">
        This part of the wallet didn’t load. Check your connection, then reload the page — you’ll
        unlock again, and nothing in your wallet changes.
      </p>
      <button type="button" className="btn btn-primary" onClick={reloadPage}>
        Reload
      </button>
    </div>
  )
}

/** Boundary fallback for a modal whose chunk failed to load. */
export function ModalFailed({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Couldn’t open this" onClose={onClose}>
      <ChunkFailed />
    </Modal>
  )
}

import { IconWarning } from './Icons'

interface PracticeAddressWarningProps {
  /** the real network's name: "Solana", "TRON" */
  network: string
  /** what someone would send there by mistake: "SOL or USDC" */
  coins: string
}

/**
 * Over a Solana devnet or TRON Nile address wherever one is handed out. Those
 * come from the practice keys (coin type 1), so each is also a valid address
 * on the real network, one real mode never reads: real coins sent to it
 * show nowhere in this wallet (audit 2026-12-16, r2journeys-1). Bitcoin's
 * test addresses can't be paid from the real network, and Base Sepolia uses
 * the real 0x address, so neither needs it.
 */
export default function PracticeAddressWarning({ network, coins }: PracticeAddressWarningProps) {
  return (
    <div className="warning-box">
      <IconWarning size={20} />
      <div>
        <strong>Test coins only</strong>
        <p>
          This isn&rsquo;t your real {network} address: {coins} sent here on the real network
          won&rsquo;t show in this wallet. Switch to Real for your real address.
        </p>
      </div>
    </div>
  )
}

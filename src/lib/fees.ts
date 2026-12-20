// Kailah's fees, stated where every screen can read them.
//
// The swap between SOL and USDC takes SWAP_FEE_BPS. It is defined here, not
// in solswap.ts, so that the unlocked wallet's own screens (Settings, Fees)
// can state it without loading the Solana engine; solswap.ts imports it from
// here and is where it is enforced: the swap gate refuses any route that
// doesn't pay exactly this into SWAP_FEE_ACCOUNT (check-swapgate F, G). The
// swap from Bitcoin, Dogecoin or Litecoin takes XSWAP_FEE_BPS (xswapcfg.ts).
// Sending, receiving, staking and holding carry no Kailah fee.
//
// Changing a rate is a deliberate edit to every place the fee is disclosed
// and to the checks that hold it (CLAUDE.md); nothing here can be changed at
// run time. This module imports nothing, so any chunk may import it.

/**
 * Kailah's fee on a swap between SOL and USDC: 0.5%, paid in USDC to the
 * developer's fee account and shown on the form and the review screen.
 * Jupiter takes it inside the swap (from the USDC output when selling SOL,
 * from the USDC input when buying SOL) and charges no fee of its own on
 * /build. The fee wallet itself pays none (solswap.ts swapFeeBpsFor).
 */
export const SWAP_FEE_BPS = 50

/** A rate in basis points as the screens write it: 50 is "0.5%". */
export function feePercent(bps: number): string {
  return `${bps / 100}%`
}

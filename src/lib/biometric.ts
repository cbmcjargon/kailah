// WebAuthn PRF-based biometric unlock (Face ID / Touch ID / Android biometrics).
//
// Security model: enrollment creates a platform passkey with the PRF
// extension. The authenticator's PRF output — a 32-byte secret that is only
// released after a successful biometric user-verification and never exists
// outside the device's secure hardware until then — is stretched through
// HKDF-SHA256 into an AES-256-GCM key that encrypts a copy of the mnemonic.
// The ciphertext stored in localStorage is useless without a fresh biometric
// assertion on this device. The password vault (vault.ts) remains the
// primary and fallback unlock; this is an additional convenience door with
// equivalent cryptographic protection, not a bypass.

import { base64, base64urlnopad } from '@scure/base'
import { IS_EXTENSION } from '../platform'
import { vaultId, vaultUpgradedFrom } from './vault'

const BIO_KEY = 'kailah.biovault.v1'
const HKDF_INFO = new TextEncoder().encode('kailah-biometric-v1')

interface BioRecord {
  v: 1
  credId: string
  prfSalt: string
  hkdfSalt: string
  iv: string
  ct: string
  /**
   * The vault record this copy of the phrase was set up under (vault.ts
   * vaultId). An unlock under any other is refused and the copy removed:
   * a setup that finished after another window's erase wrote the erased
   * phrase back, and the next wallet's Face ID opened the old wallet (audit
   * 2026-12-16, shell-6). Absent in a copy set up before that.
   */
  vault?: string
}

const WALLET_CHANGED_SETUP =
  'The wallet changed in another window of Kailah Wallet, so biometric unlock wasn’t set up.'
const WALLET_CHANGED_UNLOCK =
  'The wallet changed in another window of Kailah Wallet, so this unlock opened nothing. Try again.'
const NOT_THIS_WALLET =
  'Biometric unlock no longer matches the wallet saved on this device, so it was turned off. Unlock with your password; you can set it up again in Settings.'

interface PrfExtensionResults {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } }
}

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

export function hasBiometricVault(): boolean {
  try {
    return localStorage.getItem(BIO_KEY) !== null
  } catch {
    return false
  }
}

/** true when this device has a biometric (or PIN) platform authenticator */
export async function biometricAvailable(): Promise<boolean> {
  try {
    if (typeof PublicKeyCredential === 'undefined') return false
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

/** Runs a biometric assertion and returns the PRF secret for prfSalt. */
async function evalPrf(credId: Uint8Array, prfSalt: Uint8Array): Promise<Uint8Array> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32) as BufferSource,
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: credId as BufferSource }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: { prf: { eval: { first: prfSalt as BufferSource } } },
    },
  })) as PublicKeyCredential | null
  const out = (assertion?.getClientExtensionResults() as PrfExtensionResults | undefined)?.prf
    ?.results?.first
  if (out === undefined) {
    throw new Error('This device could not provide the biometric key.')
  }
  return new Uint8Array(out)
}

async function deriveAesKey(secret: Uint8Array, hkdfSalt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: hkdfSalt as BufferSource, info: HKDF_INFO as BufferSource },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/**
 * Asks the authenticator to drop a passkey this enrollment created and then
 * couldn't use (WebAuthn's signal API, where the browser has it): a failed
 * setup used to leave an orphan "Kailah Wallet" passkey behind (bug audit
 * 2026-10-27, BL39). Best-effort; false when the browser can't be asked.
 */
async function forgetPasskey(credId: Uint8Array): Promise<boolean> {
  const pkc = (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential as
    | { signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void> }
    | undefined
  if (typeof pkc?.signalUnknownCredential !== 'function') return false
  try {
    await pkc.signalUnknownCredential({ rpId: location.hostname, credentialId: base64urlnopad.encode(credId) })
    return true
  } catch {
    return false
  }
}

/**
 * Creates the platform passkey and stores a biometric-protected copy of the
 * mnemonic. Triggers two biometric prompts (passkey creation + first key
 * evaluation). Must be called while the wallet is unlocked. The copy is
 * bound to the vault as it stands now; if another window erased or replaced
 * it before the prompts were answered, nothing is stored and the passkey is
 * given back.
 */
export async function enrollBiometric(mnemonic: string): Promise<void> {
  const vault = vaultId()
  if (vault === null) throw new Error(WALLET_CHANGED_SETUP)
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Kailah Wallet', id: location.hostname },
      user: {
        id: randomBytes(16) as BufferSource,
        name: 'kailah-wallet',
        displayName: 'Kailah Wallet',
      },
      challenge: randomBytes(32) as BufferSource,
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      extensions: { prf: {} },
    },
  })) as PublicKeyCredential | null
  if (cred === null) throw new Error('Biometric setup was cancelled.')
  const credId = new Uint8Array(cred.rawId)
  try {
    await finishEnrollment(cred, credId, mnemonic, vault)
  } catch (e) {
    // the passkey exists but holds nothing: take it back, or say where it is
    const dropped = await forgetPasskey(credId)
    // in the wallet's own words: cancelling the second prompt showed the
    // browser's raw WebAuthn text (audit 2026-12-16, r2journeys-5)
    const msg = biometricErrorMessage(e)
    throw new Error(
      dropped
        ? msg
        : `${msg} A passkey named "Kailah Wallet" may be left in this device's passkey list; you can delete it there.`,
    )
  }
}

async function finishEnrollment(
  cred: PublicKeyCredential,
  credId: Uint8Array,
  mnemonic: string,
  vault: string,
): Promise<void> {
  const ext = cred.getClientExtensionResults() as PrfExtensionResults
  if (ext.prf?.enabled !== true) {
    throw new Error('This device does not support biometric key protection (PRF).')
  }

  const prfSalt = randomBytes(32)
  const hkdfSalt = randomBytes(32)
  const secret = await evalPrf(credId, prfSalt)
  const key = await deriveAesKey(secret, hkdfSalt)
  secret.fill(0)

  const iv = randomBytes(12)
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(mnemonic),
  )
  const record: BioRecord = {
    v: 1,
    credId: base64.encode(credId),
    prfSalt: base64.encode(prfSalt),
    hkdfSalt: base64.encode(hkdfSalt),
    iv: base64.encode(iv),
    ct: base64.encode(new Uint8Array(ct)),
    vault,
  }
  // the prompts can stay open a minute each: the vault is read again last
  if (vaultId() !== vault) throw new Error(WALLET_CHANGED_SETUP)
  try {
    localStorage.setItem(BIO_KEY, JSON.stringify(record))
  } catch {
    throw new Error('This browser is blocking local storage, so biometric unlock cannot be saved.')
  }
}

/** Biometric prompt -> mnemonic. Throws with a readable message on failure. */
export async function biometricUnlock(): Promise<string> {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(BIO_KEY)
  } catch {
    raw = null
  }
  if (raw === null) throw new Error('Biometric unlock is not set up on this device.')
  const record = JSON.parse(raw) as BioRecord
  const vault = vaultId()
  // Set up under another vault record: never opened, and removed. (With no
  // record readable there is nothing to tell by: the shell opens nothing
  // without a vault, and a damaged one keeps this door.) The record a v1
  // vault's upgrade replaced is this wallet's (vaultUpgradedFrom).
  if (record.vault !== undefined && vault !== null && record.vault !== vault && record.vault !== vaultUpgradedFrom()) {
    disableBiometric()
    throw new Error(NOT_THIS_WALLET)
  }
  const secret = await evalPrf(base64.decode(record.credId), base64.decode(record.prfSalt))
  const key = await deriveAesKey(secret, base64.decode(record.hkdfSalt))
  secret.fill(0)
  let mnemonic: string
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64.decode(record.iv) as BufferSource },
      key,
      base64.decode(record.ct) as BufferSource,
    )
    mnemonic = new TextDecoder().decode(pt)
  } catch {
    throw new Error('Biometric unlock failed — use your password instead.')
  }
  // the prompt can stay open a minute: a vault another window erased or
  // replaced meanwhile is not the one this phrase belongs to (its upgrade,
  // v1 to v2, is: it names the record it replaced)
  const now = vaultId()
  if (now !== vault && !(vault !== null && now !== null && vaultUpgradedFrom() === vault)) {
    throw new Error(WALLET_CHANGED_UNLOCK)
  }
  return mnemonic
}

/**
 * Best-effort hint to the platform credential manager that the passkey is no
 * longer used, so it can offer to delete the orphan (Signal API, Chrome 128+).
 * Browsers cannot delete passkeys outright; absent the API this is a no-op and
 * the passkey simply lingers harmlessly (it protects nothing once the record
 * is gone).
 */
function signalCredentialRemoved(credIdB64: string): void {
  try {
    const pkc = PublicKeyCredential as unknown as {
      signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>
    }
    if (typeof pkc.signalUnknownCredential !== 'function') return
    const bytes = base64.decode(credIdB64)
    const b64url = base64urlnopad.encode(bytes)
    void pkc.signalUnknownCredential({ rpId: location.hostname, credentialId: b64url }).catch(() => {})
  } catch {
    // purely cosmetic cleanup — never let it break disable/erase
  }
}

export function disableBiometric(): void {
  try {
    const raw = localStorage.getItem(BIO_KEY)
    localStorage.removeItem(BIO_KEY)
    if (raw !== null) {
      const record = JSON.parse(raw) as BioRecord
      signalCredentialRemoved(record.credId)
    }
  } catch {
    // storage blocked — nothing was persisted anyway
  }
}

/** Maps WebAuthn errors to friendly text. */
export function biometricErrorMessage(e: unknown): string {
  if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
    return 'Biometric prompt was cancelled.'
  }
  // In the extension the passkey's RP ID is the extension ID (location.hostname
  // on a chrome-extension:// page). Chrome accepts that, but a platform passkey
  // provider that refuses it surfaces as one of these errors: say so plainly
  // instead of showing the raw DOMException text. See docs/extension.md.
  if (IS_EXTENSION && e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'NotSupportedError')) {
    return 'Face ID / fingerprint unlock isn’t available to the browser extension on this device — your password still unlocks the wallet.'
  }
  if (e instanceof Error && e.message) return e.message
  return 'Biometric unlock failed — use your password instead.'
}

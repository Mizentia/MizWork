import {
  base64UrlToBytes,
  bytesToBase64Url,
  constantTimeEqualStrings,
  decryptPayloadWithPasscode,
  encryptPayloadWithPasscode,
  hasWebCryptoSubtle,
  randomBytesSecure,
  sha256Hex,
  type EncryptedPasscodePayload,
} from './crypto';

const APP_LOCK_META_KEY = 'mizwork-applock-meta-v1';
const APP_LOCK_VAULT_KEY = 'mizwork-applock-vault-v1';
const APP_LOCK_UNLOCKED_SESSION_KEY = 'mizwork-applock-unlocked-v1';
const APP_LOCK_ATTEMPTS_KEY = 'mizwork-applock-attempts-v1';

const MIN_APP_LOCK_PIN = 6;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

interface AppLockMeta {
  v: 1;
  salt: string;
  verifier: string;
  createdAt: string;
}

interface LockAttemptState {
  failures: number;
  lockedUntil: number;
}

// Keep verified PIN strictly in RAM during an unlocked session so the encrypted vault stays in sync
let activeSessionPinInMemory: string | null = null;

async function computePinVerifier(pin: string, saltB64: string): Promise<string> {
  const trimmed = pin.trim();
  if (hasWebCryptoSubtle()) {
    const subtle = globalThis.crypto.subtle;
    const baseKey = await subtle.importKey(
      'raw',
      new TextEncoder().encode(trimmed),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: base64UrlToBytes(saltB64) as BufferSource,
        iterations: 150_000,
        hash: 'SHA-256',
      },
      baseKey,
      256
    );
    return bytesToBase64Url(new Uint8Array(bits));
  }
  return sha256Hex(`mizwork-lock-v1:${saltB64}:${trimmed}`);
}

function readMeta(): AppLockMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(APP_LOCK_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockMeta>;
    if (parsed.v === 1 && typeof parsed.salt === 'string' && typeof parsed.verifier === 'string') {
      return parsed as AppLockMeta;
    }
    return null;
  } catch {
    return null;
  }
}

function readAttempts(): LockAttemptState {
  if (typeof window === 'undefined') return { failures: 0, lockedUntil: 0 };
  try {
    const raw =
      window.localStorage.getItem(APP_LOCK_ATTEMPTS_KEY) ??
      window.sessionStorage.getItem(APP_LOCK_ATTEMPTS_KEY);
    if (!raw) return { failures: 0, lockedUntil: 0 };
    return JSON.parse(raw) as LockAttemptState;
  } catch {
    return { failures: 0, lockedUntil: 0 };
  }
}

function writeAttempts(state: LockAttemptState): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(state);
  try {
    window.localStorage.setItem(APP_LOCK_ATTEMPTS_KEY, serialized);
  } catch {
    // fallback below
  }
  try {
    window.sessionStorage.setItem(APP_LOCK_ATTEMPTS_KEY, serialized);
  } catch {
    // ignore
  }
}

export function isAppLockEnabled(): boolean {
  return readMeta() !== null;
}

export function isAppLockedRightNow(): boolean {
  if (!isAppLockEnabled()) return false;
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(APP_LOCK_UNLOCKED_SESSION_KEY) !== '1';
  } catch {
    return true;
  }
}

export async function enableAppLock(
  pin: string,
  secretsPayload: unknown
): Promise<{ ok: true } | { ok: false; message: string }> {
  const clean = pin.trim();
  if (clean.length < MIN_APP_LOCK_PIN) {
    return {
      ok: false,
      message: `Use a PIN or passcode of at least ${MIN_APP_LOCK_PIN} characters.`,
    };
  }

  const salt = bytesToBase64Url(randomBytesSecure(16));
  const verifier = await computePinVerifier(clean, salt);
  const meta: AppLockMeta = {
    v: 1,
    salt,
    verifier,
    createdAt: new Date().toISOString(),
  };

  window.localStorage.setItem(APP_LOCK_META_KEY, JSON.stringify(meta));
  const encrypted = await encryptPayloadWithPasscode(secretsPayload, clean);
  if (encrypted) {
    window.localStorage.setItem(APP_LOCK_VAULT_KEY, JSON.stringify(encrypted));
  }
  activeSessionPinInMemory = clean;
  try {
    window.sessionStorage.setItem(APP_LOCK_UNLOCKED_SESSION_KEY, '1');
    window.localStorage.removeItem(APP_LOCK_ATTEMPTS_KEY);
    window.sessionStorage.removeItem(APP_LOCK_ATTEMPTS_KEY);
  } catch {
    // ignore
  }
  return { ok: true };
}

export async function syncEncryptedVaultInBackground(secretsPayload: unknown): Promise<void> {
  if (!isAppLockEnabled() || !activeSessionPinInMemory) return;
  try {
    const encrypted = await encryptPayloadWithPasscode(secretsPayload, activeSessionPinInMemory);
    if (encrypted) {
      window.localStorage.setItem(APP_LOCK_VAULT_KEY, JSON.stringify(encrypted));
    }
  } catch {
    // ignore vault sync errors
  }
}

export async function unlockAppWithPin<T = unknown>(
  pin: string
): Promise<
  | { ok: true; secrets: T | null }
  | { ok: false; message: string; retryAfterSec?: number }
> {
  const meta = readMeta();
  if (!meta) return { ok: true, secrets: null };

  const attempts = readAttempts();
  if (attempts.lockedUntil > Date.now()) {
    const sec = Math.max(1, Math.ceil((attempts.lockedUntil - Date.now()) / 1000));
    return {
      ok: false,
      retryAfterSec: sec,
      message: `Too many wrong PIN attempts. Wait ${sec}s before retrying.`,
    };
  }

  const clean = pin.trim();
  const candidate = await computePinVerifier(clean, meta.salt);
  if (!constantTimeEqualStrings(candidate, meta.verifier)) {
    const failures = attempts.failures + 1;
    const lockedUntil =
      failures >= MAX_FAILED_ATTEMPTS
        ? Date.now() + LOCKOUT_MS * Math.min(4, failures - MAX_FAILED_ATTEMPTS + 1)
        : 0;
    writeAttempts({ failures, lockedUntil });
    if (lockedUntil > Date.now()) {
      const sec = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000));
      return {
        ok: false,
        retryAfterSec: sec,
        message: `Too many wrong PIN attempts. Locked for ${sec}s.`,
      };
    }
    return {
      ok: false,
      message: `Incorrect App Lock PIN (${Math.max(0, MAX_FAILED_ATTEMPTS - failures)} attempt(s) left).`,
    };
  }

  writeAttempts({ failures: 0, lockedUntil: 0 });
  activeSessionPinInMemory = clean;
  try {
    window.sessionStorage.setItem(APP_LOCK_UNLOCKED_SESSION_KEY, '1');
  } catch {
    // ignore
  }

  let secrets: T | null = null;
  try {
    const rawVault = window.localStorage.getItem(APP_LOCK_VAULT_KEY);
    if (rawVault) {
      const parsed = JSON.parse(rawVault) as EncryptedPasscodePayload;
      secrets = await decryptPayloadWithPasscode<T>(parsed, clean);
    }
  } catch {
    secrets = null;
  }

  return { ok: true, secrets };
}

export async function disableAppLock(
  currentPin: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const check = await unlockAppWithPin(currentPin);
  if (!check.ok) {
    return { ok: false, message: check.message };
  }
  activeSessionPinInMemory = null;
  try {
    window.localStorage.removeItem(APP_LOCK_META_KEY);
    window.localStorage.removeItem(APP_LOCK_VAULT_KEY);
    window.localStorage.removeItem(APP_LOCK_ATTEMPTS_KEY);
    window.sessionStorage.removeItem(APP_LOCK_UNLOCKED_SESSION_KEY);
    window.sessionStorage.removeItem(APP_LOCK_ATTEMPTS_KEY);
  } catch {
    // ignore
  }
  return { ok: true };
}

export function lockAppNow(): void {
  if (!isAppLockEnabled()) return;
  activeSessionPinInMemory = null;
  try {
    window.sessionStorage.removeItem(APP_LOCK_UNLOCKED_SESSION_KEY);
  } catch {
    // ignore
  }
}

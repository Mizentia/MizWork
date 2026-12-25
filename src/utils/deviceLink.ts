import type {
  CustomApiConfig,
  FirebaseConfig,
  GoogleDriveConfig,
  StorageConfig,
  StorageProviderType,
  SupabaseConfig,
} from '../types/storage';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  constantTimeEqual,
  randomBytesSecure,
  sha256HexFallback,
} from './crypto';

export type RemoteStorageProvider = Exclude<StorageProviderType, 'local'>;

export interface DeviceSyncPayload {
  provider: RemoteStorageProvider;
  createdAt: string;
  expiresAt?: string;
  supabase?: SupabaseConfig;
  firebase?: FirebaseConfig;
  gdrive?: Pick<GoogleDriveConfig, 'clientId' | 'apiKey' | 'folderId' | 'userEmail'>;
  customApi?: CustomApiConfig;
}

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-gcm' | 'sha256-ctr';
  p: RemoteStorageProvider;
  exp?: string;
  it?: number;
  mv?: 2;
  s: string;
  iv: string;
  ct: string;
  mac?: string;
}

export interface DeviceSyncBundle {
  code: string;
  url: string;
  fileContent: string;
  fileName: string;
  expiresAt?: string;
  provider: RemoteStorageProvider;
}

export type InspectDeviceCodeResult =
  | {
      ok: true;
      code: string;
      provider: RemoteStorageProvider;
      expiresAt?: string;
      expired: boolean;
    }
  | {
      ok: false;
      message: string;
    };

export type UnlockDeviceCodeResult =
  | {
      ok: true;
      payload: DeviceSyncPayload;
    }
  | {
      ok: false;
      status: 'invalid_format' | 'expired' | 'invalid_passcode' | 'rate_limited';
      retryAfterSec?: number;
      message: string;
    };

export const DEVICE_LINK_PREFIX = '#device=';
export const DEVICE_CODE_PREFIX = 'MIZDEV1-';
const LEGACY_PBKDF2_ITERATIONS = 120_000;
const PBKDF2_ITERATIONS = 210_000;
const MIN_PIN_LENGTH = 6;
const PIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PIN_ATTEMPTS_STORAGE_KEY = 'mizwork-pin-attempts-v1';
const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 30_000;

const VALID_REMOTE_PROVIDERS = new Set<RemoteStorageProvider>([
  'supabase',
  'firebase',
  'gdrive',
  'custom_api',
]);

interface PinAttemptRecord {
  failures: number;
  lockedUntil: number;
}

function readPinAttemptMap(): Record<string, PinAttemptRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw =
      window.localStorage.getItem(PIN_ATTEMPTS_STORAGE_KEY) ??
      window.sessionStorage.getItem(PIN_ATTEMPTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PinAttemptRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePinAttemptMap(map: Record<string, PinAttemptRecord>): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(map);
  try {
    window.localStorage.setItem(PIN_ATTEMPTS_STORAGE_KEY, serialized);
  } catch {
    // fallback below
  }
  try {
    window.sessionStorage.setItem(PIN_ATTEMPTS_STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota errors
  }
}

function pinAttemptKey(code: string): string {
  return sha256HexFallback(code.slice(0, 128)).slice(0, 16);
}

export function checkPinRateLimit(code: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const key = pinAttemptKey(code);
  const map = readPinAttemptMap();
  const rec = map[key];
  if (!rec) return { allowed: true };
  if (rec.lockedUntil > Date.now()) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntil - Date.now()) / 1000)),
    };
  }
  return { allowed: true };
}

function recordPinFailure(code: string): { locked: boolean; retryAfterSec?: number; remainingAttempts: number } {
  const key = pinAttemptKey(code);
  const map = readPinAttemptMap();
  const prev = map[key] ?? { failures: 0, lockedUntil: 0 };
  const failures = prev.failures + 1;
  let lockedUntil = 0;
  if (failures >= MAX_FAILED_ATTEMPTS) {
    const escalation = Math.min(4, failures - MAX_FAILED_ATTEMPTS + 1);
    lockedUntil = Date.now() + BASE_LOCKOUT_MS * escalation;
  }
  map[key] = { failures, lockedUntil };
  writePinAttemptMap(map);

  if (lockedUntil > Date.now()) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000)),
      remainingAttempts: 0,
    };
  }
  return {
    locked: false,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - failures),
  };
}

function clearPinFailures(code: string): void {
  const key = pinAttemptKey(code);
  const map = readPinAttemptMap();
  if (key in map) {
    delete map[key];
    writePinAttemptMap(map);
  }
}

/**
 * Generates a high-entropy 8-character alphanumeric passcode (e.g., "K7M9-P4X2", ~40 bits)
 * using unambiguous characters and CSPRNG rejection sampling.
 */
export function generateDevicePin(length = 8): string {
  const targetLen = Math.max(MIN_PIN_LENGTH, length);
  const chars: string[] = [];
  const alphabetLen = PIN_ALPHABET.length;
  const maxValid = 256 - (256 % alphabetLen);

  while (chars.length < targetLen) {
    const buf = randomBytesSecure(targetLen * 2);
    for (let i = 0; i < buf.length && chars.length < targetLen; i += 1) {
      if (buf[i] < maxValid) {
        chars.push(PIN_ALPHABET[buf[i] % alphabetLen]);
      }
    }
  }

  const raw = chars.join('');
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

export function isDeviceLinkHash(hash: string): boolean {
  return hash.startsWith(DEVICE_LINK_PREFIX) && hash.length > DEVICE_LINK_PREFIX.length;
}

export function isRemoteProvider(provider: StorageProviderType): provider is RemoteStorageProvider {
  return provider !== 'local';
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Stretched key derivation for non-HTTPS local LAN fallback mode (4096 iterated SHA-256 rounds).
 */
function stretchFallbackKey(passcode: string, saltHex: string, rounds = 4096): string {
  let derived = sha256HexFallback(`mizdev-kdf:${saltHex}:${passcode}`);
  for (let i = 0; i < rounds; i += 1) {
    derived = sha256HexFallback(`${derived}:${saltHex}:${i}`);
  }
  return derived;
}

function fallbackKeystreamFromDerived(derived: string, ivHex: string, length: number): Uint8Array {
  const stream = new Uint8Array(length);
  let offset = 0;
  let block = 0;
  while (offset < length) {
    const digest = hexToBytes(sha256HexFallback(`mizdev-ctr:${derived}:${ivHex}:${block}`));
    const take = Math.min(digest.length, length - offset);
    stream.set(digest.subarray(0, take), offset);
    offset += take;
    block += 1;
  }
  return stream;
}

/**
 * Hardened MAC (v2): derives MAC key from the stretched key so offline brute-force cannot bypass KDF.
 */
function fallbackMacV2(derived: string, saltHex: string, ivHex: string, ctB64: string): string {
  const macKey = sha256HexFallback(`mizdev-mac-v2:${derived}:${saltHex}`);
  return sha256HexFallback(`${macKey}:${ivHex}:${ctB64}`);
}

/**
 * Legacy MAC (v1): kept strictly for decrypting older v1 envelopes generated before hardening.
 */
function fallbackMacLegacy(passcode: string, saltHex: string, ivHex: string, ctB64: string): string {
  const macKey = sha256HexFallback(`mizdev-mac:${saltHex}:${passcode}`);
  return sha256HexFallback(`${macKey}:${ivHex}:${ctB64}`);
}

async function deriveAesKey(
  passcode: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passcode),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function buildPayloadForProvider(
  config: StorageConfig,
  provider: RemoteStorageProvider,
  expiresAt?: string
): DeviceSyncPayload {
  const createdAt = new Date().toISOString();

  if (provider === 'supabase') {
    const projectUrl = config.supabase.projectUrl.trim();
    const anonKey = config.supabase.anonKey.trim();
    const ownerSecret = config.supabase.ownerSecret.trim();
    if (!projectUrl || !anonKey || !ownerSecret) {
      throw new Error(
        'Enter your Supabase Project URL, Anon Key, and Owner Workspace Secret first.'
      );
    }
    return {
      provider,
      createdAt,
      ...(expiresAt ? { expiresAt } : {}),
      supabase: { projectUrl, anonKey, ownerSecret },
    };
  }

  if (provider === 'firebase') {
    const databaseUrl = config.firebase.databaseUrl.trim();
    const ownerSecret = config.firebase.ownerSecret.trim();
    const authToken = config.firebase.authToken?.trim() || '';
    if (!databaseUrl || !ownerSecret) {
      throw new Error(
        'Enter your Firebase Realtime Database URL and Owner Workspace Secret first.'
      );
    }
    return {
      provider,
      createdAt,
      ...(expiresAt ? { expiresAt } : {}),
      firebase: {
        databaseUrl,
        ownerSecret,
        ...(authToken ? { authToken } : {}),
      },
    };
  }

  if (provider === 'gdrive') {
    const clientId = config.gdrive.clientId.trim();
    const apiKey = config.gdrive.apiKey?.trim() || '';
    const folderId = config.gdrive.folderId?.trim() || '';
    const userEmail = config.gdrive.userEmail?.trim() || '';
    if (!clientId) {
      throw new Error('Enter your Google OAuth Web Client ID first.');
    }
    // Never export short-lived OAuth access tokens — the receiving device signs in once with Google.
    return {
      provider,
      createdAt,
      ...(expiresAt ? { expiresAt } : {}),
      gdrive: {
        clientId,
        ...(apiKey ? { apiKey } : {}),
        ...(folderId ? { folderId } : {}),
        ...(userEmail ? { userEmail } : {}),
      },
    };
  }

  const baseUrl = config.customApi.baseUrl.trim();
  const apiKey = config.customApi.apiKey.trim();
  if (!baseUrl || !apiKey) {
    throw new Error('Enter your Custom API Base URL and Bearer API Key first.');
  }
  return {
    provider,
    createdAt,
    ...(expiresAt ? { expiresAt } : {}),
    customApi: { baseUrl, apiKey },
  };
}

export async function createDeviceSyncBundle(
  config: StorageConfig,
  provider: RemoteStorageProvider,
  passcode: string,
  expiresInMinutes: number | null = 24 * 60
): Promise<DeviceSyncBundle> {
  const cleanPass = passcode.trim();
  if (cleanPass.length < MIN_PIN_LENGTH) {
    throw new Error(`Use a security PIN or passcode of at least ${MIN_PIN_LENGTH} characters.`);
  }

  const expiresAt =
    typeof expiresInMinutes === 'number' && expiresInMinutes > 0
      ? new Date(Date.now() + expiresInMinutes * 60_000).toISOString()
      : undefined;

  const payload = buildPayloadForProvider(config, provider, expiresAt);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const salt = randomBytesSecure(16);
  const iv = randomBytesSecure(12);

  let envelope: EncryptedEnvelope;

  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const key = await deriveAesKey(cleanPass, salt, PBKDF2_ITERATIONS);
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      plainBytes as BufferSource
    );
    envelope = {
      v: 1,
      alg: 'aes-gcm',
      p: provider,
      it: PBKDF2_ITERATIONS,
      ...(expiresAt ? { exp: expiresAt } : {}),
      s: bytesToBase64Url(salt),
      iv: bytesToBase64Url(iv),
      ct: bytesToBase64Url(new Uint8Array(cipherBuf)),
    };
  } else {
    const saltHex = bytesToBase64Url(salt);
    const ivHex = bytesToBase64Url(iv);
    const derived = stretchFallbackKey(cleanPass, saltHex, 4096);
    const ks = fallbackKeystreamFromDerived(derived, ivHex, plainBytes.length);
    const ctBytes = new Uint8Array(plainBytes.length);
    for (let i = 0; i < plainBytes.length; i += 1) {
      ctBytes[i] = plainBytes[i] ^ ks[i];
    }
    const ctB64 = bytesToBase64Url(ctBytes);
    envelope = {
      v: 1,
      alg: 'sha256-ctr',
      p: provider,
      it: 4096,
      mv: 2,
      ...(expiresAt ? { exp: expiresAt } : {}),
      s: saltHex,
      iv: ivHex,
      ct: ctB64,
      mac: fallbackMacV2(derived, saltHex, ivHex, ctB64),
    };
  }

  const encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(envelope)));
  const code = `${DEVICE_CODE_PREFIX}${encoded}`;

  const baseUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://mizwork.app/';
  const url = `${baseUrl}${DEVICE_LINK_PREFIX}${code}`;

  const filePayload = {
    format: 'mizwork-device-key',
    version: 1,
    provider,
    createdAt: payload.createdAt,
    ...(expiresAt ? { expiresAt } : {}),
    code,
  };

  return {
    code,
    url,
    fileContent: JSON.stringify(filePayload, null, 2),
    fileName: `mizwork-${provider}-device.mizkey`,
    expiresAt,
    provider,
  };
}

export function extractDeviceCodeFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 1. Direct JSON .mizkey file content
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { code?: unknown };
      if (typeof parsed.code === 'string' && parsed.code.trim().startsWith(DEVICE_CODE_PREFIX)) {
        return parsed.code.trim();
      }
    } catch {
      // fall through
    }
  }

  // 2. Full URL or #device=... hash fragment
  const hashIdx = trimmed.indexOf(DEVICE_LINK_PREFIX);
  if (hashIdx >= 0) {
    const after = trimmed.slice(hashIdx + DEVICE_LINK_PREFIX.length).split(/[&\s]/)[0]?.trim();
    if (after && after.startsWith(DEVICE_CODE_PREFIX)) {
      return after;
    }
  }

  // 3. Raw sync code MIZDEV1-...
  const match = trimmed.match(/MIZDEV1-[A-Za-z0-9_-]+/);
  return match ? match[0] : null;
}

function parseEnvelope(code: string): EncryptedEnvelope | null {
  if (!code.startsWith(DEVICE_CODE_PREFIX)) return null;
  try {
    const raw = code.slice(DEVICE_CODE_PREFIX.length);
    const json = new TextDecoder().decode(base64UrlToBytes(raw));
    const parsed = JSON.parse(json) as Partial<EncryptedEnvelope>;
    if (
      parsed.v !== 1 ||
      (parsed.alg !== 'aes-gcm' && parsed.alg !== 'sha256-ctr') ||
      !parsed.p ||
      !VALID_REMOTE_PROVIDERS.has(parsed.p) ||
      typeof parsed.s !== 'string' ||
      typeof parsed.iv !== 'string' ||
      typeof parsed.ct !== 'string'
    ) {
      return null;
    }
    return parsed as EncryptedEnvelope;
  } catch {
    return null;
  }
}

export function inspectDeviceSyncCode(rawInput: string): InspectDeviceCodeResult {
  const code = extractDeviceCodeFromInput(rawInput);
  if (!code) {
    return {
      ok: false,
      message: 'Could not find a valid MizWork Device Sync Code, Login Link, or .mizkey file.',
    };
  }

  const env = parseEnvelope(code);
  if (!env) {
    return {
      ok: false,
      message: 'This device login code appears incomplete or damaged.',
    };
  }

  const expired = Boolean(
    env.exp && Number.isFinite(Date.parse(env.exp)) && Date.now() > Date.parse(env.exp)
  );

  return {
    ok: true,
    code,
    provider: env.p,
    expiresAt: env.exp,
    expired,
  };
}

export async function unlockDeviceSyncCode(
  rawInput: string,
  passcode: string
): Promise<UnlockDeviceCodeResult> {
  const cleanPass = passcode.trim();
  if (!cleanPass) {
    return {
      ok: false,
      status: 'invalid_passcode',
      message: 'Enter the security PIN / passcode to unlock this device login.',
    };
  }

  const inspected = inspectDeviceSyncCode(rawInput);
  if (!inspected.ok) {
    return {
      ok: false,
      status: 'invalid_format',
      message: inspected.message,
    };
  }

  if (inspected.expired) {
    return {
      ok: false,
      status: 'expired',
      message: 'This device login link has expired. Generate a fresh one from your connected device.',
    };
  }

  const limit = checkPinRateLimit(inspected.code);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 'rate_limited',
      retryAfterSec: limit.retryAfterSec,
      message: `Too many incorrect attempts. Please wait ${limit.retryAfterSec}s before trying again.`,
    };
  }

  const env = parseEnvelope(inspected.code);
  if (!env) {
    return {
      ok: false,
      status: 'invalid_format',
      message: 'Invalid device sync envelope.',
    };
  }

  let plainJson = '';

  if (env.alg === 'aes-gcm') {
    if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
      return {
        ok: false,
        status: 'invalid_format',
        message: 'AES-GCM decryption requires a secure (HTTPS or localhost) browser context.',
      };
    }
    try {
      const salt = base64UrlToBytes(env.s);
      const iv = base64UrlToBytes(env.iv);
      const ct = base64UrlToBytes(env.ct);
      const iterations =
        typeof env.it === 'number' && env.it >= 50_000 ? env.it : LEGACY_PBKDF2_ITERATIONS;
      const key = await deriveAesKey(cleanPass, salt, iterations);
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        ct as BufferSource
      );
      plainJson = new TextDecoder().decode(plainBuf);
    } catch {
      const fail = recordPinFailure(inspected.code);
      if (fail.locked) {
        return {
          ok: false,
          status: 'rate_limited',
          retryAfterSec: fail.retryAfterSec,
          message: `Too many incorrect PIN attempts. Locked for ${fail.retryAfterSec}s.`,
        };
      }
      return {
        ok: false,
        status: 'invalid_passcode',
        message: `Incorrect PIN or passcode (${fail.remainingAttempts} attempt(s) left before cooldown).`,
      };
    }
  } else {
    const rounds = typeof env.it === 'number' && env.it >= 2048 ? env.it : 2048;
    const derived = stretchFallbackKey(cleanPass, env.s, rounds);
    const expectedMac =
      env.mv === 2
        ? fallbackMacV2(derived, env.s, env.iv, env.ct)
        : fallbackMacLegacy(cleanPass, env.s, env.iv, env.ct);
    const actualMac = env.mac || '';
    if (
      !actualMac ||
      !constantTimeEqual(
        new TextEncoder().encode(expectedMac),
        new TextEncoder().encode(actualMac)
      )
    ) {
      const fail = recordPinFailure(inspected.code);
      if (fail.locked) {
        return {
          ok: false,
          status: 'rate_limited',
          retryAfterSec: fail.retryAfterSec,
          message: `Too many incorrect PIN attempts. Locked for ${fail.retryAfterSec}s.`,
        };
      }
      return {
        ok: false,
        status: 'invalid_passcode',
        message: `Incorrect PIN or passcode (${fail.remainingAttempts} attempt(s) left before cooldown).`,
      };
    }
    const ctBytes = base64UrlToBytes(env.ct);
    const ks = fallbackKeystreamFromDerived(derived, env.iv, ctBytes.length);
    const plainBytes = new Uint8Array(ctBytes.length);
    for (let i = 0; i < ctBytes.length; i += 1) {
      plainBytes[i] = ctBytes[i] ^ ks[i];
    }
    plainJson = new TextDecoder().decode(plainBytes);
  }

  try {
    const payload = JSON.parse(plainJson) as DeviceSyncPayload;
    if (!payload || !VALID_REMOTE_PROVIDERS.has(payload.provider)) {
      return {
        ok: false,
        status: 'invalid_format',
        message: 'Decrypted payload is missing valid storage provider data.',
      };
    }
    if (
      payload.expiresAt &&
      Number.isFinite(Date.parse(payload.expiresAt)) &&
      Date.now() > Date.parse(payload.expiresAt)
    ) {
      return {
        ok: false,
        status: 'expired',
        message: 'This device login code has expired. Generate a fresh one from your first device.',
      };
    }
    clearPinFailures(inspected.code);
    return { ok: true, payload };
  } catch {
    return {
      ok: false,
      status: 'invalid_passcode',
      message: 'Incorrect PIN or passcode. Please try again.',
    };
  }
}

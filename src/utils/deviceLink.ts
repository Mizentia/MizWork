import type {
  CustomApiConfig,
  FirebaseConfig,
  GoogleDriveConfig,
  StorageConfig,
  StorageProviderType,
  SupabaseConfig,
} from '../types/storage';
import { base64UrlToBytes, bytesToBase64Url, sha256HexFallback } from './crypto';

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
      status: 'invalid_format' | 'expired' | 'invalid_passcode';
      message: string;
    };

export const DEVICE_LINK_PREFIX = '#device=';
export const DEVICE_CODE_PREFIX = 'MIZDEV1-';
const PBKDF2_ITERATIONS = 120_000;
const VALID_REMOTE_PROVIDERS = new Set<RemoteStorageProvider>([
  'supabase',
  'firebase',
  'gdrive',
  'custom_api',
]);

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(out);
  } else {
    for (let i = 0; i < length; i += 1) {
      out[i] = Math.floor(Math.random() * 256);
    }
  }
  return out;
}

export function generateDevicePin(digits = 6): string {
  const bytes = randomBytes(digits);
  let out = '';
  for (let i = 0; i < digits; i += 1) {
    out += String(bytes[i] % 10);
  }
  return out;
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

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Fallback stream cipher + MAC for non-HTTPS local LAN dev contexts where Web Crypto subtle is unavailable.
 */
function fallbackKeystream(passcode: string, saltHex: string, ivHex: string, length: number): Uint8Array {
  // Stretch key with 2048 iterated SHA-256 rounds so fallback remains fast yet resistant to casual guessing
  let derived = sha256HexFallback(`mizdev-kdf:${saltHex}:${passcode}`);
  for (let i = 0; i < 2048; i += 1) {
    derived = sha256HexFallback(`${derived}:${saltHex}:${i}`);
  }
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

function fallbackMac(passcode: string, saltHex: string, ivHex: string, ctB64: string): string {
  const macKey = sha256HexFallback(`mizdev-mac:${saltHex}:${passcode}`);
  return sha256HexFallback(`${macKey}:${ivHex}:${ctB64}`);
}

async function deriveAesKey(passcode: string, salt: Uint8Array): Promise<CryptoKey> {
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
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function buildPayloadForProvider(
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
  if (cleanPass.length < 4) {
    throw new Error('Use a security PIN or passcode of at least 4 characters.');
  }

  const expiresAt =
    typeof expiresInMinutes === 'number' && expiresInMinutes > 0
      ? new Date(Date.now() + expiresInMinutes * 60_000).toISOString()
      : undefined;

  const payload = buildPayloadForProvider(config, provider, expiresAt);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const salt = randomBytes(16);
  const iv = randomBytes(12);

  let envelope: EncryptedEnvelope;

  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const key = await deriveAesKey(cleanPass, salt);
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      plainBytes as BufferSource
    );
    envelope = {
      v: 1,
      alg: 'aes-gcm',
      p: provider,
      ...(expiresAt ? { exp: expiresAt } : {}),
      s: bytesToBase64Url(salt),
      iv: bytesToBase64Url(iv),
      ct: bytesToBase64Url(new Uint8Array(cipherBuf)),
    };
  } else {
    const saltHex = bytesToBase64Url(salt);
    const ivHex = bytesToBase64Url(iv);
    const ks = fallbackKeystream(cleanPass, saltHex, ivHex, plainBytes.length);
    const ctBytes = new Uint8Array(plainBytes.length);
    for (let i = 0; i < plainBytes.length; i += 1) {
      ctBytes[i] = plainBytes[i] ^ ks[i];
    }
    const ctB64 = bytesToBase64Url(ctBytes);
    envelope = {
      v: 1,
      alg: 'sha256-ctr',
      p: provider,
      ...(expiresAt ? { exp: expiresAt } : {}),
      s: saltHex,
      iv: ivHex,
      ct: ctB64,
      mac: fallbackMac(cleanPass, saltHex, ivHex, ctB64),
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
      const key = await deriveAesKey(cleanPass, salt);
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        ct as BufferSource
      );
      plainJson = new TextDecoder().decode(plainBuf);
    } catch {
      return {
        ok: false,
        status: 'invalid_passcode',
        message: 'Incorrect PIN or passcode. Please try again.',
      };
    }
  } else {
    const expectedMac = fallbackMac(cleanPass, env.s, env.iv, env.ct);
    const actualMac = env.mac || '';
    if (
      !actualMac ||
      !constantTimeEqual(
        new TextEncoder().encode(expectedMac),
        new TextEncoder().encode(actualMac)
      )
    ) {
      return {
        ok: false,
        status: 'invalid_passcode',
        message: 'Incorrect PIN or passcode. Please try again.',
      };
    }
    const ctBytes = base64UrlToBytes(env.ct);
    const ks = fallbackKeystream(cleanPass, env.s, env.iv, ctBytes.length);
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
    return { ok: true, payload };
  } catch {
    return {
      ok: false,
      status: 'invalid_passcode',
      message: 'Incorrect PIN or passcode. Please try again.',
    };
  }
}

import type { StorageProviderType } from '../types/storage';
import type {
  ActiveShareSession,
  ShareImportMode,
  ShareRolePreset,
} from '../types/workflow';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  constantTimeEqualStrings,
  hasWebCryptoSubtle,
  randomBytesSecure,
  sha256Hex,
  sha256HexFallback,
} from './crypto';

const SHARED_VAULT_KEY = 'mizwork-shared-vault-v1';
const SHARED_VAULT_SEED_KEY = 'mizwork-shared-vault-seed-v1';
const VAULT_DOMAIN_INFO = 'mizwork-encrypted-shared-bookmarks-v1';

export interface SharedProjectBookmark {
  id: string;
  sourceHash: string;
  mode: 'live' | 'snapshot';
  provider?: Exclude<StorageProviderType, 'local'>;
  projectName: string;
  shareLabel?: string;
  color: string;
  cardCount: number;
  role: ShareRolePreset;
  importMode: ShareImportMode;
  allowInspectDetails: boolean;
  allowExpandedCards: boolean;
  hasPasscode?: boolean;
  expiresAt?: string;
  status: 'active' | 'revoked' | 'expired';
  savedAt: string;
  lastOpenedAt: string;
}

interface EncryptedVaultEnvelope {
  v: 1;
  alg: 'aes-gcm' | 'sha256-ctr';
  iv: string;
  ct: string;
  mac?: string;
}

function getOrCreateDeviceSeed(): string {
  if (typeof window === 'undefined') return 'server-fallback-seed';
  try {
    const existing = window.localStorage.getItem(SHARED_VAULT_SEED_KEY);
    if (existing && existing.length >= 24) return existing;
    const fresh = bytesToBase64Url(randomBytesSecure(32));
    window.localStorage.setItem(SHARED_VAULT_SEED_KEY, fresh);
    return fresh;
  } catch {
    return 'ephemeral-device-seed-v1';
  }
}

function getOriginSalt(): string {
  if (typeof window === 'undefined') return 'mizwork-origin';
  return `${window.location.origin || 'local'}::${VAULT_DOMAIN_INFO}`;
}

async function deriveVaultAesKey(): Promise<CryptoKey> {
  const seed = getOrCreateDeviceSeed();
  const enc = new TextEncoder();
  const subtle = globalThis.crypto.subtle;
  const hkdfBase = await subtle.importKey('raw', enc.encode(seed), 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode(getOriginSalt()),
      info: enc.encode(VAULT_DOMAIN_INFO),
    },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function xorStreamTransform(data: Uint8Array, seed: string, ivB64: string): Uint8Array {
  const out = new Uint8Array(data.length);
  let blockIndex = 0;
  for (let offset = 0; offset < data.length; offset += 32) {
    const keystreamHex = sha256HexFallback(
      `${VAULT_DOMAIN_INFO}:${seed}:${getOriginSalt()}:${ivB64}:${blockIndex}`
    );
    const keystream = hexToBytes(keystreamHex);
    const end = Math.min(offset + 32, data.length);
    for (let i = offset; i < end; i += 1) {
      out[i] = data[i] ^ keystream[i - offset];
    }
    blockIndex += 1;
  }
  return out;
}

async function encryptVaultItems(items: SharedProjectBookmark[]): Promise<EncryptedVaultEnvelope> {
  const plainBytes = new TextEncoder().encode(JSON.stringify(items));

  if (hasWebCryptoSubtle()) {
    const key = await deriveVaultAesKey();
    const iv = randomBytesSecure(12);
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      plainBytes as BufferSource
    );
    return {
      v: 1,
      alg: 'aes-gcm',
      iv: bytesToBase64Url(iv),
      ct: bytesToBase64Url(new Uint8Array(cipherBuf)),
    };
  }

  // Fallback for non-HTTPS LAN origins where crypto.subtle is unavailable
  const seed = getOrCreateDeviceSeed();
  const iv = bytesToBase64Url(randomBytesSecure(12));
  const ctBytes = xorStreamTransform(plainBytes, seed, iv);
  const ct = bytesToBase64Url(ctBytes);
  const mac = sha256HexFallback(`mac:${seed}:${getOriginSalt()}:${iv}:${ct}`);
  return {
    v: 1,
    alg: 'sha256-ctr',
    iv,
    ct,
    mac,
  };
}

async function decryptVaultEnvelope(
  envelope: EncryptedVaultEnvelope
): Promise<SharedProjectBookmark[] | null> {
  if (!envelope || envelope.v !== 1 || !envelope.iv || !envelope.ct) return null;

  try {
    if (envelope.alg === 'aes-gcm') {
      if (!hasWebCryptoSubtle()) return null;
      const key = await deriveVaultAesKey();
      const iv = base64UrlToBytes(envelope.iv);
      const ct = base64UrlToBytes(envelope.ct);
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        ct as BufferSource
      );
      const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as unknown;
      return Array.isArray(parsed) ? (parsed as SharedProjectBookmark[]) : [];
    }

    if (envelope.alg === 'sha256-ctr') {
      const seed = getOrCreateDeviceSeed();
      const expectedMac = sha256HexFallback(
        `mac:${seed}:${getOriginSalt()}:${envelope.iv}:${envelope.ct}`
      );
      if (!envelope.mac || !constantTimeEqualStrings(expectedMac, envelope.mac)) {
        return null;
      }
      const ctBytes = base64UrlToBytes(envelope.ct);
      const plainBytes = xorStreamTransform(ctBytes, seed, envelope.iv);
      const parsed = JSON.parse(new TextDecoder().decode(plainBytes)) as unknown;
      return Array.isArray(parsed) ? (parsed as SharedProjectBookmark[]) : [];
    }
  } catch {
    return null;
  }

  return null;
}

export async function computeSharedBookmarkId(session: {
  sourceHash: string;
  mode?: 'live' | 'snapshot';
  livePointer?: { p: Exclude<StorageProviderType, 'local'>; t: string };
}): Promise<string> {
  if (session.mode === 'live' && session.livePointer?.t) {
    return `live:${session.livePointer.p}:${session.livePointer.t}`;
  }
  const digest = await sha256Hex(session.sourceHash);
  return `snap:${digest.slice(0, 20)}`;
}

export async function loadEncryptedSharedBookmarks(): Promise<SharedProjectBookmark[]> {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SHARED_VAULT_KEY);
    if (!raw) return [];
    const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;
    const decrypted = await decryptVaultEnvelope(envelope);
    if (!decrypted) return [];
    return decrypted
      .filter(
        (b) =>
          b &&
          typeof b.id === 'string' &&
          typeof b.sourceHash === 'string' &&
          (b.sourceHash.startsWith('#live=') || b.sourceHash.startsWith('#share='))
      )
      .sort((a, b) => (Date.parse(b.lastOpenedAt) || 0) - (Date.parse(a.lastOpenedAt) || 0));
  } catch {
    return [];
  }
}

export async function saveEncryptedSharedBookmarks(
  items: SharedProjectBookmark[]
): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(SHARED_VAULT_KEY);
      return;
    }
    const envelope = await encryptVaultItems(items);
    window.localStorage.setItem(SHARED_VAULT_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export async function buildBookmarkFromSession(
  session: ActiveShareSession,
  existing?: SharedProjectBookmark
): Promise<SharedProjectBookmark> {
  const id = await computeSharedBookmarkId({
    sourceHash: session.sourceHash,
    mode: session.mode,
    livePointer: session.livePointer,
  });
  const now = new Date().toISOString();
  return {
    id,
    sourceHash: session.sourceHash,
    mode: session.mode === 'live' ? 'live' : 'snapshot',
    ...(session.livePointer ? { provider: session.livePointer.p } : {}),
    projectName: session.project.name || 'Shared Project',
    ...(session.meta.shareLabel ? { shareLabel: session.meta.shareLabel } : {}),
    color: session.project.color || '#6366f1',
    cardCount: session.project.nodes.length,
    role: session.permissions.role,
    importMode: session.permissions.importMode ?? (session.permissions.allowImportCopy ? 'full_clone' : 'none'),
    allowInspectDetails: Boolean(session.permissions.allowInspectDetails),
    allowExpandedCards: Boolean(session.permissions.allowExpandedCards),
    ...(session.livePasscodeHash ? { hasPasscode: true } : existing?.hasPasscode ? { hasPasscode: true } : {}),
    ...(session.meta.expiresAt ? { expiresAt: session.meta.expiresAt } : {}),
    status: session.expired ? 'expired' : 'active',
    savedAt: existing?.savedAt ?? now,
    lastOpenedAt: now,
  };
}
